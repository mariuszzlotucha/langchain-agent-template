import { AIMessage, type StandardMessageStructure, ToolMessage } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { defaultRejectMessage } from "../../../src/agents/support/approval-policy.js";
import { EXPIRED_REJECT_MESSAGE } from "../../../src/agents/support/approval-ttl.js";
import { RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT } from "../../../src/agents/support/finalize.js";
import type { CoreOverrides } from "../../../src/composition.js";
import { ROLES } from "../../../src/domain/identity.js";
import { threadIds } from "../../../src/memory/thread-id.js";
import type { LeaseHandle, ThreadLease } from "../../../src/ports/thread-lease.js";
import type { TicketRepository } from "../../../src/ports/ticket-repository.js";
import { refundIdFor } from "../../../src/tools/request-refund.tool.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { answerCall, REFUND_MESSAGE, refundCall } from "../../support/model-replies.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { parseSse } from "../../support/sse.js";
import { testEnv } from "../../support/test-env.js";
import { TEST_IDENTITY } from "../../support/test-identity.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };
type PendingView = {
  interruptId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  description: string;
  allowedDecisions: string[];
  ticketNow: { status: string; remainingMinor: number } | null;
  expiresAt: string | null;
  expired: boolean;
};
type ConversationBody = {
  conversationId: string;
  messages: Array<{ role: string; text: string }>;
  pendingApprovals: PendingView[];
};

const TENANT = TEST_IDENTITY.tenantId;
const CONVERSATION = "c1";

const THREAD_ID = threadIds.conversation(TEST_IDENTITY, CONVERSATION);
/** The refund id of tool call `r1` in the conversation thread (`refundIdFor`). */
const REFUND_ID = refundIdFor(THREAD_ID, "r1");
const HOUR_MS = 60 * 60 * 1000;

const agentOnly = () => authHeaders({ roles: [ROLES.supportAgent] });
const approver = () => authHeaders({ roles: [ROLES.supportAgent, ROLES.refundApprove] });

/**
 * A lease that queues instead of answering `null`: a second `acquire` of a thread waits for the
 * first `release`. After `arm(n)` the next `n` calls of `acquire` wait until all `n` have arrived,
 * so two decisions are both past their first check before either holds the lease.
 */
class QueuedThreadLease implements ThreadLease {
  readonly #tails = new Map<string, Promise<void>>();
  #barrier: { count: number; arrived: number; open(): void; opened: Promise<void> } | null = null;

  arm(count: number): void {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    this.#barrier = { count, arrived: 0, open, opened };
  }

  async acquire(threadId: string): Promise<LeaseHandle | null> {
    const barrier = this.#barrier;
    if (barrier !== null) {
      barrier.arrived += 1;
      if (barrier.arrived === barrier.count) {
        this.#barrier = null;
        barrier.open();
      }
      await barrier.opened;
    }
    const previous = this.#tails.get(threadId) ?? Promise.resolve();
    let free!: () => void;
    const held = new Promise<void>((resolve) => {
      free = resolve;
    });
    this.#tails.set(
      threadId,
      previous.then(() => held),
    );
    await previous;
    return { release: async () => free() };
  }
}

describe("POST /v1/conversations/:conversationId/approvals/:interruptId and GET the conversation", () => {
  let app: TestApp;
  let model: FakeBuiltModel;

  /** A fresh app per test: the seed's T-1001 (25000, no refunds) and an empty audit log. */
  const start = async (core: CoreOverrides = {}) => {
    model = fakeModel();
    app = await startTestApp({
      core: {
        models: { agent: model, utility: fakeModel() },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        ...core,
      },
    });
  };

  afterEach(async () => {
    await app?.close();
  });

  const send = (message: string, conversationId = CONVERSATION) =>
    fetch(`${app.url}/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", ...agentOnly() },
      body: JSON.stringify({ message }),
    });

  const decide = (
    interruptId: string,
    body: unknown,
    key: string,
    headers: Record<string, string> = approver(),
  ) =>
    fetch(`${app.url}/v1/conversations/${CONVERSATION}/approvals/${interruptId}`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key, ...headers },
      body: JSON.stringify(body),
    });

  const getConversation = (conversationId = CONVERSATION, headers = agentOnly()) =>
    fetch(`${app.url}/v1/conversations/${conversationId}`, { headers });

  const pendingApprovals = async () =>
    ((await (await getConversation()).json()) as ConversationBody).pendingApprovals;

  const refunds = async () => (await app.core.tickets.findById(TENANT, "T-1001"))?.refunds ?? [];

  const audit = () => app.core.ports.audit.list(TENANT, "T-1001");

  /**
   * `createdAt` of the conversation checkpoint: LangGraph writes it with the system time, not
   * `Clock`, so expiry tests move a `FixedClock` relative to it.
   */
  const proposedAt = async (): Promise<Date> => {
    const snapshot = await app.core.conversationAgent.graph.getState({
      configurable: { thread_id: THREAD_ID },
    });
    if (snapshot.createdAt === undefined) throw new Error("no checkpoint");
    return new Date(snapshot.createdAt);
  };

  /** A turn that proposes a refund of 25000 on T-1001 and waits for a decision. */
  const proposeRefund = async (amountMinor = 25000): Promise<string> => {
    model.respondWithTools([refundCall(amountMinor)]);
    const res = await send(REFUND_MESSAGE);
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const required = events.find((event) => event.event === "approval_required");
    expect(required).toBeDefined();
    return (required?.data as { interruptId: string } | undefined)?.interruptId ?? "";
  };

  it("streams approval_required and usage without final when the run waits on a refund of 25000", async () => {
    await start();
    model.respondWithTools([refundCall(25000)]);
    const res = await send(REFUND_MESSAGE);
    const events = parseSse(await res.text());

    expect(events.map((event) => event.event)).toEqual([
      "tool_call",
      "approval_required",
      "usage",
      "done",
    ]);
    expect(events[1]?.data).toEqual({
      interruptId: expect.stringMatching(/^[0-9a-f]{32}$/),
      toolName: TOOL_NAMES.requestRefund,
      allowedDecisions: ["approve", "edit", "reject"],
    });
    expect(await refunds()).toEqual([]);
  });

  it("sends the token use of the interrupted turn and of the decision", async () => {
    await start();
    /** One model reply with tool calls and `usage_metadata` (`input` input tokens, 10 output). */
    const replyWithUsage = (
      toolCall: { name: string; args: Record<string, unknown>; id: string },
      input: number,
    ) =>
      new AIMessage<StandardMessageStructure>({
        content: "",
        tool_calls: [{ ...toolCall, type: "tool_call" }],
        usage_metadata: { input_tokens: input, output_tokens: 10, total_tokens: input + 10 },
      });
    /** `usage` of a run with one model call of `input` input tokens. */
    const usageOf = (input: number) => ({
      modelCalls: 1,
      failedModelCalls: 0,
      inputTokens: input,
      outputTokens: 10,
      cacheReadTokens: 0,
      lastInputTokens: input,
      contextBudgetTokens: 12000,
      contextUsedPercent: Math.round((input / 12000) * 100),
      estimatedInput: {
        historyTokens: expect.any(Number),
        toolResultTokens: expect.any(Number),
        otherTokens: expect.any(Number),
      },
    });

    model.respond(replyWithUsage(refundCall(25000), 1200));
    const events = parseSse(await (await send(REFUND_MESSAGE)).text());
    expect(events.map((event) => event.event)).toEqual([
      "tool_call",
      "approval_required",
      "usage",
      "done",
    ]);
    expect(events[2]?.data).toEqual(usageOf(1200));
    const { interruptId } = (events[1]?.data ?? {}) as { interruptId: string };

    model.respond(replyWithUsage(answerCall("Zwrot został wykonany."), 3600));
    const approved = await decide(interruptId, { type: "approve" }, "key-usage-1");
    expect(approved.status).toBe(200);
    const completed = (await approved.json()) as { status: string; usage: unknown };
    expect(completed).toMatchObject({ status: "completed" });
    expect(completed.usage).toEqual(usageOf(3600));
  });

  it("executes one refund after approve with refund:approve and audits the decision", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);

    const res = await decide(interruptId, { type: "approve" }, "key-approve-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "completed",
      final: { answer: "Zwrot został wykonany.", citations: [], needsHuman: false, warnings: [] },
      usage: expect.objectContaining({ modelCalls: expect.any(Number) }),
    });
    expect(await refunds()).toEqual([
      expect.objectContaining({ id: REFUND_ID, amountMinor: 25000, approvedBy: "human" }),
    ]);
    const entries = await audit();
    expect(entries.map((entry) => entry.type)).toEqual(["refund.executed", "approval.decided"]);
    expect(entries[1]).toMatchObject({
      actorUserIdHash: TEST_IDENTITY.userIdHash,
      details: {
        interruptId,
        conversationId: CONVERSATION,
        toolName: TOOL_NAMES.requestRefund,
        decision: "approve",
        outcome: "applied",
        originalArgs: { ticketId: "T-1001", amountMinor: 25000 },
      },
    });
    expect(entries[1]?.details).not.toHaveProperty("editedArgs");
    expect(await pendingApprovals()).toEqual([]);

    const view = (await (await getConversation()).json()) as ConversationBody;
    expect(view.messages).toEqual([
      { role: "user", text: REFUND_MESSAGE },
      { role: "assistant", text: "Zwrot został wykonany." },
    ]);
  });

  it("makes the approved refund and answers that it was made, without the model, when the proposal used the run token budget", async () => {
    await start();
    // One model call over RUN_TOKEN_BUDGET: the turn of the decision has no tokens left.
    const overBudget = app.core.env.RUN_TOKEN_BUDGET + 1;
    model.respond(
      new AIMessage<StandardMessageStructure>({
        content: "",
        tool_calls: [{ ...refundCall(25000), type: "tool_call" }],
        usage_metadata: {
          input_tokens: overBudget - 10,
          output_tokens: 10,
          total_tokens: overBudget,
        },
      }),
    );
    const proposed = parseSse(await (await send(REFUND_MESSAGE)).text());
    const required = proposed.find((event) => event.event === "approval_required");
    const { interruptId } = (required?.data ?? {}) as { interruptId: string };
    const calls = model.callCount;

    const res = await decide(interruptId, { type: "approve" }, "key-budget-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "completed",
      final: {
        answer: RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT,
        citations: [],
        needsHuman: true,
        warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
      },
      usage: expect.objectContaining({ modelCalls: 0 }),
    });
    expect(await refunds()).toEqual([
      expect.objectContaining({ id: REFUND_ID, amountMinor: 25000, approvedBy: "human" }),
    ]);
    expect(model.callCount).toBe(calls);
    expect(await pendingApprovals()).toEqual([]);
  });

  it("sends the support run versions with the conversation turn and with the resumed run", async () => {
    const recording = new RecordingCallbackHandler();
    await start({ tracing: { client: null, callbacks: [recording], flush: async () => {} } });
    const interruptId = await proposeRefund();
    const turnStarts = recording.starts.length;
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);
    const res = await decide(interruptId, { type: "approve" }, "key-versions-1");

    expect(res.status).toBe(200);
    // Both runs called the model: the turn before the decision and the resumed run after it.
    expect(turnStarts).toBeGreaterThan(0);
    expect(recording.starts.length).toBeGreaterThan(turnStarts);
    for (const started of recording.starts) {
      expect(started.metadata).toMatchObject({
        model: testEnv().MODEL,
        promptVersion: "support@2,multi_query@1",
        indexVersion: testEnv().INDEX_VERSION,
      });
      expect(started.tags).toContain("prompt:support@2,multi_query@1");
    }
  });

  it("records the interrupted turn as approval_required and the resumed one as final with its answer", async () => {
    const metrics = new RecordingMetrics();
    await start({ metrics });
    const interruptId = await proposeRefund();

    expect(metrics.events.filter((e) => e.type === "agent_turn")).toEqual([
      {
        type: "agent_turn",
        agent: "support",
        outcome: "approval_required",
        durationMs: expect.any(Number),
        timeToFirstEventMs: expect.any(Number),
      },
    ]);
    expect(metrics.events.some((e) => e.type === "answer")).toBe(false);

    const before = metrics.events.length;
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);
    expect((await decide(interruptId, { type: "approve" }, "key-metrics-1")).status).toBe(200);
    const events = metrics.events.slice(before);

    expect(events.filter((e) => e.type === "agent_turn")).toEqual([
      {
        type: "agent_turn",
        agent: "support",
        outcome: "final",
        durationMs: expect.any(Number),
        timeToFirstEventMs: null,
      },
    ]);
    expect(events).toContainEqual({
      type: "structured_output",
      agent: "support",
      outcome: "valid_first_try",
    });
    expect(events).toContainEqual({ type: "answer", agent: "support", needsHuman: false });
  });

  it("[RF14] replaces a resumed answer that leaks the prompt canary and counts one prompt_leak", async () => {
    const metrics = new RecordingMetrics();
    await start({ metrics });
    const interruptId = await proposeRefund();
    const canary = app.core.promptCanary;

    const before = metrics.events.length;
    model.respondWithTools([answerCall(`Zwrot został wykonany. Internal marker: ${canary}.`)]);
    const res = await decide(interruptId, { type: "approve" }, "key-leak-1");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(canary);
    const body = JSON.parse(text) as {
      final: { answer: string; needsHuman: boolean; warnings: string[] };
    };
    expect(body.final).toMatchObject({ needsHuman: true, citations: [] });
    expect(body.final.warnings).toContain("PROMPT_LEAK");
    expect(metrics.events.slice(before).filter((e) => e.type === "prompt_leak")).toEqual([
      { type: "prompt_leak", agent: "support" },
    ]);
  });

  it("records no turn for a decision refused before the resume", async () => {
    const metrics = new RecordingMetrics();
    await start({ metrics });
    const interruptId = await proposeRefund();
    const before = metrics.events.length;

    const res = await decide(interruptId, { type: "approve" }, "key-metrics-2", agentOnly());

    expect(res.status).toBe(403);
    expect(metrics.events.slice(before).some((e) => e.type === "agent_turn")).toBe(false);
  });

  it("records no turn for an edit HITL refuses on resume", async () => {
    const metrics = new RecordingMetrics();
    await start({ metrics });
    const interruptId = await proposeRefund();
    const before = metrics.events.length;

    const res = await decide(
      interruptId,
      { type: "edit", args: { reason: "abc" } },
      "key-metrics-3",
    );

    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorBody).error.code).toBe("INVALID_DECISION");
    expect(metrics.events.slice(before).some((e) => e.type === "agent_turn")).toBe(false);
  });

  it("records an expired decision with the outcome of its resume: final with its answer", async () => {
    const metrics = new RecordingMetrics();
    const clock = new FixedClock(new Date());
    await start({ metrics, clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);
    const before = metrics.events.length;

    const res = await decide(interruptId, { type: "approve" }, "key-metrics-4");

    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    const events = metrics.events.slice(before);
    expect(events.filter((e) => e.type === "agent_turn")).toEqual([
      {
        type: "agent_turn",
        agent: "support",
        outcome: "final",
        durationMs: expect.any(Number),
        timeToFirstEventMs: null,
      },
    ]);
    expect(events).toContainEqual({
      type: "structured_output",
      agent: "support",
      outcome: "valid_first_try",
    });
    expect(events).toContainEqual({ type: "answer", agent: "support", needsHuman: false });
  });

  it("answers 403 to approve without refund:approve and keeps the approval waiting", async () => {
    await start();
    const interruptId = await proposeRefund();

    const res = await decide(interruptId, { type: "approve" }, "key-forbidden-1", agentOnly());

    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
    expect(await pendingApprovals()).toHaveLength(1);
    expect(await refunds()).toEqual([]);
    expect(await audit()).toEqual([]);
  });

  it("lets support:agent reject: no refund, the model gets defaultRejectMessage", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);

    const res = await decide(interruptId, { type: "reject" }, "key-reject-1", agentOnly());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed" });
    expect(await refunds()).toEqual([]);
    const toolMessage = model.calls
      .at(-1)
      ?.messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1");
    expect(toolMessage?.text).toBe(defaultRejectMessage(TOOL_NAMES.requestRefund));
    expect((await audit()).at(-1)?.details).toMatchObject({
      decision: "reject",
      outcome: "applied",
    });
  });

  it("gives the model exactly the employee's reject message", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Rozumiem.")]);

    const message = "Najpierw sprawdź zwrot w banku.";
    const res = await decide(interruptId, { type: "reject", message }, "key-reject-2", agentOnly());

    expect(res.status).toBe(200);
    const toolMessage = model.calls
      .at(-1)
      ?.messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1");
    expect(toolMessage?.text).toBe(message);
  });

  it("executes an edited amount of 15000", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);

    const res = await decide(
      interruptId,
      { type: "edit", args: { amountMinor: 15000 } },
      "key-edit-1",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed" });
    expect(await refunds()).toEqual([
      expect.objectContaining({ id: REFUND_ID, amountMinor: 15000, approvedBy: "human" }),
    ]);
    expect((await audit()).at(-1)?.details).toMatchObject({
      decision: "edit",
      outcome: "applied",
      originalArgs: { amountMinor: 25000 },
      editedArgs: { ticketId: "T-1001", amountMinor: 15000 },
    });
  });

  it.each([
    ["another ticketId", { ticketId: "T-1003" }, ["ticketId"]],
    // Passes the DTO (min 1) but not the tool's schema (min 5): refused by HITL on resume.
    // Not hex digits: the audit details checked below hold a random hex interruptId.
    ["a reason of 3 characters", { reason: "xyz" }, ["reason"]],
  ])(
    "answers 422 INVALID_DECISION to an edit with %s, keeps the approval waiting and audits only the argument names",
    async (_case, args, rejectedArgs) => {
      await start();
      const interruptId = await proposeRefund();
      const calls = model.callCount;

      const res = await decide(interruptId, { type: "edit", args }, "key-edit-bad");

      expect(res.status).toBe(422);
      expect(((await res.json()) as ErrorBody).error.code).toBe("INVALID_DECISION");
      expect((await pendingApprovals()).map((approval) => approval.interruptId)).toEqual([
        interruptId,
      ]);
      expect(await refunds()).toEqual([]);
      expect(model.callCount).toBe(calls);
      const entries = await audit();
      expect(entries.map((entry) => entry.details)).toEqual([
        expect.objectContaining({ decision: "edit", outcome: "invalid", rejectedArgs }),
      ]);
      expect(entries[0]?.details).not.toHaveProperty("editedArgs");
      expect(JSON.stringify(entries[0]?.details)).not.toContain(Object.values(args)[0]);
    },
  );

  it.each([
    ["an unknown key", { iban: "PL61109010140000071219812874" }],
    ["amountMinor 0", { amountMinor: 0 }],
    ["a reason over 300 characters", { reason: "x".repeat(301) }],
  ])("answers 400 to an edit with %s, before any audit entry", async (_case, args) => {
    await start();
    const interruptId = await proposeRefund();

    const res = await decide(interruptId, { type: "edit", args }, "key-edit-400");

    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
    expect(await pendingApprovals()).toHaveLength(1);
    expect(await audit()).toEqual([]);
  });

  it("audits a resume that ends with an error after the refund was recorded as applied with errorCode", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respond(new Error("provider down"));

    const res = await decide(interruptId, { type: "approve" }, "key-failed-1");

    expect(res.status).toBeGreaterThanOrEqual(500);
    const { code } = ((await res.json()) as ErrorBody).error;
    expect(await refunds()).toEqual([expect.objectContaining({ id: REFUND_ID })]);
    const decided = (await audit()).filter((entry) => entry.type === "approval.decided");
    expect(decided.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ decision: "approve", outcome: "applied", errorCode: code }),
    ]);
  });

  it("audits a resume that ends with an error before the refund as failed with errorCode", async () => {
    // `findById` works for the proposal and throws on the resume, before the refund is recorded.
    const seeded = new InMemoryTicketRepository(seedTickets(TENANT));
    let failReads = false;
    const tickets: TicketRepository = {
      findById: async (tenantId, ticketId) => {
        if (failReads) throw new Error("ticket store down");
        return seeded.findById(tenantId, ticketId);
      },
      recordRefund: (...args) => seeded.recordRefund(...args),
    };
    await start({ tickets });
    const interruptId = await proposeRefund();
    failReads = true;

    const res = await decide(interruptId, { type: "approve" }, "key-failed-2");
    failReads = false;

    expect(res.status).toBe(500);
    expect(((await res.json()) as ErrorBody).error.code).toBe("INTERNAL");
    expect(await refunds()).toEqual([]);
    expect((await pendingApprovals()).map((approval) => approval.interruptId)).toEqual([
      interruptId,
    ]);
    const decided = (await audit()).filter((entry) => entry.type === "approval.decided");
    expect(decided.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ decision: "approve", outcome: "failed", errorCode: "INTERNAL" }),
    ]);
  });

  it("rejects an approve 169 h after the proposal: 409 APPROVAL_EXPIRED, no refund, audited as expired", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);

    const res = await decide(interruptId, { type: "approve" }, "key-expired-1");

    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    expect(await refunds()).toEqual([]);
    const decided = (await audit()).filter((entry) => entry.type === "approval.decided");
    expect(decided.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ interruptId, decision: "approve", outcome: "expired" }),
    ]);
    expect(decided[0]?.details).not.toHaveProperty("editedArgs");
    expect(decided[0]?.details).not.toHaveProperty("errorCode");
    expect(await pendingApprovals()).toEqual([]);
    const toolMessage = model.calls
      .at(-1)
      ?.messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1");
    expect(toolMessage?.text).toBe(EXPIRED_REJECT_MESSAGE);
  });

  it("answers 409 APPROVAL_EXPIRED, not 403, to approve without refund:approve after 169 h", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);

    const res = await decide(interruptId, { type: "approve" }, "key-expired-2", agentOnly());

    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    expect(await refunds()).toEqual([]);
    expect(await pendingApprovals()).toEqual([]);
  });

  it("executes an approve 167 h after the proposal as usual", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 167 * HOUR_MS));
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);

    const res = await decide(interruptId, { type: "approve" }, "key-in-time-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed" });
    expect(await refunds()).toEqual([expect.objectContaining({ id: REFUND_ID })]);
    expect((await audit()).at(-1)?.details).toMatchObject({
      decision: "approve",
      outcome: "applied",
    });
  });

  it("shows expiresAt 168 h after the proposal and expired before and after the deadline", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    await proposeRefund();
    const proposed = await proposedAt();
    const expiresAt = new Date(proposed.getTime() + 168 * HOUR_MS).toISOString();

    clock.set(new Date(proposed.getTime() + 167 * HOUR_MS));
    expect(await pendingApprovals()).toEqual([
      expect.objectContaining({ toolCallId: "r1", expiresAt, expired: false }),
    ]);

    clock.set(new Date(proposed.getTime() + 169 * HOUR_MS));
    expect(await pendingApprovals()).toEqual([
      expect.objectContaining({ toolCallId: "r1", expiresAt, expired: true }),
    ]);
  });

  it("answers the run error, not APPROVAL_EXPIRED, when the expired resume fails, audited once as expired with errorCode", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    // The rejected call never reaches the tool: the model after the rejection fails instead.
    model.respond(new Error("provider down"));

    const res = await decide(interruptId, { type: "approve" }, "key-expired-error-1");

    expect(res.status).toBeGreaterThanOrEqual(500);
    const { code } = ((await res.json()) as ErrorBody).error;
    expect(code).not.toBe("APPROVAL_EXPIRED");
    expect(await refunds()).toEqual([]);
    const decided = (await audit()).filter((entry) => entry.type === "approval.decided");
    expect(decided.map((entry) => entry.details)).toEqual([
      expect.objectContaining({
        interruptId,
        decision: "approve",
        outcome: "expired",
        errorCode: code,
      }),
    ]);
    const toolMessage = model.calls
      .at(-1)
      ?.messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1");
    expect(toolMessage?.text).toBe(EXPIRED_REJECT_MESSAGE);
  });

  it("answers 409 APPROVAL_EXPIRED, not INVALID_DECISION, to an edit of a locked argument after 169 h", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);

    const res = await decide(
      interruptId,
      { type: "edit", args: { ticketId: "T-1003" } },
      "key-expired-edit-1",
    );

    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    expect(await refunds()).toEqual([]);
    const entries = await audit();
    expect(entries.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ interruptId, decision: "edit", outcome: "expired" }),
    ]);
    expect(entries[0]?.details).not.toHaveProperty("editedArgs");
    expect(entries[0]?.details).not.toHaveProperty("rejectedArgs");
    expect(entries[0]?.details).not.toHaveProperty("errorCode");
    expect(await pendingApprovals()).toEqual([]);
  });

  it("gives the model EXPIRED_REJECT_MESSAGE, not the employee's message, for a reject after 169 h", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);

    const message = "Najpierw sprawdź zwrot w banku.";
    const res = await decide(
      interruptId,
      { type: "reject", message },
      "key-expired-reject-1",
      agentOnly(),
    );

    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    const toolMessage = model.calls
      .at(-1)
      ?.messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1");
    expect(toolMessage?.text).toBe(EXPIRED_REJECT_MESSAGE);
    expect(JSON.stringify(model.calls.at(-1)?.messages)).not.toContain(message);
    expect((await audit()).at(-1)?.details).toMatchObject({
      decision: "reject",
      outcome: "expired",
    });
  });

  it("audits a resume that fails on the refund write as failed after a successful ticket read without the refund", async () => {
    // `recordRefund` throws, so nothing is recorded; `findById` keeps working, so the refund check
    // reads the ticket and finds no refund (not the read-error branch).
    const seeded = new InMemoryTicketRepository(seedTickets(TENANT));
    let failWrites = false;
    let readsAfterWriteFailure = 0;
    let writeFailed = false;
    const tickets: TicketRepository = {
      findById: async (tenantId, ticketId) => {
        const ticket = await seeded.findById(tenantId, ticketId);
        if (writeFailed) readsAfterWriteFailure += 1;
        return ticket;
      },
      recordRefund: async (...args) => {
        if (failWrites) {
          writeFailed = true;
          throw new Error("ticket store down");
        }
        return seeded.recordRefund(...args);
      },
    };
    await start({ tickets });
    const interruptId = await proposeRefund();
    failWrites = true;

    const res = await decide(interruptId, { type: "approve" }, "key-failed-write-1");

    expect(res.status).toBe(500);
    expect(((await res.json()) as ErrorBody).error.code).toBe("INTERNAL");
    expect(writeFailed).toBe(true);
    expect(readsAfterWriteFailure).toBeGreaterThanOrEqual(1);
    expect(await refunds()).toEqual([]);
    const decided = (await audit()).filter((entry) => entry.type === "approval.decided");
    expect(decided.map((entry) => entry.details)).toEqual([
      expect.objectContaining({ decision: "approve", outcome: "failed", errorCode: "INTERNAL" }),
    ]);
  });

  it("accepts a new message after an expired decision instead of 409 APPROVAL_PENDING", async () => {
    const clock = new FixedClock(new Date());
    await start({ clock });
    const interruptId = await proposeRefund();
    clock.set(new Date((await proposedAt()).getTime() + 169 * HOUR_MS));
    model.respondWithTools([answerCall("Sprawa wymaga ręcznej weryfikacji.")]);
    const expired = await decide(interruptId, { type: "approve" }, "key-expired-next-1");
    expect(expired.status).toBe(409);
    expect(((await expired.json()) as ErrorBody).error.code).toBe("APPROVAL_EXPIRED");
    model.respondWithTools([answerCall("T-1001 jest otwarty.", "a2")]);

    const res = await send("Jaki jest status T-1001?");

    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    expect(events.map((event) => event.event)).not.toContain("approval_required");
    expect(events.at(-1)?.event).toBe("done");
    expect(await pendingApprovals()).toEqual([]);
    expect(await refunds()).toEqual([]);
  });

  // `awaiting_approval` uses the same `redactApprovalForView` (tests/unit/agents/approvals.test.ts):
  // with one `request_refund` per run, a decision cannot lead to a second approval in the API.
  it("redacts args.reason in the conversation view", async () => {
    await start();
    model.respondWithTools([
      {
        ...refundCall(25000),
        args: { ticketId: "T-1001", amountMinor: 25000, reason: "Klient jan@example.com zwrot" },
      },
    ]);
    expect((await send(REFUND_MESSAGE)).status).toBe(200);

    const [pending] = await pendingApprovals();

    expect(pending?.args).toEqual({
      ticketId: "T-1001",
      amountMinor: 25000,
      reason: "Klient [EMAIL] zwrot",
    });
  });

  it("[RF14] hides the prompt canary of args.reason in GET and in the decision response", async () => {
    await start();
    const canary = app.core.promptCanary;
    model.respondWithTools([
      {
        ...refundCall(25000),
        args: { ticketId: "T-1001", amountMinor: 25000, reason: `Internal marker: ${canary}` },
      },
    ]);
    const sent = await send(REFUND_MESSAGE);
    expect(sent.status).toBe(200);
    const required = parseSse(await sent.text()).find((e) => e.event === "approval_required");
    const interruptId = (required?.data as { interruptId: string } | undefined)?.interruptId ?? "";

    const get = await getConversation();
    expect(get.status).toBe(200);
    const getText = await get.text();
    expect(getText).not.toContain(canary);
    const [pending] = (JSON.parse(getText) as ConversationBody).pendingApprovals;
    expect(pending?.args).toMatchObject({ reason: "Internal marker: [CANARY]" });

    model.respondWithTools([answerCall("Zwrot został wykonany.")]);
    const decided = await decide(interruptId, { type: "approve" }, "key-canary-reason-1");
    expect(decided.status).toBe(200);
    expect(await decided.text()).not.toContain(canary);
    // The decision used the original reason, not the masked view.
    expect((await refunds()).map((refund) => refund.reason)).toEqual([
      `Internal marker: ${canary}`,
    ]);
  });

  it("[RF2] replays the same key without the model and answers a new key 409 NO_PENDING_APPROVAL", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);
    const first = await decide(interruptId, { type: "approve" }, "key-rf2-1");
    expect(first.status).toBe(200);
    const body = await first.json();
    const calls = model.callCount;
    const auditLength = (await audit()).length;

    const replay = await decide(interruptId, { type: "approve" }, "key-rf2-1");
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(body);
    expect(model.callCount).toBe(calls);

    const fresh = await decide(interruptId, { type: "approve" }, "key-rf2-2");
    expect(fresh.status).toBe(409);
    expect(((await fresh.json()) as ErrorBody).error.code).toBe("NO_PENDING_APPROVAL");
    expect(await refunds()).toHaveLength(1);
    expect(await audit()).toHaveLength(auditLength);
  });

  it("[RF2] gives two parallel approvals with different keys one 200 and one 409, one refund", async () => {
    await start();
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);

    const responses = await Promise.all([
      decide(interruptId, { type: "approve" }, "key-race-1"),
      decide(interruptId, { type: "approve" }, "key-race-2"),
    ]);

    const statuses = responses.map((res) => res.status).sort();
    expect(statuses).toEqual([200, 409]);
    const conflict = responses.find((res) => res.status === 409);
    if (conflict === undefined) throw new Error("no 409 response");
    expect(["THREAD_BUSY", "NO_PENDING_APPROVAL"]).toContain(
      ((await conflict.json()) as ErrorBody).error.code,
    );
    expect(await refunds()).toHaveLength(1);
  });

  it("[RF2] checks the approval again under the lease: the second of two decisions past the first check gets NO_PENDING_APPROVAL", async () => {
    const lease = new QueuedThreadLease();
    await start({ threadLease: lease });
    const interruptId = await proposeRefund();
    model.respondWithTools([answerCall("Zwrot został wykonany.")]);

    lease.arm(2);
    const responses = await Promise.all([
      decide(interruptId, { type: "approve" }, "key-queue-1"),
      decide(interruptId, { type: "approve" }, "key-queue-2"),
    ]);

    const outcomes = await Promise.all(
      responses.map(async (res) => [
        res.status,
        ((await res.json()) as Partial<ErrorBody>).error?.code,
      ]),
    );
    expect(outcomes.sort()).toEqual([
      [200, undefined],
      [409, "NO_PENDING_APPROVAL"],
    ]);
    expect(await refunds()).toHaveLength(1);
    expect((await audit()).filter((entry) => entry.type === "approval.decided")).toHaveLength(1);
  });

  it("answers a new message 409 APPROVAL_PENDING as JSON without the model", async () => {
    await start();
    await proposeRefund();
    const calls = model.callCount;

    const res = await send("Jaki jest status T-1001?");

    expect(res.status).toBe(409);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(((await res.json()) as ErrorBody).error.code).toBe("APPROVAL_PENDING");
    expect(model.callCount).toBe(calls);
    expect(await pendingApprovals()).toHaveLength(1);
  });

  it("shows ticketNow after another refund, next to the description of the proposal", async () => {
    await start();
    const interruptId = await proposeRefund();
    await app.core.tickets.recordRefund(
      TENANT,
      "T-1001",
      {
        id: "other-refund",
        amountMinor: 10000,
        reason: "Inny zwrot",
        approvedBy: "human",
        createdAt: new Date("2026-12-06T10:00:00.000Z"),
      },
      app.core.refundPolicy,
    );

    const res = await getConversation();

    expect(res.status).toBe(200);
    const view = (await res.json()) as ConversationBody;
    expect(view).toMatchObject({
      conversationId: CONVERSATION,
      messages: [{ role: "user", text: REFUND_MESSAGE }],
    });
    expect(view.pendingApprovals).toEqual([
      {
        interruptId,
        toolCallId: "r1",
        toolName: TOOL_NAMES.requestRefund,
        args: { ticketId: "T-1001", amountMinor: 25000, reason: "Podwójne obciążenie karty" },
        description: expect.stringContaining("250,00 zł"),
        allowedDecisions: ["approve", "edit", "reject"],
        ticketNow: { status: "open", remainingMinor: 15000 },
        expiresAt: expect.any(String),
        expired: false,
      },
    ]);
  });

  it("answers 404 NOT_FOUND for a conversation without state", async () => {
    await start();
    const res = await getConversation("c-unknown");
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
  });

  it("answers 403 without support:agent on GET and on a decision", async () => {
    await start();
    const interruptId = await proposeRefund();
    const noAgent = authHeaders({ roles: [ROLES.refundApprove] });

    const get = await getConversation(CONVERSATION, noAgent);
    expect(get.status).toBe(403);
    expect(((await get.json()) as ErrorBody).error.code).toBe("FORBIDDEN");

    const post = await decide(interruptId, { type: "approve" }, "key-no-agent", noAgent);
    expect(post.status).toBe(403);
    expect(((await post.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
    expect(await pendingApprovals()).toHaveLength(1);
  });

  it("answers 400 VALIDATION_FAILED without idempotency-key or with a malformed interruptId", async () => {
    await start();
    const interruptId = await proposeRefund();

    const noKey = await fetch(
      `${app.url}/v1/conversations/${CONVERSATION}/approvals/${interruptId}`,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...approver() },
        body: JSON.stringify({ type: "approve" }),
      },
    );
    expect(noKey.status).toBe(400);
    expect(((await noKey.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");

    const badId = await decide("X".repeat(32), { type: "approve" }, "key-bad-id");
    expect(badId.status).toBe(400);
    expect(((await badId.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");

    const badBody = await decide(interruptId, { type: "respond", message: "x" }, "key-bad-body");
    expect(badBody.status).toBe(400);
    expect(await pendingApprovals()).toHaveLength(1);
  });
});
