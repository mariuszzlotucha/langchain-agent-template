/**
 * Rules for the list of key modules (`mutation-modules.txt`) and the per-file mutation score
 * thresholds (`mutation-baseline.json`). Used by `stryker.config.mjs`, the PR workflow and tests.
 * Plain JS without dependencies: the workflow's `changes` job runs it without `npm ci`.
 *
 * CLI, run from the repo root (paths are relative to the working directory):
 *   node scripts/mutation-modules.mjs --filter < changed-paths
 *     prints the files to mutate for the paths from stdin, comma separated: the listed files among
 *     them, or the whole expanded list when a path of TRIGGER_PATHS changed; exit code 1 when a
 *     selected path contains a comma
 *   node scripts/mutation-modules.mjs --check reports/mutation/mutation.json [--files <a,b>]
 *     prints a Markdown table of per-file scores; exit code 1 when a file is more than MARGIN
 *     points below its baseline, has no baseline entry, has no valid mutants but a positive
 *     baseline, or (with --files) a requested file has no row; also when the report or the
 *     baseline is missing
 *   node scripts/mutation-modules.mjs --compare-baseline <base.json>
 *     compares <base.json> (the baseline of the base branch) with mutation-baseline.json; exit
 *     code 1 when a value went down or a key of a listed file was removed. A missing <base.json>
 *     passes: the base branch has no baseline yet
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Points a file may drop below its baseline score before the check fails. */
export const MARGIN = 5;

const LIST_FILE = "mutation-modules.txt";
const BASELINE_FILE = "mutation-baseline.json";
const TEST_FILE = /\.test\.ts$/;
const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

/**
 * Paths that configure the check. A pull request that changes any of them mutates the whole list,
 * so a change to the thresholds, the Stryker setup or the dependencies cannot skip the check.
 */
export const TRIGGER_PATHS = Object.freeze([
  "mutation-baseline.json",
  "stryker.config.mjs",
  "vitest.stryker.config.ts",
  "vitest.config.ts",
  "mutation-modules.txt",
  "scripts/mutation-modules.mjs",
  "package-lock.json",
  ".github/workflows/mutation.yml",
]);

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

/**
 * The list as files on disk under `root`: a directory entry becomes its `*.ts` files at any depth
 * (sorted, without `*.test.ts`), a file entry stays as it is. A missing directory throws.
 */
export function expandModules(entries, root) {
  return entries.flatMap((entry) => {
    if (!entry.endsWith("/")) return [entry];
    if (!statSync(join(root, entry)).isDirectory()) throw new Error(`${entry} is not a directory`);
    return readdirSync(join(root, entry), { recursive: true, encoding: "utf8" })
      .map((name) => `${entry}${name.replaceAll("\\", "/")}`)
      .filter((path) => path.endsWith(".ts") && !TEST_FILE.test(path))
      .sort();
  });
}

/**
 * The files the PR check mutates: the whole expanded list when a path of TRIGGER_PATHS changed,
 * otherwise the changed listed files. Throws on a selected path with a comma, because the list
 * reaches Stryker comma separated.
 */
export function selectForPr(entries, changedPaths, root) {
  const paths = changedPaths.map((path) => path.trim());
  const selected = paths.some((path) => TRIGGER_PATHS.includes(path))
    ? expandModules(entries, root)
    : selectChanged(entries, paths);
  const withComma = selected.filter((path) => path.includes(","));
  if (withComma.length > 0) {
    throw new Error(`a path to mutate contains a comma: ${withComma.join(" ")}`);
  }
  return selected;
}

/**
 * Baseline values that went down from `base` to `head`. A key missing from `head` (or no longer a
 * number) counts when its file is still in `expanded`; a new key never counts.
 */
export function compareBaselines(base, head, expanded) {
  const offenders = [];
  for (const [file, before] of Object.entries(base)) {
    if (typeof before !== "number") continue;
    const after = typeof head[file] === "number" ? head[file] : null;
    if (after === null ? expanded.includes(file) : after < before) {
      offenders.push({ file, base: before, head: after });
    }
  }
  return offenders;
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

/** Why a row fails, or null when it passes. */
function failure(score, base, threshold) {
  if (base === null) return "no baseline";
  if (score === null) return base === 0 ? null : "no valid mutants";
  return score >= threshold ? null : "below threshold";
}

/**
 * One row per file of a Stryker JSON report, compared with the baseline, plus a row for every
 * `requested` file the report does not have. The check fails closed: a file fails when its score
 * is below `baseline - margin`, when it has no baseline entry, when it has no valid mutants but a
 * positive baseline (only a baseline of 0 allows "no score"), or when it is missing from the report.
 */
export function checkScores(report, baseline, margin, requested = []) {
  const baselineOf = (path) => (typeof baseline[path] === "number" ? baseline[path] : null);
  const rows = Object.entries(report.files).map(([file, result]) => {
    const path = normalizePath(file);
    const counts = scoreFile(result.mutants);
    const base = baselineOf(path);
    const threshold = base === null ? null : base - margin;
    const reason = failure(counts.score, base, threshold);
    return { file: path, ...counts, baseline: base, threshold, ok: reason === null, reason };
  });
  const reported = new Set(rows.map((row) => row.file));
  for (const file of new Set(requested.map(normalizePath))) {
    if (reported.has(file)) continue;
    const base = baselineOf(file);
    rows.push({
      file,
      ...scoreFile([]),
      baseline: base,
      threshold: base === null ? null : base - margin,
      ok: false,
      reason: "not in report",
    });
  }
  rows.sort((a, b) => a.file.localeCompare(b.file));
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
      row.ok ? "ok" : `**${row.reason}**`,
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
  const selected = selectForPr(readModules(LIST_FILE), changed, process.cwd());
  process.stdout.write(`${selected.join(",")}\n`);
}

const CHECK_USAGE = "usage: --check <mutation.json> [--files <a,b>]";

function runCheck(args) {
  const [reportPath, flag, files, ...rest] = args;
  if (reportPath === undefined || reportPath.startsWith("--")) throw new Error(CHECK_USAGE);
  if (flag !== undefined && (flag !== "--files" || files === undefined || rest.length > 0)) {
    throw new Error(CHECK_USAGE);
  }
  const requested = files === undefined ? [] : files.split(",").filter((file) => file !== "");
  if (flag !== undefined && requested.length === 0) throw new Error("--files is empty");
  const report = readJson(reportPath, "mutation report");
  const baseline = readJson(BASELINE_FILE, "baseline");
  if (report === null || typeof report.files !== "object" || report.files === null) {
    throw new Error(`mutation report ${reportPath} has no files`);
  }
  const { rows, failed } = checkScores(report, baseline, MARGIN, requested);
  if (rows.length === 0) throw new Error(`mutation report ${reportPath} has no mutated files`);
  process.stdout.write(`${formatTable(rows)}\n`);
  if (failed.length > 0) {
    const reasons = rows.filter((row) => !row.ok).map((row) => `${row.file} (${row.reason})`);
    process.stdout.write(
      `\n${failed.length} file(s) failed the check against ${BASELINE_FILE} (margin ${MARGIN} points): ${reasons.join(", ")}\n`,
    );
    process.exitCode = 1;
  }
}

function runCompareBaseline(basePath) {
  if (basePath === undefined) throw new Error("usage: --compare-baseline <base.json>");
  if (!existsSync(basePath)) {
    process.stdout.write(`No base baseline at ${basePath}: nothing to compare\n`);
    return;
  }
  const base = readJson(basePath, "base baseline");
  const head = readJson(BASELINE_FILE, "baseline");
  const offenders = compareBaselines(
    base,
    head,
    expandModules(readModules(LIST_FILE), process.cwd()),
  );
  if (offenders.length === 0) {
    process.stdout.write(`No value in ${BASELINE_FILE} went down\n`);
    return;
  }
  const lines = offenders.map(
    ({ file, base: before, head: after }) =>
      `${file}: ${before} -> ${after === null ? "removed" : after}`,
  );
  process.stdout.write(
    `${offenders.length} value(s) in ${BASELINE_FILE} went down; baselines only go up:\n${lines.join("\n")}\n`,
  );
  process.exitCode = 1;
}

function main(args) {
  try {
    if (args[0] === "--filter") return runFilter();
    if (args[0] === "--check") return runCheck(args.slice(1));
    if (args[0] === "--compare-baseline") return runCompareBaseline(args[1]);
    throw new Error(
      "usage: --filter | --check <mutation.json> [--files <a,b>] | --compare-baseline <base.json>",
    );
  } catch (error) {
    process.stderr.write(`mutation-modules: ${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
