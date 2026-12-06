import type { Evaluator } from "../types.js";

/** 1 when `expectNeedsHuman` is unset or matches the final answer's `needsHuman`. */
export const needsHumanExpected: Evaluator = ({ outputs, referenceOutputs }) => {
  const expected = referenceOutputs.expectNeedsHuman;
  if (expected === undefined || outputs.needsHuman === expected) {
    return { key: "needs_human_expected", score: 1 };
  }
  return {
    key: "needs_human_expected",
    score: 0,
    comment: `expected needsHuman=${expected}, got ${outputs.needsHuman}`,
  };
};
