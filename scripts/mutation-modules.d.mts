/** Types of `scripts/mutation-modules.mjs` for TypeScript callers (tests). */

/** Points a file may drop below its baseline score before the check fails. */
export declare const MARGIN: number;

/** Paths whose change makes the PR check mutate the whole list. */
export declare const TRIGGER_PATHS: readonly string[];

/** The part of a Stryker JSON report (mutation-testing-report-schema) the check reads. */
export interface MutationReport {
  files: Record<string, { mutants: ReadonlyArray<{ status: string }> }>;
}

/** One file of a report compared with its baseline; `null` means "not available". */
export interface FileScore {
  file: string;
  mutants: number;
  killed: number;
  survived: number;
  timeout: number;
  noCoverage: number;
  score: number | null;
  baseline: number | null;
  threshold: number | null;
  ok: boolean;
  /** Why the row fails (`below threshold`, `no baseline`, `no valid mutants`, `not in report`); null when ok. */
  reason: string | null;
}

/** A baseline value that went down; `head` is null when the key was removed or is not a number. */
export interface BaselineDrop {
  file: string;
  base: number;
  head: number | null;
}

export declare function readModules(path: string): string[];
export declare function mutateGlobs(entries: readonly string[]): string[];
export declare function selectChanged(
  entries: readonly string[],
  changedPaths: readonly string[],
): string[];
export declare function expandModules(entries: readonly string[], root: string): string[];
export declare function selectForPr(
  entries: readonly string[],
  changedPaths: readonly string[],
  root: string,
): string[];
export declare function compareBaselines(
  base: Readonly<Record<string, unknown>>,
  head: Readonly<Record<string, unknown>>,
  expanded: readonly string[],
): BaselineDrop[];
export declare function checkScores(
  report: MutationReport,
  baseline: Readonly<Record<string, number>>,
  margin: number,
  requested?: readonly string[],
): { rows: FileScore[]; failed: string[] };
export declare function formatTable(rows: readonly FileScore[]): string;
