import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterEach, describe, expect, it } from "vitest";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { RUN_BUDGET_ANSWER_TEXT } from "../../../src/middleware/run-token-budget.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { parseSse } from "../../support/sse.js";

type ChatBody = { reply: string; needsHuman: boolean; citations: unknown[]; warnings: string[] };

/** A model reply that calls one tool and used 600 tokens (`fakeModel` sets no usage itself). */
const callTool = (name: string, args: Record<string, unknown>, id: string) =>
  new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name, args, id, type: "tool_call" }],
    usage_metadata: { input_tokens: 500, output_tokens: 100, total_tokens: 600 },
  });

const BUDGET_FINAL = {
  answer: RUN_BUDGET_ANSWER_TEXT,
  citations: [],
  needsHuman: true,
  warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
};

describe("run token budget in the API (RUN_TOKEN_BUDGET=1000)", () => {
  let app: TestApp;
  let model: FakeBuiltModel;
  let metrics: RecordingMetrics;

  /** A fresh app per test: no model replies or metric events of another test. */
  const start = async () => {
    model = fakeModel();
    metrics = new RecordingMetrics();
    app = await startTestApp({
      env: { RUN_TOKEN_BUDGET: "1000" },
      core: {
        models: { agent: model, utility: fakeModel() },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        metrics,
      },
    });
  };

  afterEach(async () => {
    await app?.close();
  });

  const headers = () => ({ "content-type": "application/json", ...authHeaders() });

  /** Two `get_ticket` calls of 600 tokens each: the third model call is over the budget. */
  const useBudget = () =>
    model
      .respond(callTool(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, "g1"))
      .respond(callTool(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, "g2"));

  const budgetEvents = () => metrics.events.filter((event) => event.type === "budget_exceeded");

  it("answers POST /v1/chat with 200, the budget text, needsHuman and RUN_TOKEN_BUDGET, and records one budget_exceeded", async () => {
    await start();
    useBudget();

    const res = await fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ message: "Jaki jest status T-1001?" }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as ChatBody;
    expect({
      reply: body.reply,
      needsHuman: body.needsHuman,
      citations: body.citations,
      warnings: body.warnings,
    }).toEqual({
      reply: RUN_BUDGET_ANSWER_TEXT,
      needsHuman: true,
      citations: [],
      warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
    });
    expect(model.callCount).toBe(2);
    expect(budgetEvents()).toEqual([{ type: "budget_exceeded", scope: "run" }]);
  });

  it("ends the conversation stream with usage, final and done, the budget text only in final, and answers the next message as usual", async () => {
    await start();
    const send = (message: string) =>
      fetch(`${app.url}/v1/conversations/c-budget/messages`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ message }),
      });
    useBudget();

    const stopped = await send("Jaki jest status T-1001?");

    expect(stopped.status).toBe(200);
    const events = parseSse(await stopped.text());
    expect(events.map((event) => event.event)).toEqual([
      "tool_call",
      "tool_result",
      "tool_call",
      "tool_result",
      "usage",
      "final",
      "done",
    ]);
    expect(events.find((event) => event.event === "final")?.data).toEqual(BUDGET_FINAL);
    expect(model.callCount).toBe(2);
    expect(budgetEvents()).toEqual([{ type: "budget_exceeded", scope: "run" }]);

    model.respond(
      callTool(
        SUPPORT_ANSWER_TOOL,
        { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
        "a1",
      ),
    );
    const next = await send("A teraz?");

    const nextEvents = parseSse(await next.text());
    expect(nextEvents.find((event) => event.event === "final")?.data).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    expect(budgetEvents()).toHaveLength(1);
  });

  it("records no budget_exceeded for a turn under the budget", async () => {
    await start();
    model.respond(callTool(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, "g1")).respond(
      new AIMessage<StandardMessageStructure>({
        content: "",
        tool_calls: [
          {
            name: SUPPORT_ANSWER_TOOL,
            args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
            id: "a1",
            type: "tool_call",
          },
        ],
        usage_metadata: { input_tokens: 300, output_tokens: 99, total_tokens: 399 },
      }),
    );

    const res = await fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ message: "Jaki jest status T-1001?" }),
    });

    expect(((await res.json()) as ChatBody).reply).toBe("T-1001 jest otwarty");
    expect(budgetEvents()).toEqual([]);
  });
});
