import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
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

/** pino logger writing JSON lines to memory. */
function memoryLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger(
    { LOG_LEVEL: "info" },
    { write: (line: string) => void lines.push(JSON.parse(line)) },
  );
  return { logger, lines };
}

const withUsage = (cacheRead?: number) =>
  new AIMessage<StandardMessageStructure>({
    content: "x",
    usage_metadata: {
      input_tokens: 100,
      output_tokens: 20,
      total_tokens: 120,
      ...(cacheRead === undefined ? {} : { input_token_details: { cache_read: cacheRead } }),
    },
  });

describe("createUsageRecorder", () => {
  it("records tokens with cache_read and cost", () => {
    const { logger, lines } = memoryLogger();
    const recorder = createUsageRecorder({ logger, prices });
    const result = recorder.record("openai:m", withUsage(50), "req-1");
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 50 });
    expect(result.costUsd).toBeCloseTo((50 * 0.4 + 50 * 0.1 + 20 * 1.6) / 1_000_000, 12);
    expect(recorder.missingUsageTotal).toBe(0);
    expect(lines).toEqual([]);
  });

  it("treats missing cache_read as 0", () => {
    const { logger } = memoryLogger();
    const result = createUsageRecorder({ logger, prices }).record("openai:m", withUsage(), "r");
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 0 });
  });

  it("returns nulls, counts and warns when usage_metadata is missing", () => {
    const { logger, lines } = memoryLogger();
    const recorder = createUsageRecorder({ logger, prices });
    expect(recorder.record("openai:m", new AIMessage("x"), "req-2")).toEqual({
      usage: null,
      costUsd: null,
    });
    expect(recorder.missingUsageTotal).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      requestId: "req-2",
      model: "openai:m",
      msg: "model usage missing",
    });
  });

  it("returns usage without cost and warns once per spec without a price", () => {
    const { logger, lines } = memoryLogger();
    const recorder = createUsageRecorder({ logger, prices });
    const first = recorder.record("openai:unknown", withUsage(), "r1");
    recorder.record("openai:unknown", withUsage(), "r2");
    recorder.record("openai:other", withUsage(), "r3");
    expect(first.usage).toEqual({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 0 });
    expect(first.costUsd).toBeNull();
    expect(recorder.missingUsageTotal).toBe(0);
    expect(lines.map((line) => [line.msg, line.model])).toEqual([
      ["model price missing", "openai:unknown"],
      ["model price missing", "openai:other"],
    ]);
  });
});
