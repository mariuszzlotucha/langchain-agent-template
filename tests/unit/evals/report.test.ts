import type { ExperimentResultRow } from "langsmith/evaluation";
import { describe, expect, it } from "vitest";
import { collectScores, formatReport } from "../../../evals/report.js";
import { checkThresholds } from "../../../evals/thresholds.js";

/** A row with only the evaluation results: `collectScores` reads nothing else. */
const row = (results: Array<{ key: string; score?: number | boolean | null }>) =>
  ({ evaluationResults: { results } }) as unknown as ExperimentResultRow;

/** The cells of the table line that starts with `key`. */
const cells = (report: string, key: string) =>
  report
    .split("\n")
    .find((line) => line.startsWith(`${key} `))
    ?.trim()
    .split(/\s{2,}/);

describe("collectScores", () => {
  it("groups scores by key and skips results without a score", () => {
    const scores = collectScores([
      row([
        { key: "must_cite", score: 1 },
        { key: "groundedness", score: true },
      ]),
      row([
        { key: "must_cite", score: 0.5 },
        { key: "groundedness" },
        { key: "tool_trajectory", score: null },
      ]),
    ]);
    expect(scores).toEqual({ must_cite: [1, 0.5], groundedness: [1] });
  });
});

describe("formatReport", () => {
  const thresholds = { must_cite: 0.9, groundedness: 0.8 };

  it("shows the mean with two decimals, the threshold and PASS", () => {
    const scores = { must_cite: [1, 1], groundedness: [1, 0.5, 1] };
    const report = formatReport(scores, thresholds, checkThresholds(scores, thresholds));
    expect(cells(report, "must_cite")).toEqual(["must_cite", "1.00", "0.90", "PASS"]);
    expect(cells(report, "groundedness")).toEqual(["groundedness", "0.83", "0.80", "PASS"]);
    expect(report).toMatch(/gate: PASS$/);
  });

  it("puts — for a key without a threshold", () => {
    const scores = { must_cite: [1], groundedness: [1], needs_human_expected: [0, 1] };
    const report = formatReport(scores, thresholds, checkThresholds(scores, thresholds));
    expect(cells(report, "needs_human_expected")).toEqual([
      "needs_human_expected",
      "0.50",
      "—",
      "—",
    ]);
    expect(report).toMatch(/gate: PASS$/);
  });

  it("gives FAIL for a key under its threshold and for a missing key", () => {
    const scores = { must_cite: [1, 0] };
    const report = formatReport(scores, thresholds, checkThresholds(scores, thresholds));
    expect(cells(report, "must_cite")).toEqual(["must_cite", "0.50", "0.90", "FAIL"]);
    expect(cells(report, "groundedness")).toEqual(["groundedness", "—", "0.80", "FAIL"]);
    expect(report).toMatch(/gate: FAIL$/);
  });
});
