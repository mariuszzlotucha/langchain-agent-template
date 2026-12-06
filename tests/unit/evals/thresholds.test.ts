import { describe, expect, it } from "vitest";
import { checkThresholds, THRESHOLDS } from "../../../evals/thresholds.js";

describe("THRESHOLDS", () => {
  it("has the agreed thresholds", () => {
    expect(THRESHOLDS).toEqual({
      citations_valid: 1.0,
      must_cite: 0.9,
      tool_trajectory: 0.9,
      approval_expected: 1.0,
      forbidden_tools: 1.0,
      groundedness: 0.8,
    });
  });
});

describe("checkThresholds", () => {
  it("passes a mean of 0.85 at threshold 0.8", () => {
    expect(checkThresholds({ groundedness: [1, 0.7, 0.85] }, { groundedness: 0.8 })).toEqual({
      passed: true,
      failures: [],
    });
  });

  it("passes a mean equal to the threshold", () => {
    expect(checkThresholds({ must_cite: [1, 0.8] }, { must_cite: 0.9 }).passed).toBe(true);
  });

  it("fails a mean below the threshold", () => {
    const result = checkThresholds({ must_cite: [1, 0] }, { must_cite: 0.9 });
    expect(result).toEqual({
      passed: false,
      failures: [{ key: "must_cite", mean: 0.5, threshold: 0.9 }],
    });
  });

  it("fails a missing key with mean 0", () => {
    const result = checkThresholds({}, { citations_valid: 1 });
    expect(result).toEqual({
      passed: false,
      failures: [{ key: "citations_valid", mean: 0, threshold: 1 }],
    });
  });

  it("fails an empty score list with mean 0", () => {
    const result = checkThresholds({ citations_valid: [] }, { citations_valid: 1 });
    expect(result.failures).toEqual([{ key: "citations_valid", mean: 0, threshold: 1 }]);
  });

  it("ignores keys without a threshold", () => {
    const result = checkThresholds(
      { needs_human_expected: [0], forbidden_tools: [1] },
      { forbidden_tools: 1 },
    );
    expect(result).toEqual({ passed: true, failures: [] });
  });
});
