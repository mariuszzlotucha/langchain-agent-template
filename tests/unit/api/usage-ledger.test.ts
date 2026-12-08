import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterEach, describe, expect, it } from "vitest";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { ROLES } from "../../../src/domain/identity.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { SchemaRoutedModel } from "../../fakes/schema-routed-model.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { parseSse } from "../../support/sse.js";

/** The app's clock: every model call of these tests ends on this UTC day. */
const NOW = new Date("2026-01-01T10:00:00Z");
const DAY = "2026-01-01";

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

describe("daily token usage of a tenant in the API", () => {
  let app: TestApp;
  let model: FakeBuiltModel;
  let utility: SchemaRoutedModel;

  /** A fresh app per test: an empty ledger and no model replies of another test. */
  const start = async () => {
    model = fakeModel();
    utility = new SchemaRoutedModel();
    app = await startTestApp({
      core: {
        models: { agent: model, utility },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        clock: new FixedClock(NOW),
      },
    });
  };

  afterEach(async () => {
    await app?.close();
  });

  const used = (tenantId = "t1") => app.core.ports.usageLedger.get(tenantId, DAY);

  const chat = (message: string, headers = authHeaders()) =>
    fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ message }),
    });

  const send = (conversationId: string, message: string) =>
    fetch(`${app.url}/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      body: JSON.stringify({ message }),
    });

  it("adds the tokens of every model call of a POST /v1/chat turn", async () => {
    await start();
    model
      .respond(
        callTool(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, "g1", { input: 500, output: 100 }),
      )
      .respond(answer("T-1001 jest otwarty", "a1", { input: 300, output: 99 }));

    const res = await chat("Jaki jest status T-1001?");

    expect(res.status).toBe(200);
    expect(await used()).toBe(999);
  });

  it("adds the tokens of a multi-query call made inside a tool", async () => {
    await start();
    utility
      .usage({ input_tokens: 40, output_tokens: 2, total_tokens: 42 })
      .answer("multi_query", { queries: ["zwrot towaru termin"] });
    model
      .respond(
        callTool(TOOL_NAMES.searchKnowledgeBase, { query: "zwrot towaru" }, "s1", {
          input: 500,
          output: 100,
        }),
      )
      .respond(answer("Masz 14 dni.", "a1", { input: 300, output: 99 }));

    const res = await chat("Ile mam dni na zwrot?");

    expect(res.status).toBe(200);
    expect(utility.callCount).toBe(1);
    expect(await used()).toBe(999 + 42);
  });

  it("adds the tokens of a conversation turn sent as SSE", async () => {
    await start();
    model
      .respond(
        callTool(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, "g1", { input: 500, output: 100 }),
      )
      .respond(answer("T-1001 jest otwarty", "a1", { input: 300, output: 99 }));

    const res = await send("c-usage", "Jaki jest status T-1001?");

    const events = parseSse(await res.text());
    expect(events.map((event) => event.event)).toContain("final");
    expect(await used()).toBe(999);
  });

  it("adds the tokens of the turn that waits on a refund and of its decision", async () => {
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
    expect(await used()).toBe(1210);

    model.respond(answer("Zwrot został wykonany.", "a1", { input: 3600, output: 10 }));
    const res = await fetch(`${app.url}/v1/conversations/c-refund/approvals/${interruptId}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "key-usage-ledger-1",
        ...authHeaders({ roles: [ROLES.supportAgent, ROLES.refundApprove] }),
      },
      body: JSON.stringify({ type: "approve" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed" });
    expect(await used()).toBe(1210 + 3610);
  });

  it("adds the tokens of every model call of a ticket triage", async () => {
    await start();
    utility
      .usage({ input_tokens: 1000, output_tokens: 500, total_tokens: 1500 })
      .answer("triage_classification", {
        category: "billing",
        priority: "normal",
        rationale: "test",
      })
      .answer("triage_draft", { draftReply: "Masz 14 dni na zwrot. [S1]", citedSourceIds: ["S1"] });

    const res = await fetch(`${app.url}/v1/tickets/T-1001/triage`, {
      method: "POST",
      headers: authHeaders(),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "completed", outcome: "auto_replied" });
    // Classification, multi-query and the draft: each structured call is one model call.
    expect(utility.callCount).toBe(3);
    expect(await used()).toBe(4500);
  });

  it("keeps the counter of one tenant apart from a turn of another tenant", async () => {
    await start();
    model.respond(answer("Cześć", "a1", { input: 100, output: 20 }));
    expect((await chat("Cześć")).status).toBe(200);
    expect(await used("t1")).toBe(120);

    model.respond(answer("Cześć", "a2", { input: 7, output: 3 }));
    const other = await chat("Cześć", authHeaders({ tenantId: "t2", userId: "u2" }));

    expect(other.status).toBe(200);
    expect(await used("t1")).toBe(120);
    expect(await used("t2")).toBe(10);
  });

  it("adds nothing for a turn whose model reports no usage", async () => {
    await start();
    model.respondWithTools([
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer: "Cześć", citations: [], needsHuman: false },
        id: "a1",
      },
    ]);

    expect((await chat("Cześć")).status).toBe(200);

    expect(await used()).toBe(0);
  });
});
