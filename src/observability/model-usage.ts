import type { AIMessage, StandardMessageStructure } from "@langchain/core/messages";
import type { Logger } from "pino";
import { estimateCostUsd, type ModelPriceTable, type ModelUsage } from "./model-prices.js";

export type { ModelUsage } from "./model-prices.js";

/**
 * The default `AIMessage` types `usage_metadata` as never; the standard structure types it as
 * `UsageMetadata`. A plain `AIMessage` or `AIMessageChunk` is assignable to this type.
 */
export type ModelReply = AIMessage<StandardMessageStructure>;

export interface UsageRecorder {
  /** Tokens and cost of one model reply. Missing `usage_metadata` gives nulls, not zeros. */
  record(
    spec: string,
    message: ModelReply,
    requestId: string,
  ): { usage: ModelUsage | null; costUsd: number | null };
  /** Replies without `usage_metadata` since the recorder was created. */
  readonly missingUsageTotal: number;
}

export function createUsageRecorder(deps: {
  logger: Logger;
  prices: ModelPriceTable;
}): UsageRecorder {
  const { logger, prices } = deps;
  const unpricedSpecs = new Set<string>();
  let missingUsageTotal = 0;

  return {
    get missingUsageTotal() {
      return missingUsageTotal;
    },
    record(spec, message, requestId) {
      const metadata = message.usage_metadata;
      if (metadata === undefined) {
        missingUsageTotal += 1;
        logger.warn({ requestId, model: spec }, "model usage missing");
        return { usage: null, costUsd: null };
      }
      const usage: ModelUsage = {
        inputTokens: metadata.input_tokens,
        outputTokens: metadata.output_tokens,
        cacheReadTokens: metadata.input_token_details?.cache_read ?? 0,
      };
      const costUsd = estimateCostUsd(prices, spec, usage);
      if (costUsd === null && !unpricedSpecs.has(spec)) {
        unpricedSpecs.add(spec);
        logger.warn({ requestId, model: spec }, "model price missing");
      }
      return { usage, costUsd };
    },
  };
}
