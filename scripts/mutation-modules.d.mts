/** Types of `scripts/mutation-modules.mjs` for TypeScript callers (tests). */

/** Points a file may drop below its baseline score before the check fails. */
export declare const MARGIN: number;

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
}

export declare function readModules(path: string): string[];
export declare function mutateGlobs(entries: readonly string[]): string[];
export declare function selectChanged(
  entries: readonly string[],
  changedPaths: readonly string[],
): string[];
export declare function checkScores(
  report: MutationReport,
  baseline: Readonly<Record<string, number>>,
  margin: number,
): { rows: FileScore[]; failed: string[] };
export declare function formatTable(rows: readonly FileScore[]): string;
