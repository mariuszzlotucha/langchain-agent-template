import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROLES } from "../../../src/domain/identity.js";
import { threadIds } from "../../../src/memory/thread-id.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { SchemaRoutedModel } from "../../fakes/schema-routed-model.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { testEnv } from "../../support/test-env.js";
import { TEST_IDENTITY } from "../../support/test-identity.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };
type Awaiting = {
  status: "awaiting_input";
  interruptId: string;
  request: { type: string; ticketId: string; category: string; priority: string; reason: string };
};

const MODEL_SPEC = "openai:gpt-4.1-mini";
/** 1 USD per 1M input tokens and 2 USD per 1M output tokens: 1000 in + 500 out = 0.002 USD. */
const PRICES: ModelPriceTable = {
  asOf: "2026-12-06",
  source: "test",
  models: { [MODEL_SPEC]: { inputUsdPerMTok: 1, cachedInputUsdPerMTok: 0, outputUsdPerMTok: 2 } },
};
const CALL_COST_USD = 0.002;

/** Keys that would identify a tenant, a user, a conversation, a thread or a ticket. */
const ID_KEY = /tenant|user|conversation|thread|ticket/i;

const agent = () => authHeaders({ roles: [ROLES.supportAgent] });
const lead = () => authHeaders({ userId: "lead-1", roles: [ROLES.supportLead] });

const classification = (category: string, priority = "normal") => ({
  category,
  priority,
  rationale: "test",
});

describe("POST /v1/tickets/:ticketId/triage and /triage/resume", () => {
  let app: TestApp;
  let model: SchemaRoutedModel;
  const lines: string[] = [];
  const metrics = new RecordingMetrics();

  const triage = (ticketId: string, headers: Record<string, string> = agent()) =>
    fetch(`${app.url}/v1/tickets/${ticketId}/triage`, { method: "POST", headers });

  const resume = (
    ticketId: string,
    body: unknown,
    key: string,
    headers: Record<string, string> = lead(),
  ) =>
    fetch(`${app.url}/v1/tickets/${ticketId}/triage/resume`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key, ...headers },
      body: JSON.stringify(body),
    });

  /** `ticket triage` log entries, parsed. */
  const triageLogs = () =>
    lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.msg === "ticket triage");

  /** Triage of `ticketId` classified as refund: the escalation that waits for a lead. */
  const escalate = async (ticketId: string): Promise<Awaiting> => {
    model.answer("triage_classification", classification("refund"));
    const res = await triage(ticketId);
    expect(res.status).toBe(200);
    return (await res.json()) as Awaiting;
  };

  beforeAll(async () => {
    model = new SchemaRoutedModel();
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => lines.push(line) },
    );
    app = await startTestApp({
      core: {
        logger,
        prices: PRICES,
        models: { agent: new SchemaRoutedModel(), utility: model },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        metrics,
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    model.usage(undefined);
    model.answer("triage_classification", classification("billing"));
    model.answer("triage_draft", {
      draftReply: "Masz 14 dni na zwrot. [S1]",
      citedSourceIds: ["S1"],
    });
  });

  it("answers 403 FORBIDDEN without the support:agent role, without the model", async () => {
    const before = model.structuredCalls.length;
    const res = await triage("T-1001", authHeaders({ roles: [ROLES.supportLead] }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
    expect(model.structuredCalls.length).toBe(before);
  });

  it("drafts a reply with sources for billing with a knowledge base fragment", async () => {
    const res = await triage("T-1001");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "completed",
      outcome: "auto_replied",
      category: "billing",
      priority: "normal",
      draftReply: "Masz 14 dni na zwrot. [S1]",
      sources: [
        { id: "S1", sourceId: "zwroty.md", chunkId: "zwroty.md#a1b2c3d4e5f6", title: "Zwroty" },
      ],
    });
    // Multi-query has no value on the fake model, so the retriever falls back to `[query]`.
    expect(model.structuredCalls.slice(-3)).toEqual([
      "triage_classification",
      "multi_query",
      "triage_draft",
    ]);
  });

  it("records a completed triage as a final triage turn and an escalation as approval_required", async () => {
    const before = metrics.events.length;
    expect((await triage("T-1001")).status).toBe(200);
    await escalate("T-1003");
    const events = metrics.events.slice(before);

    expect(events.filter((e) => e.type === "agent_turn")).toEqual([
      {
        type: "agent_turn",
        agent: "triage",
        outcome: "final",
        durationMs: expect.any(Number),
        timeToFirstEventMs: null,
      },
      {
        type: "agent_turn",
        agent: "triage",
        outcome: "approval_required",
        durationMs: expect.any(Number),
        timeToFirstEventMs: null,
      },
    ]);
    for (const event of events) {
      expect(Object.keys(event)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(ID_KEY)]),
      );
    }
  });

  it("escalates a refund and gives the same interruptId again without the model", async () => {
    const first = await escalate("T-1003");
    expect(first).toMatchObject({
      status: "awaiting_input",
      request: {
        type: "escalation",
        ticketId: "T-1003",
        category: "refund",
        priority: "normal",
        reason: "policy",
      },
    });
    expect(first.interruptId).toMatch(/^[0-9a-f]{32}$/);

    const before = model.structuredCalls.length;
    const again = await triage("T-1003");
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(first);
    expect(model.structuredCalls.length).toBe(before);
  });

  it("lets only support:lead resume; the lead's assignment is audited", async () => {
    const { interruptId } = await escalate("T-1003");

    const asAgent = await resume(
      "T-1003",
      { interruptId, assignee: "lead_1" },
      "key-agent-1",
      agent(),
    );
    expect(asAgent.status).toBe(403);
    expect(((await asAgent.json()) as ErrorBody).error.code).toBe("FORBIDDEN");

    const res = await resume("T-1003", { interruptId, assignee: "lead_1" }, "key-lead-1");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      status: "completed",
      outcome: "escalated",
      category: "refund",
      priority: "normal",
      assignee: "lead_1",
    });

    const audit = await app.core.ports.audit.list(TEST_IDENTITY.tenantId, "T-1003");
    expect(audit.at(-1)).toMatchObject({
      type: "triage.escalated",
      tenantId: TEST_IDENTITY.tenantId,
      subjectId: "T-1003",
      details: {
        interruptId,
        assignee: "lead_1",
        category: "refund",
        priority: "normal",
        reason: "policy",
      },
    });
    expect(audit.at(-1)?.actorUserIdHash).not.toBe(TEST_IDENTITY.userIdHash);

    // The same key replays the stored response; a new key finds nothing waiting.
    const replay = await resume("T-1003", { interruptId, assignee: "lead_1" }, "key-lead-1");
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(body);
    const auditAfterReplay = await app.core.ports.audit.list(TEST_IDENTITY.tenantId, "T-1003");
    expect(auditAfterReplay).toHaveLength(audit.length);

    const fresh = await resume("T-1003", { interruptId, assignee: "lead_1" }, "key-lead-2");
    expect(fresh.status).toBe(409);
    expect(((await fresh.json()) as ErrorBody).error.code).toBe("NO_PENDING_APPROVAL");
  });

  it("answers 403 to resume without support:lead before the idempotency key is taken", async () => {
    const { interruptId } = await escalate("T-1003");
    const body = { interruptId, assignee: "lead_1" };
    // One user and one key for both requests: only the roles differ.
    const who = (roles: string[]) => authHeaders({ userId: "lead-key-1", roles });

    const begin = vi.spyOn(app.core.ports.idempotency, "begin");
    try {
      const refused = await resume(
        "T-1003",
        body,
        "key-norole-1",
        who([ROLES.supportAgent, ROLES.refundApprove]),
      );
      expect(refused.status).toBe(403);
      expect(((await refused.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
      // The refusal came before the interceptor: the key was never begun.
      expect(begin).not.toHaveBeenCalled();
    } finally {
      begin.mockRestore();
    }

    const res = await resume("T-1003", body, "key-norole-1", who([ROLES.supportLead]));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outcome: "escalated", assignee: "lead_1" });
  });

  it("answers 409 NO_PENDING_APPROVAL for another well-formed interruptId", async () => {
    const { interruptId } = await escalate("T-1003");
    const other = interruptId === "0".repeat(32) ? "1".repeat(32) : "0".repeat(32);
    const res = await resume("T-1003", { interruptId: other, assignee: "lead_1" }, "key-other-1");
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NO_PENDING_APPROVAL");

    // The escalation still waits for the right id.
    const ok = await resume("T-1003", { interruptId, assignee: "lead_2" }, "key-other-2");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ outcome: "escalated", assignee: "lead_2" });
  });

  let invalidKeys = 0;
  it.each([
    [
      "an interruptId outside [0-9a-f]{32}",
      "T-1003",
      { interruptId: "X".repeat(32), assignee: "lead_1" },
    ],
    ["an assignee with a colon", "T-1003", { interruptId: "a".repeat(32), assignee: "lead:1" }],
    [
      "a ticketId outside T-<digits>",
      "ticket-1",
      { interruptId: "a".repeat(32), assignee: "lead_1" },
    ],
  ])("answers 400 VALIDATION_FAILED for %s", async (_case, ticketId, body) => {
    invalidKeys += 1;
    const res = await resume(ticketId, body, `key-invalid-${invalidKeys}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
  });

  it("answers 400 VALIDATION_FAILED for a bad ticketId on triage", async () => {
    const res = await triage("T-12");
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
  });

  it.each([
    ["T-1002", "skipped"],
    ["T-9999", "not_found"],
  ])("gives %s outcome %s without the model", async (ticketId, outcome) => {
    const before = model.structuredCalls.length;
    const res = await triage(ticketId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "completed",
      outcome,
      category: "other",
      priority: "normal",
    });
    expect(model.structuredCalls.length).toBe(before);
  });

  it("logs ticket triage with the run's cost from handleLLMEnd, without subject or draft", async () => {
    model.usage({ input_tokens: 1000, output_tokens: 500, total_tokens: 1500 });
    const calls = model.callCount;
    const res = await triage("T-1001");
    expect(res.status).toBe(200);
    const requestId = res.headers.get("x-request-id");

    const entry = triageLogs().find((log) => log.requestId === requestId);
    const modelCalls = model.callCount - calls;
    expect(modelCalls).toBeGreaterThanOrEqual(2);
    expect(entry).toMatchObject({
      tenantId: TEST_IDENTITY.tenantId,
      ticketId: "T-1001",
      outcome: "auto_replied",
      durationMs: expect.any(Number),
    });
    expect(entry?.costUsd).toBeCloseTo(modelCalls * CALL_COST_USD, 10);
    const raw = JSON.stringify(entry);
    expect(raw).not.toContain("Uszkodzona paczka");
    expect(raw).not.toContain("Masz 14 dni");
  });

  it("logs costUsd null when no model call reported usage", async () => {
    const res = await triage("T-1002");
    const requestId = res.headers.get("x-request-id");
    expect(triageLogs().find((log) => log.requestId === requestId)).toMatchObject({
      outcome: "skipped",
      costUsd: null,
    });
  });

  it("answers 409 THREAD_BUSY to a second triage of the same ticket while the first runs", async () => {
    const { entered, release } = model.hold();
    const first = triage("T-1001");
    try {
      await entered;
      const second = await triage("T-1001");
      expect(second.status).toBe(409);
      expect(((await second.json()) as ErrorBody).error.code).toBe("THREAD_BUSY");
    } finally {
      release();
    }
    const firstRes = await first;
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json()).toMatchObject({ status: "completed", outcome: "auto_replied" });

    // The lease is free again after the run.
    const lease = await app.core.ports.threadLease.acquire(
      threadIds.triage(TEST_IDENTITY.tenantId, "T-1001"),
      1_000,
    );
    expect(lease).not.toBeNull();
    await lease?.release();
  });
});

describe("POST /v1/tickets/:ticketId/triage with tracing callbacks", () => {
  let app: TestApp;
  const recording = new RecordingCallbackHandler();

  beforeAll(async () => {
    // With `usage` set every structured call also goes through the chat model, so the handler
    // sees a model run for the classification, multi-query and the draft.
    const model = new SchemaRoutedModel()
      .usage({ input_tokens: 10, output_tokens: 5, total_tokens: 15 })
      .answer("triage_classification", classification("billing"))
      .answer("triage_draft", { draftReply: "Masz 14 dni na zwrot. [S1]", citedSourceIds: ["S1"] });
    app = await startTestApp({
      core: {
        models: { agent: new SchemaRoutedModel(), utility: model },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        tracing: { client: null, callbacks: [recording], flush: async () => {} },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("sends the triage run versions to every model run, multi-query included", async () => {
    const res = await fetch(`${app.url}/v1/tickets/T-1001/triage`, {
      method: "POST",
      headers: agent(),
    });
    expect(res.status).toBe(200);
    expect(recording.starts.map((start) => start.kind)).toEqual([
      "chat_model",
      "chat_model",
      "chat_model",
    ]);
    for (const start of recording.starts) {
      expect(start.metadata).toMatchObject({
        model: testEnv().MODEL,
        promptVersion: "triage_classify@1,triage_draft@1,multi_query@1",
        indexVersion: testEnv().INDEX_VERSION,
      });
      expect(start.tags).toContain("prompt:triage_classify@1,triage_draft@1,multi_query@1");
    }
  });
});
