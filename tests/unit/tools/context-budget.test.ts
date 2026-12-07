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
    // 200 tokens left: 199 of text (796 characters) and 1 of the mark.
    expect(result.items[2]?.text).toBe(`${"c".repeat(796)} […]`);
    expect(estimateTokens(result.items[2]?.text ?? "")).toBeLessThanOrEqual(200);
  });

  it("keeps the shortened item with its mark within the tokens left", () => {
    for (const maxTokens of [850, 901, 1000, 1137]) {
      const left = maxTokens - 800;
      const result = fitToTokenBudget(items, maxTokens);
      expect(estimateTokens(result.items[2]?.text ?? "")).toBeLessThanOrEqual(left);
    }
  });

  it("does not split an emoji at the cut", () => {
    // 99 tokens of text fit before the mark: the cut at 396 falls inside the emoji at 395-396.
    const text = `${"a".repeat(395)}${"😀".repeat(100)}`;
    const result = fitToTokenBudget([{ text }], 100);
    const shortened = result.items[0]?.text ?? "";
    expect(shortened.endsWith(" […]")).toBe(true);
    expect(shortened).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(shortened).toBe(`${"a".repeat(395)} […]`);
    expect(estimateTokens(shortened)).toBeLessThanOrEqual(100);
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
