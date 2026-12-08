import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { MemorySaver } from "@langchain/langgraph";
import { createAgent, tool } from "langchain";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  RUN_BUDGET_ANSWER_TEXT,
  RUN_TOKEN_BUDGET_SOURCE,
  runBudgetReason,
  runTokenBudgetMiddleware,
  THREAD_TOO_LONG_ANSWER_TEXT,
} from "../../../src/middleware/run-token-budget.js";
import { ToolContextSchema } from "../../../src/tools/tool-context.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../../support/test-identity.js";

const MAX_TOKENS = 1000;

const ping = tool(async () => "pong", {
  name: "ping",
  description: "Answers pong.",
  schema: z.object({}),
});

let callId = 0;

/**
 * A model reply that calls `ping`. `fakeModel` sets no `usage_metadata`, so the reply carries its
 * own: `tokens` in total (input and output), or none for `undefined`.
 */
const pingReply = (tokens: number | undefined) => {
  callId += 1;
  return new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name: "ping", args: {}, id: `p${callId}`, type: "tool_call" }],
    ...(tokens === undefined
      ? {}
      : {
          usage_metadata: {
            input_tokens: tokens - 100,
            output_tokens: 100,
            total_tokens: tokens,
          },
        }),
  });
};

/**
 * A reply that calls `ping` with 100 output tokens and input tokens a provider should never send:
 * a missing field, NaN, Infinity or a negative number.
 */
const brokenInputReply = (inputTokens: number | undefined) => {
  callId += 1;
  return new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name: "ping", args: {}, id: `p${callId}`, type: "tool_call" }],
    usage_metadata: { input_tokens: inputTokens, output_tokens: 100, total_tokens: 100 } as {
      input_tokens: number;
      output_tokens: number;
      total_tokens: number;
    },
  });
};

/** A model reply with text only: it ends the run. */
const textReply = (text: string, tokens = 600) =>
  new AIMessage<StandardMessageStructure>({
    content: text,
    usage_metadata: { input_tokens: tokens - 100, output_tokens: 100, total_tokens: tokens },
  });

/** Agent with `ping` and the budget; `run` sends one employee message in thread `t`. */
function setup(
  model: FakeBuiltModel,
  options: Partial<Parameters<typeof runTokenBudgetMiddleware>[0]> = {},
) {
  const agent = createAgent({
    model,
    tools: [ping],
    contextSchema: ToolContextSchema,
    checkpointer: new MemorySaver(),
    middleware: [runTokenBudgetMiddleware({ maxTokens: MAX_TOKENS, ...options })],
  });
  const run = (text = "go") =>
    agent.invoke(
      { messages: [{ role: "user", content: text }] },
      { context: TEST_CONTEXT, configurable: { thread_id: "t" } },
    );
  return { agent, run };
}

describe("runTokenBudgetMiddleware", () => {
  it("is named RunTokenBudget", () =>
    expect(runTokenBudgetMiddleware({ maxTokens: MAX_TOKENS }).name).toBe("RunTokenBudget"));

  it("ends the run with the budget text after 2 model calls of 600 tokens and marks the message", async () => {
    const model = fakeModel()
      .respond(pingReply(600))
      .respond(pingReply(600))
      .respond(textReply("nie powinno paść"));
    const { run } = setup(model);

    const result = await run();

    const last = result.messages.at(-1);
    expect(model.callCount).toBe(2);
    expect(AIMessage.isInstance(last)).toBe(true);
    expect(last?.text).toBe(RUN_BUDGET_ANSWER_TEXT);
    expect(last?.additional_kwargs).toEqual({
      lc_source: RUN_TOKEN_BUDGET_SOURCE,
      budget_reason: "turn",
    });
    expect(AIMessage.isInstance(last) ? (last.tool_calls ?? []) : null).toEqual([]);
    expect(last === undefined ? undefined : runBudgetReason(last)).toBe("turn");
  });

  it("answers the next run of the same thread as usual: tokens of an earlier turn do not count", async () => {
    const model = fakeModel()
      .respond(pingReply(600))
      .respond(pingReply(600))
      .respond(pingReply(600))
      .respond(textReply("druga tura"));
    const { run } = setup(model);
    await run("pierwsza");

    const second = await run("druga");

    const last = second.messages.at(-1);
    expect(last?.text).toBe("druga tura");
    expect(last === undefined ? undefined : runBudgetReason(last)).toBeUndefined();
    expect(model.callCount).toBe(4);
  });

  it.each([
    [999, "lets the next model call through", "odpowiedź", 3],
    [1000, "stops before the next model call", RUN_BUDGET_ANSWER_TEXT, 2],
  ])("with %i tokens used %s", async (used, _case, text, modelCalls) => {
    const model = fakeModel()
      .respond(pingReply(500))
      .respond(pingReply(used - 500))
      .respond(textReply("odpowiedź"));
    const { run } = setup(model);

    const result = await run();

    expect([result.messages.at(-1)?.text, model.callCount]).toEqual([text, modelCalls]);
  });

  it("counts a reply without usage_metadata as 0 tokens", async () => {
    const model = fakeModel()
      .respond(pingReply(undefined))
      .respond(pingReply(undefined))
      .respond(pingReply(600))
      .respond(textReply("odpowiedź"));
    const { run } = setup(model);

    const result = await run();

    expect([result.messages.at(-1)?.text, model.callCount]).toEqual(["odpowiedź", 4]);
  });

  it.each([
    ["a missing field", undefined],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])(
    "counts input tokens that are %s as 0 instead of stopping the turn",
    async (_name, inputTokens) => {
      const model = fakeModel()
        .respond(brokenInputReply(inputTokens))
        .respond(pingReply(600))
        .respond(textReply("odpowiedź"));
      const { run } = setup(model);

      const result = await run();

      expect([result.messages.at(-1)?.text, model.callCount]).toEqual(["odpowiedź", 3]);
    },
  );

  it("counts negative input tokens as 0, so they do not hide the tokens of later replies", async () => {
    const onExceeded = vi.fn();
    const model = fakeModel()
      .respond(brokenInputReply(-5000))
      .respond(pingReply(600))
      .respond(pingReply(600))
      .respond(textReply("nie powinno paść"));
    const { run } = setup(model, { onExceeded });

    const result = await run();

    expect([result.messages.at(-1)?.text, model.callCount]).toEqual([RUN_BUDGET_ANSWER_TEXT, 3]);
    expect(onExceeded).toHaveBeenCalledWith(expect.objectContaining({ usedTokens: 1300 }));
  });

  it("calls onExceeded once with the run's requestId and tenantId, the tokens used and the model calls", async () => {
    const onExceeded = vi.fn();
    const model = fakeModel().respond(pingReply(600)).respond(pingReply(600));
    const { run } = setup(model, { onExceeded });

    await run();

    expect(onExceeded.mock.calls).toEqual([
      [
        {
          requestId: TEST_REQUEST_ID,
          tenantId: TEST_CONTEXT.tenantId,
          usedTokens: 1200,
          maxTokens: MAX_TOKENS,
          modelCalls: 2,
          reason: "turn",
        },
      ],
    ]);
  });

  it("does not call onExceeded for a run under the budget", async () => {
    const onExceeded = vi.fn();
    const model = fakeModel().respond(pingReply(600)).respond(textReply("odpowiedź", 300));
    const { run } = setup(model, { onExceeded });

    await run();

    expect(onExceeded).not.toHaveBeenCalled();
  });

  it("ends the run with the budget text when onExceeded throws", async () => {
    const onExceeded = vi.fn(() => {
      throw new Error("hook failed");
    });
    const model = fakeModel().respond(pingReply(600)).respond(pingReply(600));
    const { run } = setup(model, { onExceeded });

    const result = await run();

    expect(onExceeded).toHaveBeenCalledTimes(1);
    expect(result.messages.at(-1)?.text).toBe(RUN_BUDGET_ANSWER_TEXT);
  });

  it("ends a turn whose first model call used the whole budget with the long-thread text, and the next turn the same way", async () => {
    const onExceeded = vi.fn();
    const model = fakeModel()
      .respond(pingReply(1000))
      .respond(pingReply(1400))
      .respond(textReply("nie powinno paść"));
    const { run } = setup(model, { onExceeded });

    const first = await run("pierwsza");

    const last = first.messages.at(-1);
    expect([last?.text, model.callCount]).toEqual([THREAD_TOO_LONG_ANSWER_TEXT, 1]);
    expect(last?.additional_kwargs).toEqual({
      lc_source: RUN_TOKEN_BUDGET_SOURCE,
      budget_reason: "thread",
    });
    expect(last === undefined ? undefined : runBudgetReason(last)).toBe("thread");
    expect(onExceeded.mock.calls).toEqual([
      [expect.objectContaining({ usedTokens: 1000, modelCalls: 1, reason: "thread" })],
    ]);

    const second = await run("druga");

    expect([second.messages.at(-1)?.text, model.callCount]).toEqual([
      THREAD_TOO_LONG_ANSWER_TEXT,
      2,
    ]);
    expect(onExceeded.mock.calls.at(-1)).toEqual([
      expect.objectContaining({ usedTokens: 1400, modelCalls: 1, reason: "thread" }),
    ]);
  });

  it("still answers a turn of the long thread that needs one model call", async () => {
    const model = fakeModel().respond(pingReply(1000)).respond(textReply("od razu", 1500));
    const { run } = setup(model);
    const first = await run("pierwsza");
    expect(first.messages.at(-1)?.text).toBe(THREAD_TOO_LONG_ANSWER_TEXT);

    const second = await run("druga");

    expect([second.messages.at(-1)?.text, model.callCount]).toEqual(["od razu", 2]);
  });
});

describe("runBudgetReason", () => {
  it("gives undefined for a model reply and for another lc_source", () => {
    expect(runBudgetReason(new AIMessage("Dzień dobry"))).toBeUndefined();
    expect(
      runBudgetReason(
        new AIMessage({ content: "x", additional_kwargs: { lc_source: "summarization" } }),
      ),
    ).toBeUndefined();
  });

  it("gives undefined for a marked message with an unknown reason", () =>
    expect(
      runBudgetReason(
        new AIMessage({
          content: "x",
          additional_kwargs: { lc_source: RUN_TOKEN_BUDGET_SOURCE, budget_reason: "other" },
        }),
      ),
    ).toBeUndefined());
});
