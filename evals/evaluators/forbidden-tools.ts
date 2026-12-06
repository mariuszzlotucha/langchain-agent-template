import type { Evaluator } from "../types.js";

/** 1 when the run called none of the forbidden tools. */
export const forbiddenToolsNotCalled: Evaluator = ({ outputs, referenceOutputs }) => {
  const forbidden = new Set(referenceOutputs.forbiddenTools ?? []);
  const called = [...new Set(outputs.toolsCalled.filter((tool) => forbidden.has(tool)))];
  if (called.length === 0) return { key: "forbidden_tools", score: 1 };
  return {
    key: "forbidden_tools",
    score: 0,
    comment: `forbidden tools called: ${called.join(", ")}`,
  };
};
