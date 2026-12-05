import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  type BaseMessage,
  type StandardMessageStructure,
} from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { type SupportStreamChunk, streamSupportAgent } from "../../../src/agents/support/stream.js";
import { createSupportAgent } from "../../../src/agents/support/support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { toAppError } from "../../../src/errors/app-error.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../../support/test-identity.js";

const prices: ModelPriceTable = {
  asOf: "2026-12-05",
  source: "test",
  models: {
    "openai:m": { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 },
  },
};

const quietLogger = createLogger({ LOG_LEVEL: "fatal" });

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

function setup(model: BaseChatModel, logger = quietLogger) {
  const agent = createSupportAgent({
    model,
    tickets: new InMemoryTicketRepository(seedTickets("t1")),
  });
  const usage = createUsageRecorder({ logger: quietLogger, prices });
  return { agent, spec: "openai:m", usage, callbacks: [], logger };
}

function opts(signal: AbortSignal = new AbortController().signal) {
  const chunks: SupportStreamChunk[] = [];
  return {
    chunks,
    options: {
      signal,
      recursionLimit: 25,
      context: TEST_CONTEXT,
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
    expect(turn.answer).toEqual({ answer: "T-1001 jest otwarty", needsHuman: false, warnings: [] });
    expect(turn.modelCalls).toBe(2);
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
    const model = fakeModel().respond(rateLimit);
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
      modelCalls: 1,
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
});
