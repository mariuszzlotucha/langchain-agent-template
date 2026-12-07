import { estimateTokens } from "../observability/token-estimate.js";

/** Default `RETRIEVAL_MAX_CONTEXT_TOKENS`: estimated tokens of fragments one search returns. */
export const DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS = 2000;

/** Fewer tokens left than this: the item over the budget is dropped, not shortened. */
const MIN_SHORTENED_TOKENS = 50;
const CUT_MARK = " […]";

/**
 * Keeps `items` in order while their estimated tokens fit in `maxTokens`. The first item that does
 * not fit is shortened to the tokens left (with `" […]"`) when at least 50 are left, otherwise
 * dropped; every item after it is dropped. `truncated`: anything was shortened or dropped.
 */
export function fitToTokenBudget<T extends { text: string }>(
  items: readonly T[],
  maxTokens: number,
): { items: T[]; truncated: boolean } {
  const kept: T[] = [];
  let used = 0;
  for (const item of items) {
    const tokens = estimateTokens(item.text);
    if (used + tokens <= maxTokens) {
      kept.push(item);
      used += tokens;
      continue;
    }
    const left = maxTokens - used;
    if (left >= MIN_SHORTENED_TOKENS) {
      kept.push({ ...item, text: `${item.text.slice(0, left * 4)}${CUT_MARK}` });
    }
    return { items: kept, truncated: true };
  }
  return { items: kept, truncated: false };
}
