import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { ROLES } from "../../../src/domain/identity.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { MetricEvent } from "../../../src/ports/metrics.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { SchemaRoutedModel } from "../../fakes/schema-routed-model.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { parseSse } from "../../support/sse.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };

/** The app's clock: 14 h (50400 s) before the next midnight UTC. */
const NOW = new Date("2026-01-01T10:00:00Z");
const DAY = "2026-01-01";
const BUDGET = 100;

/** A model reply that calls one tool and reports `input` and `output` tokens. */
const callTool = (
  name: string,
  args: Record<string, unknown>,
  id: string,
  usage: { input: number; output: number },
) =>
  new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name, args, id, type: "tool_call" }],
    usage_metadata: {
      input_tokens: usage.input,
      output_tokens: usage.output,
      total_tokens: usage.input + usage.output,
    },
  });

const answer = (text: string, id: string, usage: { input: number; output: number }) =>
  callTool(SUPPORT_ANSWER_TOOL, { answer: text, citations: [], needsHuman: false }, id, usage);

/** Metrics sink whose `record` throws for `budget_exceeded` only. */
class BudgetEventFailingMetrics extends RecordingMetrics {
  override record(event: MetricEvent): void {
    if (event.type === "budget_exceeded") throw new Error("metrics sink down");
    super.record(event);
  }
}

describe("daily token budget of a tenant in the API (TENANT_DAILY_TOKEN_BUDGET=100)", () => {
  let app: TestApp;
  let model: FakeBuiltModel;
  let utility: SchemaRoutedModel;
  let ledger: InMemoryUsageLedger;
  let clock: FixedClock;
  let metrics: RecordingMetrics;
  let lines: string[];

  /**
   * A fresh app per test: its own ledger, clock and metric events, so the counter of one test
   * never blocks another.
   */
  const start = async (
    options: { budget?: number; metrics?: RecordingMetrics; ledger?: InMemoryUsageLedger } = {},
  ) => {
    model = fakeModel();
    utility = new SchemaRoutedModel();
    ledger = options.ledger ?? new InMemoryUsageLedger();
    clock = new FixedClock(NOW);
    metrics = options.metrics ?? new RecordingMetrics();
    lines = [];
    app = await startTestApp({
      env: { TENANT_DAILY_TOKEN_BUDGET: String(options.budget ?? BUDGET) },
      core: {
        logger: createLogger({ LOG_LEVEL: "info" }, { write: (line: string) => lines.push(line) }),
        models: { agent: model, utility },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        clock,
        usageLedger: ledger,
        metrics,
      },
    });
  };

  afterEach(async () => {
    await app?.close();
  });

  const json = (headers: Record<string, string>) => ({
    "content-type": "application/json",
    ...headers,
  });

  const chat = (headers = authHeaders(), body: unknown = { message: "Jak zwrócić towar?" }) =>
    fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: json(headers),
      body: JSON.stringify(body),
    });

  const send = (conversationId: string, message = "Jak zwrócić towar?") =>
    fetch(`${app.url}/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: json(authHeaders()),
      body: JSON.stringify({ message }),
    });

  const triage = (ticketId: string) =>
    fetch(`${app.url}/v1/tickets/${ticketId}/triage`, { method: "POST", headers: authHeaders() });

  const budgetEvents = () => metrics.events.filter((event) => event.type === "budget_exceeded");

  /** `tenant daily token budget exceeded` log entries, parsed. */
  const budgetLogs = () =>
    lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.msg === "tenant daily token budget exceeded");

  const expectBudgetExceeded = async (res: Response) => {
    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(res.headers.get("retry-after")).toBe("50400");
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error).toEqual({
      code: "BUDGET_EXCEEDED",
      message: "Daily token budget exceeded",
      requestId: res.headers.get("x-request-id"),
    });
    expect(text).not.toContain("retryAfterSeconds");
  };

  describe("tenant t1 has used 100 tokens today", () => {
    it("answers POST /v1/chat with 429 BUDGET_EXCEEDED and Retry-After 50400, without the model", async () => {
      await start();
      await ledger.add("t1", DAY, 100);

      await expectBudgetExceeded(await chat());

      expect(model.callCount).toBe(0);
    });

    it("answers POST …/messages with 429 as JSON, before the stream opens", async () => {
      await start();
      await ledger.add("t1", DAY, 100);

      await expectBudgetExceeded(await send("c-budget"));

      expect(model.callCount).toBe(0);
    });

    it("answers POST …/triage with 429, without the model", async () => {
      await start();
      await ledger.add("t1", DAY, 100);

      await expectBudgetExceeded(await triage("T-1001"));

      expect(utility.structuredCalls).toEqual([]);
    });

    it("records one budget_exceeded with scope tenant_day and logs a warn with the tenant, the usage and the budget", async () => {
      await start();
      await ledger.add("t1", DAY, 100);

      expect((await chat()).status).toBe(429);

      expect(budgetEvents()).toEqual([{ type: "budget_exceeded", scope: "tenant_day" }]);
      expect(budgetLogs()).toHaveLength(1);
      expect(budgetLogs()[0]).toMatchObject({
        level: 40,
        tenantId: "t1",
        usedTokens: 100,
        maxTokens: 100,
      });
    });

    it("answers 403 to a caller without the role, before the budget, and 429 before body validation", async () => {
      await start();
      await ledger.add("t1", DAY, 100);

      const forbidden = await chat(authHeaders({ roles: [] }));
      expect(forbidden.status).toBe(403);
      expect(((await forbidden.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
      expect(forbidden.headers.get("retry-after")).toBeNull();
      // The request never reached the budget guard.
      expect(budgetEvents()).toEqual([]);

      // Without the budget this gets 400 VALIDATION_FAILED.
      await expectBudgetExceeded(await chat(authHeaders(), { message: "" }));
    });

    it("lets tenant t2 without usage through", async () => {
      await start();
      await ledger.add("t1", DAY, 100);
      expect((await chat()).status).toBe(429);

      model.respond(answer("Masz 14 dni.", "a1", { input: 7, output: 3 }));
      const other = await chat(authHeaders({ tenantId: "t2", userId: "u2" }));

      expect(other.status).toBe(200);
      expect(await ledger.get("t2", DAY)).toBe(10);
    });

    it("lets the request through on the next UTC day", async () => {
      await start();
      await ledger.add("t1", DAY, 100);
      expect((await chat()).status).toBe(429);

      clock.set(new Date("2026-01-02T00:00:00Z"));
      model.respond(answer("Masz 14 dni.", "a1", { input: 7, output: 3 }));
      const res = await chat();

      expect(res.status).toBe(200);
      expect(budgetEvents()).toHaveLength(1);
    });

    it("keeps the 429 when the metrics sink fails and logs one warn with the requestId", async () => {
      await start({ metrics: new BudgetEventFailingMetrics() });
      await ledger.add("t1", DAY, 100);

      const res = await chat();
      await expectBudgetExceeded(res);

      expect(budgetLogs()).toHaveLength(1);
      const failures = lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => entry.msg === "tenant budget metric failed");
      expect(failures).toHaveLength(1);
      expect(failures[0]).toMatchObject({ level: 40, requestId: res.headers.get("x-request-id") });
      expect(failures[0]).not.toHaveProperty("stack");
    });
  });

  it("lets a request at 99 tokens through and answers the next one with 429 (soft limit)", async () => {
    await start();
    await ledger.add("t1", DAY, 99);
    model.respond(answer("Masz 14 dni.", "a1", { input: 100, output: 20 }));

    const first = await chat();

    expect(first.status).toBe(200);
    expect(await ledger.get("t1", DAY)).toBe(219);
    expect(budgetEvents()).toEqual([]);

    await expectBudgetExceeded(await chat());
    expect(model.callCount).toBe(1);
  });

  it("lets the approval of a waiting refund through over the budget", async () => {
    await start();
    model.respond(
      callTool(
        TOOL_NAMES.requestRefund,
        { ticketId: "T-1001", amountMinor: 25000, reason: "Podwójne obciążenie karty" },
        "r1",
        { input: 1200, output: 10 },
      ),
    );
    const proposed = parseSse(await (await send("c-refund", "Zwróć 250 zł dla T-1001")).text());
    const required = proposed.find((event) => event.event === "approval_required");
    const { interruptId } = (required?.data ?? {}) as { interruptId: string };
    expect(await ledger.get("t1", DAY)).toBe(1210);
    // New work of the tenant is refused now.
    expect((await send("c-refund")).status).toBe(429);

    model.respond(answer("Zwrot został wykonany.", "a1", { input: 3600, output: 10 }));
    const res = await fetch(`${app.url}/v1/conversations/c-refund/approvals/${interruptId}`, {
      method: "POST",
      headers: json({
        "idempotency-key": "key-tenant-budget-1",
        ...authHeaders({ roles: [ROLES.supportAgent, ROLES.refundApprove] }),
      }),
      body: JSON.stringify({ type: "approve" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed" });
  });

  it("lets …/triage/resume of a waiting escalation through over the budget", async () => {
    await start();
    utility.answer("triage_classification", {
      category: "refund",
      priority: "normal",
      rationale: "test",
    });
    const escalated = await triage("T-1003");
    expect(escalated.status).toBe(200);
    const { interruptId } = (await escalated.json()) as { interruptId: string };
    await ledger.add("t1", DAY, 100);
    // New work of the tenant is refused now.
    expect((await triage("T-1001")).status).toBe(429);

    const res = await fetch(`${app.url}/v1/tickets/T-1003/triage/resume`, {
      method: "POST",
      headers: json({
        "idempotency-key": "key-tenant-budget-2",
        ...authHeaders({ userId: "lead-1", roles: [ROLES.supportLead] }),
      }),
      body: JSON.stringify({ interruptId, assignee: "lead_1" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed", outcome: "escalated" });
  });

  it("with budget 0 lets a tenant with 1 000 000 000 tokens through and never reads the ledger", async () => {
    await start({ budget: 0 });
    await ledger.add("t1", DAY, 1_000_000_000);
    const get = vi.spyOn(ledger, "get");
    model.respond(answer("Masz 14 dni.", "a1", { input: 7, output: 3 }));

    const res = await chat();

    expect(res.status).toBe(200);
    expect(get).not.toHaveBeenCalled();
    expect(budgetEvents()).toEqual([]);
  });

  it("answers 500 INTERNAL when the ledger cannot be read", async () => {
    await start();
    vi.spyOn(ledger, "get").mockRejectedValue(new Error("db password=hunter2"));

    const res = await chat();

    expect(res.status).toBe(500);
    const text = await res.text();
    expect((JSON.parse(text) as ErrorBody).error.code).toBe("INTERNAL");
    expect(text).not.toContain("hunter2");
    expect(model.callCount).toBe(0);
    expect(budgetEvents()).toEqual([]);
  });
});
