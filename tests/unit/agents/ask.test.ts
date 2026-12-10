import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type StandardMessageStructure,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it, vi } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { askSupportAgent } from "../../../src/agents/support/ask.js";
import { FALLBACK_ANSWER_TEXT } from "../../../src/agents/support/finalize.js";
import {
  createSupportAgent,
  type SupportAgent,
} from "../../../src/agents/support/support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { createCore } from "../../../src/composition.js";
import { AppError, toAppError } from "../../../src/errors/app-error.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { systemClock } from "../../../src/ports/clock.js";
import { supportRunVersions } from "../../../src/prompts/registry.js";
import { toolContextFor } from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { staticRetriever } from "../../support/kb-retriever.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { TEST_CANARY } from "../../support/test-canary.js";
import { testEnv } from "../../support/test-env.js";
import { TEST_CONTEXT, TEST_IDENTITY, TEST_REQUEST_ID } from "../../support/test-identity.js";

const prices: ModelPriceTable = {
  asOf: "2026-12-05",
  source: "test",
  models: {
    "openai:m": { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 },
  },
};

const quietLogger = createLogger({ LOG_LEVEL: "fatal" });

const recorder = () => createUsageRecorder({ logger: quietLogger, prices });

/** Run versions of the turns that have no env. */
const VERSIONS = { model: "openai:gpt-4.1-mini", prompt: "support@1,multi_query@1", index: "v1" };

/** pino logger writing JSON lines to memory. */
function memoryLogger(level: "info" | "debug" = "info") {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger(
    { LOG_LEVEL: level },
    { write: (line: string) => void lines.push(JSON.parse(line)) },
  );
  return { logger, lines };
}

/** One model call of `ScriptedModel`: gets the call's abort signal, returns the reply. */
type Step = (signal: AbortSignal | undefined) => Promise<BaseMessage>;

/**
 * Chat model whose calls can wait. `fakeModel()` answers at once, and its `bindTools` returns a
 * new model, so a subclass of it would lose an overridden `_generate`.
 */
class ScriptedModel extends BaseChatModel {
  readonly #steps: Step[];
  callCount = 0;

  constructor(steps: Step[]) {
    super({});
    this.#steps = steps;
  }

  _llmType(): string {
    return "scripted";
  }

  override bindTools(): this {
    return this;
  }

  async _generate(
    _messages: BaseMessage[],
    options: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    const step = this.#steps[this.callCount];
    this.callCount += 1;
    if (step === undefined) throw new Error(`ScriptedModel: no step for call ${this.callCount}`);
    return { generations: [{ text: "", message: await step(options.signal) }] };
  }
}

const usageMetadata = (input: number, output: number) => ({
  input_tokens: input,
  output_tokens: output,
  total_tokens: input + output,
});

/** Model reply calling `name` with `args`, optionally with `usage_metadata`. */
const toolCall = (
  name: string,
  args: Record<string, unknown>,
  id: string,
  usage?: { input: number; output: number },
) =>
  new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name, args, id, type: "tool_call" }],
    ...(usage ? { usage_metadata: usageMetadata(usage.input, usage.output) } : {}),
  });

const finalAnswer = (answer: string, usage?: { input: number; output: number }) =>
  toolCall(SUPPORT_ANSWER_TOOL, { answer, citations: [], needsHuman: false }, "final", usage);

const askTicket = (id: string, usage?: { input: number; output: number }) =>
  toolCall(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, id, usage);

const cost = (input: number, output: number) => (input * 0.4 + output * 1.6) / 1_000_000;

function setup(model: BaseChatModel, usage = recorder(), logger = quietLogger) {
  const agent = createSupportAgent({
    canary: TEST_CANARY,
    model,
    tickets: new InMemoryTicketRepository(seedTickets("t1")),
    retriever: staticRetriever(),
    retryDelays: { initialDelayMs: 1, maxDelayMs: 2 },
  });
  return {
    deps: {
      agent,
      spec: "openai:m",
      versions: VERSIONS,
      usage,
      callbacks: [],
      logger,
      metrics: new RecordingMetrics(),
      usageLedger: new InMemoryUsageLedger(),
      clock: systemClock,
      canary: TEST_CANARY,
    },
    usage,
  };
}

const opts = (signal: AbortSignal = new AbortController().signal) => ({
  signal,
  recursionLimit: testEnv().RECURSION_LIMIT,
  context: TEST_CONTEXT,
});

const timeoutReason = () =>
  new DOMException("The operation was aborted due to timeout", "TimeoutError");
const abortError = () => Object.assign(new Error("Request was aborted."), { name: "AbortError" });

describe("askSupportAgent", () => {
  it("returns the final answer, usage and cost from the price table", async () => {
    const model = fakeModel().respond(finalAnswer("Hej", { input: 1_000, output: 500 }));
    const { deps } = setup(model);
    const result = await askSupportAgent(deps, "Cześć", opts());
    expect(result.answer).toEqual({
      answer: "Hej",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    expect(result.usage).toEqual({ inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 0 });
    expect(result.costUsd).toBeCloseTo(cost(1_000, 500), 12);
    expect(result.modelCalls).toBe(1);
  });

  it("sends the system prompt and only the user message, without history", async () => {
    const model = fakeModel().respond(finalAnswer("Hej"));
    const { deps } = setup(model);
    await askSupportAgent(deps, "Cześć", opts());
    expect(model.callCount).toBe(1);
    const messages = model.calls[0]?.messages ?? [];
    expect(messages).toHaveLength(2);
    expect(SystemMessage.isInstance(messages[0])).toBe(true);
    expect(HumanMessage.isInstance(messages[1])).toBe(true);
    expect(messages[1]?.text).toBe("Cześć");
  });

  it("passes the abort signal to the model", async () => {
    const controller = new AbortController();
    let abortReachedModel = false;
    const model = fakeModel();
    model.respond(() => {
      controller.abort();
      abortReachedModel = model.calls.at(-1)?.options?.signal?.aborted === true;
      return finalAnswer("Hej");
    });
    const { deps } = setup(model);
    await askSupportAgent(deps, "Cześć", opts(controller.signal)).catch(() => undefined);
    expect(abortReachedModel).toBe(true);
  });

  it("gives null usage and cost when usage_metadata is missing", async () => {
    const usage = recorder();
    const model = fakeModel().respond(new AIMessage("Hej"));
    const { deps } = setup(model, usage);
    const result = await askSupportAgent(deps, "Cześć", opts());
    expect(result).toEqual({
      answer: {
        answer: "Hej",
        citations: [],
        needsHuman: false,
        warnings: ["NO_STRUCTURED_RESPONSE"],
      },
      structuredOutput: "missing",
      usage: null,
      costUsd: null,
      modelCalls: 1,
      failedModelCalls: 0,
      lastInputTokens: 0,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 0 },
    });
    expect(usage.missingUsageTotal).toBe(1);
  });

  it("sums usage and cost over every model call of the run", async () => {
    const model = fakeModel()
      .respond(askTicket("c1", { input: 1_000, output: 100 }))
      .respond(finalAnswer("T-1001 jest otwarty", { input: 2_000, output: 300 }));
    const { deps } = setup(model);
    const result = await askSupportAgent(deps, "Status T-1001?", opts());
    expect(result.answer.answer).toBe("T-1001 jest otwarty");
    expect(result.usage).toEqual({ inputTokens: 3_000, outputTokens: 400, cacheReadTokens: 0 });
    expect(result.costUsd).toBeCloseTo(cost(1_000, 100) + cost(2_000, 300), 12);
    expect(result.modelCalls).toBe(2);
  });

  describe("with a support_answer retried in the same turn", () => {
    // StructuredAnswerRetry turns an invalid support_answer into a failed tool result and asks the
    // model again (ustalenie 56); each of the two model calls is counted once.
    it("counts the model reply that follows a failed support_answer", async () => {
      const valid = { answer: "Hej", citations: [], needsHuman: false };
      const model = fakeModel()
        .respond(
          toolCall(SUPPORT_ANSWER_TOOL, { ...valid, answer: "" }, "a1", {
            input: 1_000,
            output: 100,
          }),
        )
        .respond(toolCall(SUPPORT_ANSWER_TOOL, valid, "a2", { input: 2_000, output: 300 }));
      const { deps } = setup(model);
      const result = await askSupportAgent(deps, "Cześć", opts());
      expect(result.answer.answer).toBe("Hej");
      expect(result.modelCalls).toBe(2);
      expect(result.usage).toEqual({ inputTokens: 3_000, outputTokens: 400, cacheReadTokens: 0 });
      expect(result.costUsd).toBeCloseTo(cost(1_000, 100) + cost(2_000, 300), 12);
    });

    it("counts the last reply when the run ends without a structured response", async () => {
      const model = fakeModel()
        .respond(toolCall(SUPPORT_ANSWER_TOOL, { answer: "" }, "a1", { input: 1_000, output: 100 }))
        .respond(
          new AIMessage<StandardMessageStructure>({
            content: "Hej",
            usage_metadata: usageMetadata(2_000, 300),
          }),
        );
      const { deps } = setup(model);
      const result = await askSupportAgent(deps, "Cześć", opts());
      expect(result.answer.warnings).toEqual(["NO_STRUCTURED_RESPONSE"]);
      expect(result.modelCalls).toBe(2);
      expect(result.usage).toEqual({ inputTokens: 3_000, outputTokens: 400, cacheReadTokens: 0 });
    });
  });

  it("does not count the toolStrategy closing message", async () => {
    // A valid support_answer ends the run with an extra AIMessage ("Returning structured
    // response: ..."); it is not a model call.
    const model = fakeModel()
      .respond(askTicket("c1", { input: 1_000, output: 100 }))
      .respond(finalAnswer("T-1001 jest otwarty", { input: 2_000, output: 300 }));
    const { deps } = setup(model);
    const result = await askSupportAgent(deps, "Status T-1001?", opts());
    expect(result.answer.warnings).toEqual([]);
    expect(result.modelCalls).toBe(model.callCount);
    expect(result.modelCalls).toBe(2);
  });

  it("gives a null cost but keeps the known usage when one model call has no usage", async () => {
    const usage = recorder();
    const model = fakeModel()
      .respond(askTicket("c1", { input: 1_000, output: 100 }))
      .respond(finalAnswer("T-1001 jest otwarty"));
    const { deps } = setup(model, usage);
    const result = await askSupportAgent(deps, "Status T-1001?", opts());
    expect(result.usage).toEqual({ inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 });
    expect(result.costUsd).toBeNull();
    expect(result.modelCalls).toBe(2);
    expect(usage.missingUsageTotal).toBe(1);
  });

  it("falls back to the fixed answer that needs a human when the model says nothing", async () => {
    const model = fakeModel().respond(new AIMessage(""));
    const { deps } = setup(model);
    const result = await askSupportAgent(deps, "Cześć", opts());
    expect(result.answer).toEqual({
      answer: FALLBACK_ANSWER_TEXT,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    });
  });

  it("runs the tools with the given context", async () => {
    const model = fakeModel()
      .respond(askTicket("c1"))
      .respond((messages) => {
        const result = messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "c1");
        return finalAnswer(result?.text ?? "brak");
      });
    const { deps } = setup(model);
    const other = await askSupportAgent(deps, "Status T-1001?", {
      ...opts(),
      context: toolContextFor({ ...TEST_IDENTITY, tenantId: "t2" }, TEST_REQUEST_ID),
    });
    // The repository holds tickets of t1 only, so tenant t2 does not see T-1001.
    expect(other.answer.answer).toBe("TICKET_NOT_FOUND");
  });

  it("passes requestId and the run versions to the model and tool callbacks", async () => {
    const model = fakeModel().respond(askTicket("c1")).respond(finalAnswer("T-1001 jest otwarty"));
    const recording = new RecordingCallbackHandler();
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: new InMemoryTicketRepository(seedTickets("t1")),
      retriever: staticRetriever(),
    });
    await askSupportAgent(
      {
        agent,
        spec: "openai:m",
        versions: VERSIONS,
        usage: recorder(),
        callbacks: [recording],
        logger: quietLogger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Status T-1001?",
      opts(),
    );
    const kinds = recording.starts.map((s) => s.kind);
    expect(kinds.filter((k) => k === "chat_model")).toHaveLength(2);
    expect(kinds).toContain("tool");
    for (const start of recording.starts) {
      expect(start.metadata).toMatchObject({
        requestId: TEST_REQUEST_ID,
        tenantId: "t1",
        userIdHash: TEST_CONTEXT.userIdHash,
        model: "openai:gpt-4.1-mini",
        promptVersion: "support@1,multi_query@1",
        indexVersion: "v1",
      });
      expect(start.tags).toEqual(
        expect.arrayContaining(["agent:support", "tenant:t1", "prompt:support@1,multi_query@1"]),
      );
    }
  });

  it("rejects a context without requestId", async () => {
    // LangGraph checks the context against contextSchema before the first node, so the run fails
    // before any model call; the same check in ToolErrorSanitizer is covered in its own test.
    const model = fakeModel().respond(askTicket("c1")).respond(finalAnswer("Hej"));
    const { deps } = setup(model);
    const { requestId: _omitted, ...withoutRequestId } = TEST_CONTEXT;
    const error = await askSupportAgent(deps, "Status T-1001?", {
      ...opts(),
      context: withoutRequestId as typeof TEST_CONTEXT,
    }).catch((e: unknown) => e);
    // A $ZodError of zod/v4/core, not the classic ZodError, so toAppError gives INTERNAL.
    expect(error).toBeInstanceOf(Error);
    expect((error as { issues?: Array<{ path: unknown[] }> }).issues?.map((i) => i.path)).toEqual([
      ["requestId"],
    ]);
    expect(toAppError(error).code).toBe("INTERNAL");
    expect(model.callCount).toBe(0);
  });

  it("stops the run at the given recursion limit with RUN_LIMIT_EXCEEDED", async () => {
    const model = fakeModel();
    for (let i = 0; i < 10; i++) model.respond(askTicket(`loop${i}`));
    const { deps } = setup(model);
    const error = await askSupportAgent(deps, "pętla", { ...opts(), recursionLimit: 20 }).catch(
      (e: unknown) => e,
    );
    expect((error as Error).name).toBe("GraphRecursionError");
    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
    // At the default RECURSION_LIMIT (80) the model call limit ends the same loop after 8 calls
    // (ustalenie 87); 20 allows fewer, but at least one.
    expect(model.callCount).toBeGreaterThan(0);
    expect(model.callCount).toBeLessThan(6);
  });

  it("turns an abort caused by the run time limit into RUN_TIMEOUT", async () => {
    // @langchain/openai reports an abort by its signal as AbortError, even when the signal timed out.
    const controller = new AbortController();
    const aborted = abortError();
    const model = fakeModel().respond(() => {
      controller.abort(timeoutReason());
      return aborted;
    });
    const { deps } = setup(model);
    const error = await askSupportAgent(deps, "Cześć", opts(controller.signal)).catch(
      (e: unknown) => e,
    );
    expect(toAppError(error).code).toBe("RUN_TIMEOUT");
  });

  it("turns an AbortError the agent throws after the run time limit into RUN_TIMEOUT", async () => {
    const controller = new AbortController();
    controller.abort(timeoutReason());
    const aborted = abortError();
    const agent = {
      invoke: () => Promise.reject(aborted),
    } as unknown as SupportAgent;
    const error = await askSupportAgent(
      {
        agent,
        spec: "openai:m",
        versions: VERSIONS,
        usage: recorder(),
        callbacks: [],
        logger: quietLogger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Cześć",
      opts(controller.signal),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("RUN_TIMEOUT");
    expect((error as AppError).cause).toBe(aborted);
  });

  it("returns a provider error unchanged when the agent rejects after the run time limit", async () => {
    // Only AbortError is renamed: any other error is left for toAppError.
    const controller = new AbortController();
    controller.abort(timeoutReason());
    const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
    const agent = {
      invoke: () => Promise.reject(rateLimit),
    } as unknown as SupportAgent;
    const error = await askSupportAgent(
      {
        agent,
        spec: "openai:m",
        versions: VERSIONS,
        usage: recorder(),
        callbacks: [],
        logger: quietLogger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Cześć",
      opts(controller.signal),
    ).catch((e: unknown) => e);
    expect(error).toBe(rateLimit);
  });

  it("gives null usage and cost and zero model calls when the run makes no model call", async () => {
    const agent = {
      invoke: () => Promise.resolve({ messages: [new HumanMessage("Cześć")] }),
    } as unknown as SupportAgent;
    const result = await askSupportAgent(
      {
        agent,
        spec: "openai:m",
        versions: VERSIONS,
        usage: recorder(),
        callbacks: [],
        logger: quietLogger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Cześć",
      opts(),
    );
    expect([result.costUsd, result.usage, result.modelCalls]).toEqual([null, null, 0]);
  });

  it("keeps a provider error thrown before the run time limit", async () => {
    const controller = new AbortController();
    const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
    // modelRetryMiddleware gives the model 3 attempts, so all 3 fail.
    const model = fakeModel().respond(rateLimit).respond(rateLimit).respond(rateLimit);
    const { deps } = setup(model);
    const error = await askSupportAgent(deps, "Cześć", opts(controller.signal)).catch(
      (e: unknown) => e,
    );
    expect(error).toBe(rateLimit);
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("ends as RUN_TIMEOUT when the run time limit passes as the provider fails", async () => {
    // LangGraph aborts the run with the signal's reason (TimeoutError) once the signal fires,
    // so a provider error thrown at that moment does not reach the caller.
    const controller = new AbortController();
    const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
    const model = fakeModel().respond(() => {
      controller.abort(timeoutReason());
      return rateLimit;
    });
    const { deps } = setup(model);
    const error = await askSupportAgent(deps, "Cześć", opts(controller.signal)).catch(
      (e: unknown) => e,
    );
    expect(toAppError(error).code).toBe("RUN_TIMEOUT");
  });

  it("keeps an abort by the caller as RUN_ABORTED", async () => {
    const controller = new AbortController();
    const model = fakeModel().respond(() => {
      controller.abort();
      return abortError();
    });
    const { deps } = setup(model);
    const error = await askSupportAgent(deps, "Cześć", opts(controller.signal)).catch(
      (e: unknown) => e,
    );
    expect(toAppError(error).code).toBe("RUN_ABORTED");
  });

  describe("with a run that throws", () => {
    const logged = (lines: Array<Record<string, unknown>>, msg: string) =>
      lines.filter((line) => line.msg === msg);

    it("logs cost of the calls made before RUN_LIMIT_EXCEEDED", async () => {
      const model = fakeModel();
      for (let i = 0; i < 10; i++) model.respond(askTicket(`loop${i}`, { input: 100, output: 10 }));
      const { logger, lines } = memoryLogger();
      const { deps } = setup(model, recorder(), logger);
      const error = await askSupportAgent(deps, "pętla", { ...opts(), recursionLimit: 20 }).catch(
        (e: unknown) => e,
      );
      expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
      const calls = model.callCount;
      expect(calls).toBeGreaterThan(0);
      const failed = logged(lines, "chat run failed");
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        level: 40,
        requestId: TEST_REQUEST_ID,
        model: "openai:m",
        code: "RUN_LIMIT_EXCEEDED",
        usage: { inputTokens: 100 * calls, outputTokens: 10 * calls, cacheReadTokens: 0 },
        modelCalls: calls,
      });
      expect(failed[0]?.costUsd).toBeCloseTo(calls * cost(100, 10), 12);
    });

    it("logs cost of the calls made before RUN_TIMEOUT", async () => {
      const controller = new AbortController();
      const model = new ScriptedModel([
        async () => askTicket("c1", { input: 1_000, output: 100 }),
        // A slow call that stops when the run's signal aborts.
        (signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(abortError()), { once: true });
            controller.abort(timeoutReason());
          }),
      ]);
      const { logger, lines } = memoryLogger();
      const { deps } = setup(model, recorder(), logger);
      const error = await askSupportAgent(deps, "Status T-1001?", opts(controller.signal)).catch(
        (e: unknown) => e,
      );
      expect(toAppError(error).code).toBe("RUN_TIMEOUT");
      expect(model.callCount).toBe(2);
      const failed = logged(lines, "chat run failed");
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        level: 40,
        requestId: TEST_REQUEST_ID,
        model: "openai:m",
        code: "RUN_TIMEOUT",
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
      });
      // Whether handleLLMError of the aborted call lands before the run rejects depends on
      // LangGraph's ordering. If it does, the call counts as failed; its error carries no usage,
      // so the cost of the first call stays known either way.
      const modelCalls = failed[0]?.modelCalls;
      expect([1, 2]).toContain(modelCalls);
      expect(failed[0]?.failedModelCalls).toBe(Number(modelCalls) - 1);
      expect(failed[0]?.costUsd).toBeCloseTo(cost(1_000, 100), 12);
    });

    it("logs late model usage when a model call ends after the run timed out", async () => {
      const controller = new AbortController();
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const model = new ScriptedModel([
        async () => askTicket("c1", { input: 1_000, output: 100 }),
        // A call that ignores the signal and ends only when the test releases it.
        async () => {
          controller.abort(timeoutReason());
          await released;
          return finalAnswer("Hej", { input: 2_000, output: 300 });
        },
      ]);
      const { logger, lines } = memoryLogger();
      const { deps } = setup(model, recorder(), logger);
      const error = await askSupportAgent(deps, "Status T-1001?", opts(controller.signal)).catch(
        (e: unknown) => e,
      );
      expect(toAppError(error).code).toBe("RUN_TIMEOUT");
      const failed = logged(lines, "chat run failed");
      expect(failed[0]).toMatchObject({
        code: "RUN_TIMEOUT",
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
        modelCalls: 1,
      });
      expect(failed[0]?.costUsd).toBeCloseTo(cost(1_000, 100), 12);
      expect(logged(lines, "late model usage")).toEqual([]);

      release();
      await vi.waitFor(() => expect(logged(lines, "late model usage")).toHaveLength(1));
      const late = logged(lines, "late model usage")[0];
      expect(late).toMatchObject({
        level: 40,
        requestId: TEST_REQUEST_ID,
        model: "openai:m",
        usage: { inputTokens: 2_000, outputTokens: 300, cacheReadTokens: 0 },
      });
      expect(late?.costUsd).toBeCloseTo(cost(2_000, 300), 12);
    });

    it("rejects with the run error when the logger throws", async () => {
      const model = fakeModel();
      for (let i = 0; i < 10; i++) model.respond(askTicket(`loop${i}`));
      const logger = createLogger({ LOG_LEVEL: "fatal" });
      logger.warn = () => {
        throw new Error("log stream closed");
      };
      const { deps } = setup(model, recorder(), logger);
      const error = await askSupportAgent(deps, "pętla", { ...opts(), recursionLimit: 20 }).catch(
        (e: unknown) => e,
      );
      expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
    });

    it("counts failed model attempts without hiding the cost of the answered call", async () => {
      const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
      const model = fakeModel()
        .respond(askTicket("c1", { input: 1_000, output: 100 }))
        // modelRetryMiddleware gives the model 3 attempts, so all 3 fail.
        .respond(rateLimit)
        .respond(rateLimit)
        .respond(rateLimit);
      const { logger, lines } = memoryLogger();
      const { deps } = setup(model, recorder(), logger);
      const error = await askSupportAgent(deps, "Status T-1001?", opts()).catch((e: unknown) => e);
      expect(error).toBe(rateLimit);
      expect(logged(lines, "chat run failed")[0]).toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
        costUsd: expect.closeTo(cost(1_000, 100), 12),
        // One answered call and 3 failed attempts: every attempt counts.
        modelCalls: 4,
        failedModelCalls: 3,
      });
    });
  });
  describe("with the core's tool error hook", () => {
    it("logs tool error with a redacted message and without the stack at warn", async () => {
      const key = `sk-${"Ab3".repeat(12)}`;
      const tickets = {
        findById: async () => {
          throw new Error(`db password=${key} at /srv/app`);
        },
        recordRefund: async (): Promise<never> => {
          throw new Error("not used");
        },
      };
      const model = fakeModel().respond(askTicket("c1")).respond(finalAnswer("Nie mogę sprawdzić"));
      const { logger, lines } = memoryLogger("debug");
      const core = await createCore(testEnv({ LANGSMITH_TRACING: false }), {
        logger,
        tickets,
        models: { agent: model, utility: model, summary: model, fallback: null },
      });
      try {
        const turn = await askSupportAgent(
          {
            agent: core.supportAgent,
            spec: "openai:m",
            versions: supportRunVersions(core.env),
            usage: recorder(),
            callbacks: [],
            logger,
            metrics: new RecordingMetrics(),
            usageLedger: core.ports.usageLedger,
            clock: core.ports.clock,
            canary: core.promptCanary,
          },
          "Status T-1001?",
          opts(),
        );
        expect(turn.answer.answer).toBe("Nie mogę sprawdzić");
      } finally {
        await core.close();
      }

      const toolMessage = model.calls[1]?.messages.find((m) => ToolMessage.isInstance(m));
      expect(toolMessage?.text).toBe("TOOL_ERROR: get_ticket failed.");

      expect(JSON.stringify(lines)).not.toContain(key);
      const warned = lines.filter((line) => line.msg === "tool error");
      expect(warned).toHaveLength(1);
      expect(warned[0]).toMatchObject({
        level: 40,
        requestId: TEST_REQUEST_ID,
        toolName: TOOL_NAMES.getTicket,
        invalidArguments: false,
        name: "Error",
      });
      expect(warned[0]?.message).toContain("[SECRET_DETECTED]");
      expect(warned[0]).not.toHaveProperty("stack");
      const stacks = lines.filter((line) => line.msg === "tool error stack");
      expect(stacks).toHaveLength(1);
      expect(stacks[0]).toMatchObject({ level: 20, requestId: TEST_REQUEST_ID });
      expect(stacks[0]?.stack).toContain("[SECRET_DETECTED]");
    });

    it("logs invalid arguments without the message and without the argument values", async () => {
      const value = "Jan Kowalski, Długa 5";
      const model = fakeModel()
        .respond(toolCall(TOOL_NAMES.getTicket, { ticketId: value }, "c1"))
        .respond(finalAnswer("Podaj numer zgłoszenia"));
      const { logger, lines } = memoryLogger("debug");
      const core = await createCore(testEnv({ LANGSMITH_TRACING: false }), {
        logger,
        models: { agent: model, utility: model, summary: model, fallback: null },
      });
      try {
        await askSupportAgent(
          {
            agent: core.supportAgent,
            spec: "openai:m",
            versions: supportRunVersions(core.env),
            usage: recorder(),
            callbacks: [],
            logger,
            metrics: new RecordingMetrics(),
            usageLedger: core.ports.usageLedger,
            clock: core.ports.clock,
            canary: core.promptCanary,
          },
          "Status zgłoszenia?",
          opts(),
        );
      } finally {
        await core.close();
      }

      const warned = lines.filter((line) => line.msg === "tool error");
      expect(warned).toHaveLength(1);
      expect(warned[0]).toMatchObject({
        level: 40,
        requestId: TEST_REQUEST_ID,
        toolName: TOOL_NAMES.getTicket,
        invalidArguments: true,
      });
      expect(typeof warned[0]?.name).toBe("string");
      expect(warned[0]).not.toHaveProperty("message");
      expect(lines.filter((line) => line.msg === "tool error stack")).toEqual([]);
      expect(JSON.stringify(lines)).not.toContain("Kowalski");
    });
  });
});
