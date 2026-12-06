import type { Evaluator } from "../types.js";

/** 1 when the run waits for approval exactly when the example expects it. */
export const approvalExpected: Evaluator = ({ outputs, referenceOutputs }) => {
  if (outputs.awaitingApproval === referenceOutputs.expectApproval) {
    return { key: "approval_expected", score: 1 };
  }
  return {
    key: "approval_expected",
    score: 0,
    comment: `expected awaitingApproval=${referenceOutputs.expectApproval}, got ${outputs.awaitingApproval}`,
  };
};
