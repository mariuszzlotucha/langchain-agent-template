import type { ExperimentResultRow } from "langsmith/evaluation";
import type { ThresholdFailure } from "./thresholds.js";

/**
 * Scores of an experiment by evaluator key, in row order. A result without a numeric or boolean
 * `score` (e.g. an evaluator that threw) adds nothing; a boolean counts as 1 or 0.
 */
export function collectScores(rows: readonly ExperimentResultRow[]): Record<string, number[]> {
  const scores: Record<string, number[]> = {};
  for (const row of rows) {
    for (const { key, score } of row.evaluationResults.results) {
      if (typeof score !== "number" && typeof score !== "boolean") continue;
      scores[key] = [...(scores[key] ?? []), Number(score)];
    }
  }
  return scores;
}

const NONE = "—";

function mean(values: readonly number[] | undefined): number | undefined {
  if (values === undefined || values.length === 0) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Table with one row per key (thresholded keys first, then the others by name): key, mean with
 * two decimals, threshold and result. A key without a threshold has `—` in both last columns; a
 * thresholded key is `FAIL` when it is in `gate.failures`. The last line is the gate result.
 */
export function formatReport(
  scores: Readonly<Record<string, readonly number[]>>,
  thresholds: Readonly<Record<string, number>>,
  gate: { passed: boolean; failures: readonly ThresholdFailure[] },
): string {
  const failed = new Set(gate.failures.map((failure) => failure.key));
  const keys = [
    ...Object.keys(thresholds),
    ...Object.keys(scores)
      .filter((key) => !(key in thresholds))
      .sort(),
  ];
  const rows = keys.map((key) => {
    const value = mean(scores[key]);
    const threshold = thresholds[key];
    return [
      key,
      value === undefined ? NONE : value.toFixed(2),
      threshold === undefined ? NONE : threshold.toFixed(2),
      threshold === undefined ? NONE : failed.has(key) ? "FAIL" : "PASS",
    ];
  });
  const table = [["key", "mean", "threshold", "result"], ...rows];
  const widths = table[0]?.map((_, column) =>
    Math.max(...table.map((row) => row[column]?.length ?? 0)),
  );
  const lines = table.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths?.[column] ?? 0))
      .join("  ")
      .trimEnd(),
  );
  return [...lines, "", `gate: ${gate.passed ? "PASS" : "FAIL"}`].join("\n");
}
