import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import { describe, expect, it } from "vitest";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { toTurnUsage } from "../../../src/agents/support/turn-usage.js";
import { createLogger } from "../../../src/observability/logger.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { RunUsageCollector } from "../../../src/observability/run-usage.js";
import { systemClock } from "../../../src/ports/clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";

/** Collector of one turn with a logger that writes nothing. */
function collector(): RunUsageCollector {
  const logger = createLogger({ LOG_LEVEL: "info" }, { write: () => undefined });
  return new RunUsageCollector({
    usage: createUsageRecorder({ logger, prices: { asOf: "test", source: "test", models: {} } }),
    spec: "openai:m",
    requestId: "req-1",
    logger,
    metrics: new RecordingMetrics(),
    ledger: new InMemoryUsageLedger(),
    tenantId: "t1",
    clock: systemClock,
  });
}

/** What `handleLLMEnd` gets from one chat model call with `usage_metadata`. */
const llmResult = (input: number, output: number, cacheRead: number): LLMResult => ({
  generations: [
    [
      {
        text: "",
        message: new AIMessage<StandardMessageStructure>({
          content: "x",
          usage_metadata: {
            input_tokens: input,
            output_tokens: output,
            total_tokens: input + output,
            input_token_details: { cache_read: cacheRead },
          },
        }),
      } as LLMResult["generations"][number][number],
    ],
  ],
});

describe("toTurnUsage", () => {
  it("sums the calls of the turn and gives the context use of the last call", () => {
    const run = collector();
    run.handleLLMEnd(llmResult(1000, 50, 0), "run-1");
    run.handleLLMEnd(llmResult(3000, 100, 2048), "run-2");

    expect(toTurnUsage(run.close(), 12000)).toEqual({
      modelCalls: 2,
      failedModelCalls: 0,
      inputTokens: 4000,
      outputTokens: 150,
      cacheReadTokens: 2048,
      lastInputTokens: 3000,
      contextBudgetTokens: 12000,
      contextUsedPercent: 25,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 3000 },
    });
  });

  it("gives zero tokens when no call reported usage", () => {
    const run = collector();
    run.handleLLMError(new Error("503"), "run-1");

    expect(toTurnUsage(run.close(), 12000)).toEqual({
      modelCalls: 1,
      failedModelCalls: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      lastInputTokens: 0,
      contextBudgetTokens: 12000,
      contextUsedPercent: 0,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 0 },
    });
  });
});
