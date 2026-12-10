/**
 * Rules for the list of key modules (`mutation-modules.txt`) and the per-file mutation score
 * thresholds (`mutation-baseline.json`). Used by `stryker.config.mjs`, the PR workflow and tests.
 * Plain JS without dependencies: the workflow's `changes` job runs it without `npm ci`.
 *
 * CLI, run from the repo root (paths are relative to the working directory):
 *   node scripts/mutation-modules.mjs --filter < changed-paths
 *     prints the listed files among the paths from stdin, comma separated
 *   node scripts/mutation-modules.mjs --check reports/mutation/mutation.json
 *     prints a Markdown table of per-file scores; exit code 1 when a file is more than MARGIN
 *     points below its baseline, or when the report or the baseline is missing
 */
import { readFileSync } from "node:fs";
import { isAbsolute, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Points a file may drop below its baseline score before the check fails. */
export const MARGIN = 5;

const LIST_FILE = "mutation-modules.txt";
const BASELINE_FILE = "mutation-baseline.json";
const TEST_FILE = /\.test\.ts$/;
const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

/** Entries of the list: one path per line, blank lines and `#` comments skipped. */
export function readModules(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/** Stryker `mutate` globs: a directory entry covers its `*.ts` files at any depth. */
export function mutateGlobs(entries) {
  return [
    ...entries.map((entry) => (entry.endsWith("/") ? `${entry}**/*.ts` : entry)),
    "!**/*.test.ts",
  ];
}

/** Whether a repo-relative path is a listed file or lies under a listed directory. */
function isListed(entries, path) {
  if (!path.endsWith(".ts") || TEST_FILE.test(path)) return false;
  return entries.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry));
}

/** The changed paths that are on the list, without duplicates, in diff order. */
export function selectChanged(entries, changedPaths) {
  const paths = changedPaths.map((path) => path.trim()).filter((path) => path !== "");
  return [...new Set(paths.filter((path) => isListed(entries, path)))];
}

/** A report key as a repo-relative path with forward slashes. */
function normalizePath(file) {
  const path = isAbsolute(file) ? relative(process.cwd(), file) : file;
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

/** Mutant counts of one file; the score is null when no mutant was valid (all errors or ignored). */
function scoreFile(mutants) {
  const count = (status) => mutants.filter((mutant) => mutant.status === status).length;
  const detected = mutants.filter((mutant) => DETECTED.has(mutant.status)).length;
  const valid = detected + mutants.filter((mutant) => UNDETECTED.has(mutant.status)).length;
  return {
    mutants: mutants.length,
    killed: count("Killed"),
    survived: count("Survived"),
    timeout: count("Timeout"),
    noCoverage: count("NoCoverage"),
    score: valid === 0 ? null : (detected / valid) * 100,
  };
}

/**
 * One row per file of a Stryker JSON report, compared with the baseline. A file fails when its
 * score is below `baseline - margin`. A file without a baseline entry or without valid mutants
 * has no per-file threshold: only Stryker's global `break` applies to it.
 */
export function checkScores(report, baseline, margin) {
  const rows = Object.entries(report.files)
    .map(([file, result]) => {
      const path = normalizePath(file);
      const counts = scoreFile(result.mutants);
      const base = typeof baseline[path] === "number" ? baseline[path] : null;
      const threshold = base === null ? null : base - margin;
      const ok = threshold === null || counts.score === null || counts.score >= threshold;
      return { file: path, ...counts, baseline: base, threshold, ok };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
  return { rows, failed: rows.filter((row) => !row.ok).map((row) => row.file) };
}

function formatNumber(value) {
  return value === null ? "n/a" : value.toFixed(2);
}

/** Rows as a Markdown table for the console and the GitHub job summary. */
export function formatTable(rows) {
  const header = [
    "| File | Mutants | Killed | Survived | Timeout | NoCoverage | Score | Baseline | Threshold | Result |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ];
  const lines = rows.map((row) =>
    [
      `\`${row.file}\``,
      row.mutants,
      row.killed,
      row.survived,
      row.timeout,
      row.noCoverage,
      formatNumber(row.score),
      formatNumber(row.baseline),
      formatNumber(row.threshold),
      row.ok ? "ok" : "**below threshold**",
    ].join(" | "),
  );
  return [...header, ...lines.map((line) => `| ${line} |`)].join("\n");
}

function readJson(path, what) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot read ${what} ${path}: ${reason}`);
  }
}

function runFilter() {
  const changed = readFileSync(0, "utf8").split(/\r?\n/);
  process.stdout.write(`${selectChanged(readModules(LIST_FILE), changed).join(",")}\n`);
}

function runCheck(reportPath) {
  if (reportPath === undefined) throw new Error("usage: --check <mutation.json>");
  const report = readJson(reportPath, "mutation report");
  const baseline = readJson(BASELINE_FILE, "baseline");
  if (report === null || typeof report.files !== "object" || report.files === null) {
    throw new Error(`mutation report ${reportPath} has no files`);
  }
  const { rows, failed } = checkScores(report, baseline, MARGIN);
  if (rows.length === 0) throw new Error(`mutation report ${reportPath} has no mutated files`);
  process.stdout.write(`${formatTable(rows)}\n`);
  if (failed.length > 0) {
    process.stdout.write(
      `\n${failed.length} file(s) more than ${MARGIN} points below the baseline in ${BASELINE_FILE}: ${failed.join(", ")}\n`,
    );
    process.exitCode = 1;
  }
}

function main(args) {
  try {
    if (args[0] === "--filter") return runFilter();
    if (args[0] === "--check") return runCheck(args[1]);
    throw new Error("usage: --filter | --check <mutation.json>");
  } catch (error) {
    process.stderr.write(`mutation-modules: ${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
