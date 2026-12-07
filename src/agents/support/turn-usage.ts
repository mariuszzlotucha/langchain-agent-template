import type { EstimatedInput, RunTotals } from "../../observability/run-usage.js";

/**
 * Token use of one support agent turn, for the employee: SSE `usage`, the decision response and
 * `POST /v1/chat`. No cost: it is in the logs and in `/metrics`.
 */
export interface TurnUsage {
  modelCalls: number;
  failedModelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Input tokens of the last successful model call with usage: how full its context was. */
  lastInputTokens: number;
  /** `CONTEXT_BUDGET_TOKENS`: the denominator of `contextUsedPercent`, not enforced. */
  contextBudgetTokens: number;
  contextUsedPercent: number;
  /** Estimated composition of `lastInputTokens`. */
  estimatedInput: EstimatedInput;
}

/** `TurnUsage` from the collector totals; a turn without usage gives zero tokens. */
export function toTurnUsage(
  totals: Pick<
    RunTotals,
    "usage" | "modelCalls" | "failedModelCalls" | "lastInputTokens" | "estimatedInput"
  >,
  contextBudgetTokens: number,
): TurnUsage {
  const { usage, modelCalls, failedModelCalls, lastInputTokens, estimatedInput } = totals;
  return {
    modelCalls,
    failedModelCalls,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    cacheReadTokens: usage?.cacheReadTokens ?? 0,
    lastInputTokens,
    contextBudgetTokens,
    contextUsedPercent: Math.round((lastInputTokens / contextBudgetTokens) * 100),
    estimatedInput: { ...estimatedInput },
  };
}
