import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type StandardMessageStructure,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import { describe, expect, it } from "vitest";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { createLogger } from "../../../src/observability/logger.js";
import type { ModelPriceTable } from "../../../src/observability/model-prices.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { RunUsageCollector } from "../../../src/observability/run-usage.js";
import type { Metrics } from "../../../src/ports/metrics.js";
import type { UsageLedger } from "../../../src/ports/usage-ledger.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";

const prices: ModelPriceTable = {
  asOf: "2026-12-05",
  source: "test",
  models: {
    "openai:m": { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 },
    "anthropic:f": { inputUsdPerMTok: 3, cachedInputUsdPerMTok: 0.3, outputUsdPerMTok: 15 },
  },
};

/** pino logger writing JSON lines to memory. */
function memoryLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger(
    { LOG_LEVEL: "info" },
    { write: (line: string) => void lines.push(JSON.parse(line)) },
  );
  return { logger, lines };
}

/** Test clock: `advance(ms)` moves the time `nowMs` returns. */
function testClock() {
  let now = 1_000;
  return {
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

/** Day of `NOON`: the ledger key of the calls in these tests. */
const DAY = "2026-01-01";
const NOON = new Date("2026-01-01T12:00:00Z");

function setup(
  spec = "openai:m",
  fallbackSpec: string | null = null,
  metrics: Metrics = new RecordingMetrics(),
  ledger: UsageLedger = new InMemoryUsageLedger(),
) {
  const { logger, lines } = memoryLogger();
  const usage = createUsageRecorder({ logger, prices });
  const clock = testClock();
  const wallClock = new FixedClock(NOON);
  const collector = new RunUsageCollector({
    usage,
    spec,
    fallbackSpec,
    requestId: "req-1",
    logger,
    metrics,
    ledger,
    tenantId: "t1",
    clock: wallClock,
    nowMs: clock.nowMs,
  });
  return { collector, usage, lines, metrics, clock, ledger, wallClock };
}

/** Ledger that records every `add` and answers it with `result()`. */
function recordingLedger(result: () => Promise<void> = async () => {}) {
  const adds: Array<{ tenantId: string; day: string; tokens: number }> = [];
  const ledger: UsageLedger = {
    add(tenantId, day, tokens) {
      adds.push({ tenantId, day, tokens });
      return result();
    },
    get: async () => 0,
  };
  return { ledger, adds };
}

/** `handleChatModelStart` of a run whose model reports `ls_model_name`. */
const startRun = (collector: RunUsageCollector, runId: string, modelName: string) =>
  collector.handleChatModelStart(
    { lc: 1, type: "not_implemented", id: ["test"] },
    [],
    runId,
    undefined,
    undefined,
    undefined,
    { ls_model_name: modelName },
  );

/** What `handleLLMEnd` gets from one chat model call. */
const llmResult = (usage?: { input: number; output: number; cacheRead?: number }): LLMResult => ({
  generations: [
    [
      {
        text: "",
        message: new AIMessage<StandardMessageStructure>({
          content: "x",
          ...(usage
            ? {
                usage_metadata: {
                  input_tokens: usage.input,
                  output_tokens: usage.output,
                  total_tokens: usage.input + usage.output,
                  ...(usage.cacheRead !== undefined
                    ? { input_token_details: { cache_read: usage.cacheRead } }
                    : {}),
                },
              }
            : {}),
        }),
      } as LLMResult["generations"][number][number],
    ],
  ],
});

const cost = (input: number, output: number) => (input * 0.4 + output * 1.6) / 1_000_000;
const fallbackCost = (input: number, output: number) => (input * 3 + output * 15) / 1_000_000;

describe("RunUsageCollector", () => {
  it("is named run_usage_collector and awaited by the callback manager", () => {
    const { collector } = setup();
    expect(collector.name).toBe("run_usage_collector");
    expect(collector.awaitHandlers).toBe(true);
  });

  it("gives null usage and cost and zero calls when no model call ended", () => {
    const { collector } = setup();
    expect(collector.close()).toEqual({
      usage: null,
      costUsd: null,
      modelCalls: 0,
      failedModelCalls: 0,
      lastInputTokens: 0,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 0 },
    });
  });

  it("sums usage and cost over the model calls", () => {
    const { collector } = setup();
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    collector.handleLLMEnd(llmResult({ input: 2_000, output: 300 }), "run-2");
    const totals = collector.close();
    expect(totals.usage).toEqual({ inputTokens: 3_000, outputTokens: 400, cacheReadTokens: 0 });
    expect(totals.costUsd).toBeCloseTo(cost(1_000, 100) + cost(2_000, 300), 12);
    expect(totals.modelCalls).toBe(2);
  });

  it("keeps the known usage but gives a null cost when one call has no usage", () => {
    const { collector, usage } = setup();
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    collector.handleLLMEnd(llmResult(), "run-2");
    expect(collector.close()).toEqual({
      usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
      costUsd: null,
      modelCalls: 2,
      failedModelCalls: 0,
      lastInputTokens: 1_000,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 1_000 },
    });
    expect(usage.missingUsageTotal).toBe(1);
  });

  it("gives usage without cost for a spec without a price", () => {
    const { collector } = setup("openai:unknown");
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    expect(collector.close()).toEqual({
      usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
      costUsd: null,
      modelCalls: 1,
      failedModelCalls: 0,
      lastInputTokens: 1_000,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 1_000 },
    });
  });

  // Decision 5a changed in the agent-guardrails review (F5): a failed call without usage is
  // counted, but does not hide the cost of the calls that ended.
  it("counts a model error as a failed call and keeps the cost of the calls that ended", () => {
    const { collector } = setup();
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    collector.handleLLMError(new Error("provider failed"), "run-2");
    const totals = collector.close();
    expect(totals).toEqual({
      usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
      costUsd: expect.any(Number),
      modelCalls: 2,
      failedModelCalls: 1,
      lastInputTokens: 1_000,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 1_000 },
    });
    expect(totals.costUsd).toBeCloseTo(cost(1_000, 100), 12);
  });

  it("gives a null cost after a model error that carries usage (the call may be billed)", () => {
    const { collector } = setup();
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    const billed = Object.assign(new Error("stream cut"), {
      usage: { input_tokens: 500, output_tokens: 20 },
    });
    collector.handleLLMError(billed, "run-2");
    expect(collector.close()).toMatchObject({ costUsd: null, modelCalls: 2, failedModelCalls: 1 });
  });

  describe("with a fallback model", () => {
    it("prices a call of the fallback model with the fallback spec", () => {
      const { collector } = setup("openai:m", "anthropic:f");
      startRun(collector, "run-1", "f");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      const totals = collector.close();
      expect(totals.costUsd).toBeCloseTo(fallbackCost(1_000, 100), 12);
      expect(totals.modelCalls).toBe(1);
    });

    it("prices a call of the main model with spec", () => {
      const { collector } = setup("openai:m", "anthropic:f");
      startRun(collector, "run-1", "m");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      expect(collector.close().costUsd).toBeCloseTo(cost(1_000, 100), 12);
    });

    it("prices with spec when the main and the fallback model have the same name", () => {
      const { collector } = setup("openai:m", "anthropic:m");
      startRun(collector, "run-1", "m");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      expect(collector.close().costUsd).toBeCloseTo(cost(1_000, 100), 12);
    });

    it("keeps the model part after the first colon of the fallback spec", () => {
      const { collector } = setup("openai:m", "anthropic:f");
      startRun(collector, "run-1", "anthropic:f");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      expect(collector.close().costUsd).toBeCloseTo(cost(1_000, 100), 12);
    });

    it("gives the cost of the successful call and counts both calls after a failed attempt and a success", () => {
      const { collector } = setup("openai:m", "anthropic:f");
      startRun(collector, "run-1", "m");
      collector.handleLLMError(new Error("503"), "run-1");
      startRun(collector, "run-2", "f");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-2");
      const totals = collector.close();
      expect(totals).toEqual({
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
        costUsd: expect.any(Number),
        modelCalls: 2,
        failedModelCalls: 1,
        lastInputTokens: 1_000,
        estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 1_000 },
      });
      expect(totals.costUsd).toBeCloseTo(fallbackCost(1_000, 100), 12);
    });

    it("gives a null cost when every call failed", () => {
      const { collector } = setup("openai:m", "anthropic:f");
      collector.handleLLMError(new Error("503"), "run-1");
      expect(collector.close()).toEqual({
        usage: null,
        costUsd: null,
        modelCalls: 1,
        failedModelCalls: 1,
        lastInputTokens: 0,
        estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 0 },
      });
    });

    it("logs a late error of the fallback model with the fallback spec", () => {
      const { collector, lines } = setup("openai:m", "anthropic:f");
      collector.close();
      startRun(collector, "run-1", "f");
      collector.handleLLMError(new Error("late"), "run-1");
      expect(lines.find((line) => line.msg === "late model error")).toMatchObject({
        model: "anthropic:f",
      });
    });
  });

  it("logs late model usage after close and keeps the closed totals", () => {
    const { collector, lines } = setup();
    collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
    const totals = collector.close();
    collector.handleLLMEnd(llmResult({ input: 2_000, output: 300 }), "run-2");
    collector.handleLLMError(new Error("late failure"), "run-3");
    expect(collector.close()).toEqual(totals);
    expect(totals.modelCalls).toBe(1);
    const late = lines.filter((line) => line.msg === "late model usage");
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      level: 40,
      requestId: "req-1",
      model: "openai:m",
      usage: { inputTokens: 2_000, outputTokens: 300, cacheReadTokens: 0 },
    });
    expect(late[0]?.costUsd).toBeCloseTo(cost(2_000, 300), 12);
  });

  it("logs a late model error after close with a redacted message", () => {
    const { collector, lines } = setup();
    const totals = collector.close();
    collector.handleLLMError(new Error("provider failed for jan@example.com"), "run-1");
    expect(collector.close()).toEqual(totals);
    const late = lines.filter((line) => line.msg === "late model error");
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      level: 40,
      requestId: "req-1",
      model: "openai:m",
      name: "Error",
      message: "provider failed for [EMAIL]",
    });
    expect(late[0]).not.toHaveProperty("stack");
  });

  describe("estimated input of the last call", () => {
    /** `handleChatModelStart` with the input messages of one call. */
    const startWith = (collector: RunUsageCollector, runId: string, messages: BaseMessage[]) =>
      collector.handleChatModelStart(
        { lc: 1, type: "not_implemented", id: ["test"] },
        [messages],
        runId,
      );

    const input = (): BaseMessage[] => [
      new SystemMessage("s".repeat(800)),
      new HumanMessage("h".repeat(400)),
      new AIMessage<StandardMessageStructure>({
        content: "",
        tool_calls: [
          { name: "get_ticket", args: { ticketId: "T-1" }, id: "c1", type: "tool_call" },
        ],
      }),
      new ToolMessage({ content: "t".repeat(4000), tool_call_id: "c1", name: "get_ticket" }),
    ];

    it("splits the input tokens of the last call into history, tool results and the rest", () => {
      const { collector } = setup();
      startWith(collector, "run-1", [new HumanMessage("h".repeat(40))]);
      collector.handleLLMEnd(llmResult({ input: 300, output: 20 }), "run-1");
      startWith(collector, "run-2", input());
      collector.handleLLMEnd(llmResult({ input: 1_500, output: 20 }), "run-2");
      expect(collector.close()).toMatchObject({
        lastInputTokens: 1_500,
        estimatedInput: { historyTokens: 100, toolResultTokens: 1_000, otherTokens: 400 },
      });
    });

    it("keeps the last call with usage when a later call fails or reports none", () => {
      const { collector } = setup();
      startWith(collector, "run-1", input());
      collector.handleLLMEnd(llmResult({ input: 1_500, output: 20 }), "run-1");
      startWith(collector, "run-2", [new HumanMessage("h".repeat(4000))]);
      collector.handleLLMError(new Error("503"), "run-2");
      startWith(collector, "run-3", [new HumanMessage("h".repeat(4000))]);
      collector.handleLLMEnd(llmResult(), "run-3");
      expect(collector.close()).toMatchObject({
        lastInputTokens: 1_500,
        estimatedInput: { historyTokens: 100, toolResultTokens: 1_000, otherTokens: 400 },
      });
    });

    it("gives no negative rest when the estimate is above the reported input", () => {
      const { collector } = setup();
      startWith(collector, "run-1", input());
      collector.handleLLMEnd(llmResult({ input: 500, output: 20 }), "run-1");
      expect(collector.close()).toMatchObject({
        lastInputTokens: 500,
        estimatedInput: { historyTokens: 100, toolResultTokens: 1_000, otherTokens: 0 },
      });
    });
  });

  describe("model_call metrics", () => {
    const modelCalls = (metrics: Metrics) =>
      (metrics as RecordingMetrics).events.filter((event) => event.type === "model_call");

    it("records a model_call with the spec labels, the duration, the usage and the cost", () => {
      const { collector, metrics, clock } = setup();
      startRun(collector, "run-1", "m");
      clock.advance(250);
      collector.handleLLMEnd(llmResult({ input: 100, output: 20, cacheRead: 50 }), "run-1");
      expect(modelCalls(metrics)).toEqual([
        {
          type: "model_call",
          provider: "openai",
          model: "m",
          outcome: "ok",
          durationMs: 250,
          usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 50 },
          costUsd: expect.any(Number),
        },
      ]);
      expect(modelCalls(metrics)[0]?.costUsd).toBeCloseTo(
        (50 * 0.4 + 50 * 0.1 + 20 * 1.6) / 1_000_000,
        12,
      );
    });

    it("gives a duration of 0 when the start of the run is unknown", () => {
      const { collector, metrics, clock } = setup();
      clock.advance(250);
      collector.handleLLMEnd(llmResult({ input: 100, output: 20 }), "run-1");
      expect(modelCalls(metrics)[0]).toMatchObject({ durationMs: 0 });
    });

    it("labels a call of the fallback model with the fallback spec", () => {
      const { collector, metrics } = setup("openai:m", "anthropic:f");
      startRun(collector, "run-1", "f");
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      expect(modelCalls(metrics)[0]).toMatchObject({ provider: "anthropic", model: "f" });
    });

    it("records a failed call with outcome error and no usage or cost", () => {
      const { collector, metrics, clock } = setup();
      startRun(collector, "run-1", "m");
      clock.advance(40);
      collector.handleLLMError(new Error("503"), "run-1");
      expect(modelCalls(metrics)).toEqual([
        {
          type: "model_call",
          provider: "openai",
          model: "m",
          outcome: "error",
          durationMs: 40,
          usage: null,
          costUsd: null,
        },
      ]);
    });

    it("records a call that ends after close and keeps the turn totals", () => {
      const { collector, metrics } = setup();
      collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      const totals = collector.close();
      collector.handleLLMEnd(llmResult({ input: 2_000, output: 300 }), "run-2");
      collector.handleLLMError(new Error("late failure"), "run-3");
      expect(collector.close()).toEqual(totals);
      expect(modelCalls(metrics).map((event) => event.outcome)).toEqual(["ok", "ok", "error"]);
      expect(modelCalls(metrics)[1]).toMatchObject({
        usage: { inputTokens: 2_000, outputTokens: 300, cacheReadTokens: 0 },
      });
    });

    it("does not throw from the model call when the metrics sink throws, and logs a warning", () => {
      const failing: Metrics = {
        record() {
          throw new Error("sink down");
        },
      };
      const { collector, lines } = setup("openai:m", null, failing);
      expect(() =>
        collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1"),
      ).not.toThrow();
      expect(() => collector.handleLLMError(new Error("503"), "run-2")).not.toThrow();
      expect(collector.close()).toMatchObject({ modelCalls: 2, failedModelCalls: 1 });
      const warnings = lines.filter((line) => line.msg === "model call metric failed");
      expect(warnings).toHaveLength(2);
      expect(warnings[0]).toMatchObject({ level: 40, requestId: "req-1", message: "sink down" });
    });
  });

  describe("usage ledger", () => {
    it("adds the input and output tokens of a call to the tenant's UTC day", async () => {
      const { collector, ledger } = setup();

      await collector.handleLLMEnd(llmResult({ input: 100, output: 20 }), "run-1");

      expect(await ledger.get("t1", DAY)).toBe(120);
    });

    it("leaves cache read tokens out: they are part of the input tokens", async () => {
      const { collector, ledger } = setup();

      await collector.handleLLMEnd(llmResult({ input: 100, output: 20, cacheRead: 50 }), "run-1");

      expect(await ledger.get("t1", DAY)).toBe(120);
    });

    it("sums the calls of a turn and writes each one with the day of its own end", async () => {
      const { collector, ledger, wallClock } = setup();
      wallClock.set(new Date("2026-01-01T23:59:59Z"));
      await collector.handleLLMEnd(llmResult({ input: 100, output: 20 }), "run-1");
      await collector.handleLLMEnd(llmResult({ input: 200, output: 30 }), "run-2");
      wallClock.set(new Date("2026-01-02T00:00:00Z"));
      await collector.handleLLMEnd(llmResult({ input: 10, output: 5 }), "run-3");

      expect(await ledger.get("t1", DAY)).toBe(350);
      expect(await ledger.get("t1", "2026-01-02")).toBe(15);
    });

    it("writes nothing for a reply without usage_metadata, a reply with zero tokens or a failed call", async () => {
      const { ledger, adds } = recordingLedger();
      const { collector } = setup("openai:m", null, new RecordingMetrics(), ledger);

      await collector.handleLLMEnd(llmResult(), "run-1");
      await collector.handleLLMEnd(llmResult({ input: 0, output: 0 }), "run-2");
      collector.handleLLMError(new Error("503"), "run-3");

      expect(adds).toEqual([]);
    });

    it.each([
      ["NaN", Number.NaN],
      ["Infinity", Number.POSITIVE_INFINITY],
      ["a negative number", -5],
    ])(
      "writes nothing when the input tokens are %s: the day's counter stays a number",
      async (_name, input) => {
        const { ledger, adds } = recordingLedger();
        const { collector } = setup("openai:m", null, new RecordingMetrics(), ledger);

        await collector.handleLLMEnd(llmResult({ input, output: 20 }), "run-1");

        expect(adds).toEqual([]);
      },
    );

    it("logs one warning without the stack when the ledger fails, and keeps the totals and the call", async () => {
      const { ledger } = recordingLedger(async () => {
        throw new Error("usage_daily is gone for jan@example.com");
      });
      const { collector, lines } = setup("openai:m", null, new RecordingMetrics(), ledger);

      await expect(
        collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1"),
      ).resolves.toBeUndefined();

      const totals = collector.close();
      expect(totals).toMatchObject({
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
        modelCalls: 1,
        failedModelCalls: 0,
      });
      expect(totals.costUsd).toBeCloseTo(cost(1_000, 100), 12);
      const warnings = lines.filter((line) => line.msg === "usage ledger write failed");
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({
        level: 40,
        requestId: "req-1",
        tenantId: "t1",
        name: "Error",
        message: "usage_daily is gone for [EMAIL]",
      });
      expect(warnings[0]).not.toHaveProperty("stack");
    });

    it("writes a call that ends after close", async () => {
      const { ledger, adds } = recordingLedger();
      const { collector } = setup("openai:m", null, new RecordingMetrics(), ledger);
      await collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");
      const totals = collector.close();

      await collector.handleLLMEnd(llmResult({ input: 2_000, output: 300 }), "run-2");

      expect(collector.close()).toEqual(totals);
      expect(adds).toEqual([
        { tenantId: "t1", day: DAY, tokens: 1_100 },
        { tenantId: "t1", day: DAY, tokens: 2_300 },
      ]);
    });

    // The plan's required order: the totals first, the ledger write last. A close() that runs
    // while the write waits (a slow database) must still count the call.
    it("counts the call in the totals before the ledger write ends", async () => {
      let release = () => {};
      const written = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { ledger, adds } = recordingLedger(() => written);
      const { collector, lines } = setup("openai:m", null, new RecordingMetrics(), ledger);

      const ended = collector.handleLLMEnd(llmResult({ input: 1_000, output: 100 }), "run-1");

      expect(adds).toHaveLength(1);
      expect(collector.close()).toMatchObject({
        usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0 },
        modelCalls: 1,
      });
      release();
      await ended;
      expect(lines.filter((line) => line.msg === "late model usage")).toEqual([]);
    });
  });
});
