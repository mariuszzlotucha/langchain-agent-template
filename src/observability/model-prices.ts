/** Token counts of one model call. `cacheReadTokens` are part of `inputTokens`. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

/** Prices in USD per 1M tokens. */
export interface ModelPrice {
  inputUsdPerMTok: number;
  cachedInputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

/** Keys are full model specs from env ("<provider>:<model>"), not the name a response reports. */
export interface ModelPriceTable {
  asOf: string;
  source: string;
  models: Readonly<Record<string, ModelPrice>>;
}

/**
 * List prices of the snapshots named in .env.example. Update `asOf` and `source` together with
 * the numbers; a spec missing here gives `costUsd: null`, not a guess.
 */
export const DEFAULT_MODEL_PRICES: ModelPriceTable = Object.freeze({
  asOf: "2026-12-05",
  source:
    "https://openai.com/api/pricing/ https://www.anthropic.com/pricing#api https://openrouter.ai/openai/gpt-4.1-mini",
  models: Object.freeze({
    "openai:gpt-4.1-mini-2025-04-14": {
      inputUsdPerMTok: 0.4,
      cachedInputUsdPerMTok: 0.1,
      outputUsdPerMTok: 1.6,
    },
    "anthropic:claude-sonnet-4-5-20250929": {
      inputUsdPerMTok: 3,
      cachedInputUsdPerMTok: 0.3,
      outputUsdPerMTok: 15,
    },
    "openrouter:openai/gpt-4.1-mini": {
      inputUsdPerMTok: 0.4,
      cachedInputUsdPerMTok: 0.1,
      outputUsdPerMTok: 1.6,
    },
  }),
});

/** Cost in USD; cache reads are billed at the cached price. Unknown spec gives null. */
export function estimateCostUsd(
  prices: ModelPriceTable,
  spec: string,
  usage: ModelUsage,
): number | null {
  const price = Object.hasOwn(prices.models, spec) ? prices.models[spec] : undefined;
  if (price === undefined) return null;
  // Providers count cache reads inside input tokens; the clamp guards one that does not.
  const uncachedInput = Math.max(0, usage.inputTokens - usage.cacheReadTokens);
  return (
    (uncachedInput * price.inputUsdPerMTok +
      usage.cacheReadTokens * price.cachedInputUsdPerMTok +
      usage.outputTokens * price.outputUsdPerMTok) /
    1_000_000
  );
}
