import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type StandardMessageStructure,
} from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { fakeModel } from "@langchain/core/testing";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { type SupportStreamChunk, streamSupportAgent } from "../../../src/agents/support/stream.js";
import {
  createSupportAgent,
  type SupportAgentDeps,
} from "../../../src/agents/support/support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { toAppError } from "../../../src/errors/app-error.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { systemClock } from "../../../src/ports/clock.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { staticRetriever } from "../../support/kb-retriever.js";
import { TEST_CANARY } from "../../support/test-canary.js";
import { testEnv } from "../../support/test-env.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../../support/test-identity.js";

const prices: ModelPriceTable = {
  asOf: "2026-12-05",
  source: "test",
  models: {
    "openai:m": { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 },
  },
};

const quietLogger = createLogger({ LOG_LEVEL: "fatal" });

const VERSIONS = { model: "openai:gpt-4.1-mini", prompt: "support@1,multi_query@1", index: "v1" };

/** pino logger writing JSON lines to memory. */
function memoryLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger(
    { LOG_LEVEL: "info" },
    { write: (line: string) => void lines.push(JSON.parse(line)) },
  );
  return { logger, lines };
}

/** Chat model whose second call waits until the run's signal aborts, then rejects. */
class WaitingModel extends BaseChatModel {
  readonly #first: BaseMessage;
  callCount = 0;

  constructor(first: BaseMessage) {
    super({});
    this.#first = first;
  }

  _llmType(): string {
    return "waiting";
  }

  override bindTools(): this {
    return this;
  }

  async _generate(
    _messages: BaseMessage[],
    options: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    this.callCount += 1;
    if (this.callCount === 1) return { generations: [{ text: "", message: this.#first }] };
    return new Promise((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new Error("Abort")), { once: true });
    });
  }
}

const toolCall = (name: string, args: Record<string, unknown>, id: string) =>
  new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [{ name, args, id, type: "tool_call" }],
  });

const finalAnswer = (answer: string) =>
  toolCall(SUPPORT_ANSWER_TOOL, { answer, citations: [], needsHuman: false }, "final");

const askTicket = (id: string) => toolCall(TOOL_NAMES.getTicket, { ticketId: "T-1001" }, id);

function setup(
  model: BaseChatModel,
  logger = quietLogger,
  agentOptions: Pick<SupportAgentDeps, "checkpointer" | "limits"> = {},
) {
  const agent = createSupportAgent({
    canary: TEST_CANARY,
    model,
    tickets: new InMemoryTicketRepository(seedTickets("t1")),
    retriever: staticRetriever(),
    retryDelays: { initialDelayMs: 1, maxDelayMs: 2 },
    ...agentOptions,
  });
  const usage = createUsageRecorder({ logger: quietLogger, prices });
  return {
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
  };
}

function opts(signal: AbortSignal = new AbortController().signal, threadId = "thread-1") {
  const chunks: SupportStreamChunk[] = [];
  return {
    chunks,
    options: {
      signal,
      recursionLimit: testEnv().RECURSION_LIMIT,
      context: TEST_CONTEXT,
      threadId,
      onChunk: (chunk: SupportStreamChunk) => void chunks.push(chunk),
    },
  };
}

describe("streamSupportAgent", () => {
  it("passes updates and messages to onChunk and returns the answer from the stream", async () => {
    const model = fakeModel().respond(askTicket("c1")).respond(finalAnswer("T-1001 jest otwarty"));
    const { chunks, options } = opts();
    const turn = await streamSupportAgent(setup(model), "Status T-1001?", options);

    const updateKeys = chunks
      .filter(([mode]) => mode === "updates")
      .flatMap(([, data]) => Object.keys(data as object));
    expect(updateKeys).toContain("model_request");
    expect(updateKeys).toContain("tools");
    expect(chunks.some(([mode]) => mode === "messages")).toBe(true);
    // structuredResponse never reaches a checkpoint: the answer must come from the stream.
    expect(turn.answer).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    expect(turn.modelCalls).toBe(2);
  });

  it("finalizes with the sources of search results from the tools updates", async () => {
    const model = fakeModel()
      .respond(toolCall(TOOL_NAMES.searchKnowledgeBase, { query: "zwrot towaru" }, "s1"))
      .respond(
        toolCall(
          SUPPORT_ANSWER_TOOL,
          { answer: "Masz 14 dni [S1].", citations: ["S1"], needsHuman: false },
          "final",
        ),
      );
    const { chunks, options } = opts();
    const turn = await streamSupportAgent(setup(model), "Ile mam dni na zwrot?", options);

    expect(turn.answer).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [
        { id: "S1", sourceId: "zwroty.md", chunkId: "zwroty.md#a1b2c3d4e5f6", title: "Zwroty" },
      ],
      needsHuman: false,
      warnings: [],
    });
    expect(chunks).toContainEqual(["custom", { type: "progress", stage: "retrieval" }]);
  });

  it("gives RUN_ABORTED when the signal aborts with an AbortError", async () => {
    const controller = new AbortController();
    const model = fakeModel().respond(() => {
      controller.abort(new DOMException("x", "AbortError"));
      return askTicket("c1");
    });
    const { options } = opts(controller.signal);
    const error = await streamSupportAgent(setup(model), "Cześć", options).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_ABORTED");
  });

  it("gives RUN_ABORTED when the signal aborts with a string reason", async () => {
    const controller = new AbortController();
    const model = fakeModel().respond(() => {
      controller.abort("x");
      return askTicket("c1");
    });
    const { options } = opts(controller.signal);
    const error = await streamSupportAgent(setup(model), "Cześć", options).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_ABORTED");
  });

  it("gives RUN_TIMEOUT when the time limit of a combined signal fires first", async () => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(50)]);
    const model = new WaitingModel(askTicket("c1"));
    const { options } = opts(signal);
    const error = await streamSupportAgent(setup(model), "Status T-1001?", options).catch(
      (e: unknown) => e,
    );
    expect(controller.signal.aborted).toBe(false);
    expect(toAppError(error).code).toBe("RUN_TIMEOUT");
  });

  it("gives RUN_TIMEOUT when the stream throws a plain error after the time limit", async () => {
    // Like the pregel runner: after the signal fires it throws `new Error("Abort")`, not the reason.
    const agent = {
      stream(_input: unknown, config: { signal: AbortSignal }) {
        return new Promise((_resolve, reject) => {
          config.signal.addEventListener("abort", () => reject(new Error("Abort")), { once: true });
        });
      },
    };
    const deps = {
      ...setup(fakeModel()),
      agent: agent as unknown as ReturnType<typeof setup>["agent"],
    };
    const { options } = opts(AbortSignal.timeout(20));
    const error = await streamSupportAgent(deps, "Cześć", options).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_TIMEOUT");
  });

  it("passes a model error through and logs chat run failed with its code", async () => {
    const rateLimit = Object.assign(new Error("Too many requests"), { status: 429 });
    // modelRetryMiddleware gives the model 3 attempts, so all 3 fail.
    const model = fakeModel().respond(rateLimit).respond(rateLimit).respond(rateLimit);
    const { logger, lines } = memoryLogger();
    const { options } = opts();
    const error = await streamSupportAgent(setup(model, logger), "Cześć", options).catch(
      (e: unknown) => e,
    );
    expect(error).toBe(rateLimit);
    const failed = lines.filter((line) => line.msg === "chat run failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      level: 40,
      requestId: TEST_REQUEST_ID,
      model: "openai:m",
      code: "UPSTREAM_UNAVAILABLE",
      // Every one of the 3 failed attempts counts.
      modelCalls: 3,
    });
  });

  it("stops the run when onChunk throws", async () => {
    const model = fakeModel().respond(askTicket("c1")).respond(finalAnswer("Hej"));
    const broken = new Error("client gone");
    const { options } = opts();
    const error = await streamSupportAgent(setup(model), "Status T-1001?", {
      ...options,
      onChunk: ([mode]) => {
        if (mode === "messages") throw broken;
      },
    }).catch((e: unknown) => e);
    expect(error).toBe(broken);
    // The first model reply is the first `messages` element: no second model call follows.
    expect(model.callCount).toBe(1);
  });

  it("remembers the first turn of a thread in the second turn", async () => {
    const model = fakeModel().respond(finalAnswer("Cześć Ola")).respond(finalAnswer("Ola"));
    const deps = setup(model, quietLogger, { checkpointer: new MemorySaver() });

    await streamSupportAgent(deps, "Mam na imię Ola", opts(undefined, "mem-1").options);
    const second = await streamSupportAgent(
      deps,
      "Jak mam na imię?",
      opts(undefined, "mem-1").options,
    );

    expect(second.answer.answer).toBe("Ola");
    const humanTexts = (model.calls[1]?.messages ?? [])
      .filter((m) => HumanMessage.isInstance(m))
      .map((m) => m.text);
    expect(humanTexts).toEqual(["Mam na imię Ola", "Jak mam na imię?"]);
    const state = await deps.agent.graph.getState({ configurable: { thread_id: "mem-1" } });
    const stored = (state.values as { messages: BaseMessage[] }).messages;
    expect(stored.filter((m) => HumanMessage.isInstance(m)).map((m) => m.text)).toEqual([
      "Mam na imię Ola",
      "Jak mam na imię?",
    ]);
  });

  it("keeps threads apart: another threadId starts with an empty history", async () => {
    const model = fakeModel().respond(finalAnswer("a")).respond(finalAnswer("b"));
    const deps = setup(model, quietLogger, { checkpointer: new MemorySaver() });

    await streamSupportAgent(deps, "Pierwszy wątek", opts(undefined, "mem-a").options);
    await streamSupportAgent(deps, "Drugi wątek", opts(undefined, "mem-b").options);

    const humanTexts = (model.calls[1]?.messages ?? [])
      .filter((m) => HumanMessage.isInstance(m))
      .map((m) => m.text);
    expect(humanTexts).toEqual(["Drugi wątek"]);
  });

  it("does not end the next turn of a thread at once after a turn hit the model call limit", async () => {
    const model = fakeModel()
      .respond(askTicket("p1"))
      .respond(askTicket("p2"))
      .respond(finalAnswer("druga tura"));
    const deps = setup(model, quietLogger, {
      checkpointer: new MemorySaver(),
      limits: { modelRunLimit: 2 },
    });

    const error = await streamSupportAgent(deps, "a", opts(undefined, "mem-limit").options).catch(
      (e: unknown) => e,
    );
    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");

    const second = await streamSupportAgent(deps, "b", opts(undefined, "mem-limit").options);
    expect([second.answer.answer, model.callCount]).toEqual(["druga tura", 3]);
  });
});
