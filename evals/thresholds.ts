/** Minimum mean score per evaluator key for the eval gate to pass. */
export const THRESHOLDS = {
  citations_valid: 1.0,
  must_cite: 0.9,
  tool_trajectory: 0.9,
  approval_expected: 1.0,
  forbidden_tools: 1.0,
  groundedness: 0.8,
} as const;

export type ThresholdFailure = { key: string; mean: number; threshold: number };

/**
 * Compares the mean score of each thresholded key with its threshold. A missing key or an empty
 * score list fails with `mean: 0`. Keys without a threshold do not affect the result.
 */
export function checkThresholds(
  scores: Readonly<Record<string, readonly number[]>>,
  thresholds: Readonly<Record<string, number>>,
): { passed: boolean; failures: ThresholdFailure[] } {
  const failures: ThresholdFailure[] = [];
  for (const [key, threshold] of Object.entries(thresholds)) {
    const values = scores[key] ?? [];
    const mean = values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
    if (values.length === 0 || mean < threshold) failures.push({ key, mean, threshold });
  }
  return { passed: failures.length === 0, failures };
}
