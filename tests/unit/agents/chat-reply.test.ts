import { AIMessage, HumanMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { replyOnce } from "../../../src/agents/chat-reply.js";
import { AppError } from "../../../src/errors/app-error.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";

const prices: ModelPriceTable = {
  asOf: "2026-12-05",
  source: "test",
  models: {
    "openai:m": { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 },
  },
};

const usage = () => createUsageRecorder({ logger: createLogger({ LOG_LEVEL: "fatal" }), prices });

const opts = () => ({ requestId: "req-1", signal: new AbortController().signal });

describe("replyOnce", () => {
  it("returns the reply text, usage and cost from the price table", async () => {
    const model = fakeModel().respond(
      new AIMessage<StandardMessageStructure>({
        content: "Hej",
        usage_metadata: { input_tokens: 1_000, output_tokens: 500, total_tokens: 1_500 },
      }),
    );
    const result = await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", opts());
    expect(result.reply).toBe("Hej");
    expect(result.usage).toEqual({ inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 0 });
    expect(result.costUsd).toBeCloseTo((1_000 * 0.4 + 500 * 1.6) / 1_000_000, 12);
  });

  it("sends only the user message, without a system prompt or history", async () => {
    const model = fakeModel().respond(new AIMessage("Hej"));
    await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", opts());
    expect(model.callCount).toBe(1);
    const messages = model.calls[0]?.messages ?? [];
    expect(messages).toHaveLength(1);
    expect(HumanMessage.isInstance(messages[0])).toBe(true);
    expect(messages[0]?.text).toBe("Cześć");
  });

  it("passes the abort signal to the model", async () => {
    const model = fakeModel().respond(new AIMessage("Hej"));
    const options = opts();
    await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", options);
    expect(model.calls[0]?.options?.signal).toBe(options.signal);
  });

  it("gives null usage and cost when usage_metadata is missing", async () => {
    const recorder = usage();
    const model = fakeModel().respond(new AIMessage("Hej"));
    const result = await replyOnce({ model, spec: "openai:m", usage: recorder }, "Cześć", opts());
    expect(result).toEqual({ reply: "Hej", usage: null, costUsd: null });
    expect(recorder.missingUsageTotal).toBe(1);
  });
  it("turns an abort caused by the run time limit into RUN_TIMEOUT", async () => {
    // @langchain/openai reports an abort by its signal as AbortError, even when the signal timed out.
    const controller = new AbortController();
    controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    const abortError = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    const model = fakeModel().respond(abortError);
    const error = await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", {
      requestId: "req-1",
      signal: controller.signal,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("RUN_TIMEOUT");
    expect((error as AppError).cause).toBe(abortError);
  });

  it("keeps a provider error thrown just as the run time limit passed", async () => {
    const controller = new AbortController();
    controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
    const model = fakeModel().respond(rateLimit);
    const error = await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", {
      requestId: "req-1",
      signal: controller.signal,
    }).catch((e: unknown) => e);
    expect(error).toBe(rateLimit);
  });

  it("keeps an abort by the caller as it is", async () => {
    const controller = new AbortController();
    controller.abort();
    const abortError = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    const model = fakeModel().respond(abortError);
    const error = await replyOnce({ model, spec: "openai:m", usage: usage() }, "Cześć", {
      requestId: "req-1",
      signal: controller.signal,
    }).catch((e: unknown) => e);
    expect(error).toBe(abortError);
  });
});
