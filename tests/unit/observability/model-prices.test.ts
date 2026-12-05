import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_PRICES,
  estimateCostUsd,
  type ModelPrice,
  type ModelPriceTable,
} from "../../../src/observability/model-prices.js";

const table = (models: Record<string, ModelPrice>): ModelPriceTable => ({
  asOf: "2026-12-05",
  source: "test",
  models,
});

/** Chat model roles read from env. EMBEDDING_MODEL has no chat price. */
const CHAT_MODEL_VARS = new Set(["MODEL", "SUMMARY_MODEL", "FALLBACK_MODEL", "JUDGE_MODEL"]);

/** Non-empty chat model specs assigned in .env.example (commented lines are skipped). */
function envExampleSpecs(): string[] {
  const source = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8");
  const specs: string[] = [];
  for (const line of source.split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    const [, name = "", value = ""] = match;
    if (CHAT_MODEL_VARS.has(name) && value.trim() !== "") specs.push(value.trim());
  }
  return specs;
}

describe("estimateCostUsd", () => {
  it("estimates cost with cached input", () =>
    expect(
      estimateCostUsd(
        table({ m: { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 } }),
        "m",
        { inputTokens: 1_000_000, cacheReadTokens: 500_000, outputTokens: 1_000_000 },
      ),
    ).toBeCloseTo(1.85, 6));

  it("never prices input below zero when cache reads exceed input", () =>
    expect(
      estimateCostUsd(
        table({ m: { inputUsdPerMTok: 0.4, cachedInputUsdPerMTok: 0.1, outputUsdPerMTok: 1.6 } }),
        "m",
        { inputTokens: 100, cacheReadTokens: 1_000_000, outputTokens: 0 },
      ),
    ).toBeCloseTo(0.1, 9));

  it("returns null for an unknown model", () =>
    expect(
      estimateCostUsd(table({}), "x", { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 }),
    ).toBeNull());
});

describe("DEFAULT_MODEL_PRICES", () => {
  it("has asOf and source", () => {
    expect(DEFAULT_MODEL_PRICES.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(DEFAULT_MODEL_PRICES.source).toMatch(/^https:\/\//);
  });

  it("prices every chat model spec from .env.example", () => {
    const specs = envExampleSpecs();
    expect(specs).toContain("openai:gpt-4.1-mini-2025-04-14");
    for (const spec of specs) expect(DEFAULT_MODEL_PRICES.models).toHaveProperty([spec]);
  });
});
