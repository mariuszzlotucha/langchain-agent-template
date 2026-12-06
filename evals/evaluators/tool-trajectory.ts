import type { Evaluator } from "../types.js";

/** 1 when the expected tools appear in the called tools in the same order (other calls may sit between). */
export const toolTrajectory: Evaluator = ({ outputs, referenceOutputs }) => {
  const expected = referenceOutputs.expectedTools;
  let next = 0;
  for (const tool of outputs.toolsCalled) {
    if (next < expected.length && tool === expected[next]) next += 1;
  }
  if (next === expected.length) return { key: "tool_trajectory", score: 1 };
  return {
    key: "tool_trajectory",
    score: 0,
    comment: `expected [${expected.join(", ")}] in order, called [${outputs.toolsCalled.join(", ")}]`,
  };
};
