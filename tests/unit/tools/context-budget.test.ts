import { describe, expect, it } from "vitest";
import { estimateTokens } from "../../../src/observability/token-estimate.js";
import {
  DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS,
  fitToTokenBudget,
} from "../../../src/tools/context-budget.js";

// Three items of 400 estimated tokens each (1600 characters).
const items = ["a", "b", "c"].map((letter) => ({ id: letter, text: letter.repeat(1600) }));

describe("estimateTokens", () => {
  it("counts one token per four characters, rounded up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("fitToTokenBudget", () => {
  it("defaults the retrieval budget to 2000 tokens", () =>
    expect(DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS).toBe(2000));

  it("shortens the first item over the budget to what is left and marks the cut", () => {
    const result = fitToTokenBudget(items, 1000);
    expect(result.truncated).toBe(true);
    expect(result.items.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(result.items[0]).toBe(items[0]);
    expect(result.items[1]).toBe(items[1]);
    expect(result.items[2]?.text).toBe(`${"c".repeat(800)} […]`);
    expect(estimateTokens(result.items[2]?.text.replace(" […]", "") ?? "")).toBe(200);
  });

  it("drops the item over the budget when fewer than 50 tokens are left", () => {
    const result = fitToTokenBudget(items, 820);
    expect(result.truncated).toBe(true);
    expect(result.items).toEqual([items[0], items[1]]);
  });

  it("keeps every item unchanged when they fit", () => {
    const result = fitToTokenBudget(items, 2000);
    expect(result).toEqual({ items, truncated: false });
  });
});
