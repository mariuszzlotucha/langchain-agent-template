/**
 * CLI: `git diff | npm run --silent review` from the repository root (the same
 * as `git diff | npx tsx tools/code-reviewer/review.ts`). Reads the diff on
 * stdin and the optional PR title and body from `PR_TITLE` / `PR_BODY` (empty
 * means absent), and aborts the review after `DEFAULT_REVIEW_TIMEOUT_MS`. With
 * `REVIEW_BASE_REF` and `REVIEW_HEAD_REF` set, the reviewer reads the
 * repository that holds the current directory at those two commits (repo
 * tools). `.env` in the repository root is loaded first; shell variables win.
 * stdout carries only the `ReviewResult` JSON, so it stays pipeable; every
 * other line goes to stderr.
 *
 * | Code | Meaning                                                                                                                  |
 * | ---- | ------------------------------------------------------------------------------------------------------------------------ |
 * | `0`  | Reviewed: JSON on stdout, usage line on stderr                                                                           |
 * | `1`  | Review error: API, network, timeout, missing key, `ReviewRunError`; the usage line is still printed for `ReviewRunError` |
 * | `2`  | No diff on stdin                                                                                                         |
 * | `3`  | Diff too large: the stdin byte cap or `DiffTooLargeError`                                                                |
 * | `4`  | Unreviewable: `UnreviewableDiffError`, the diff shows a file without a binary extension as binary                        |
 */
import {
  DiffTooLargeError,
  ReviewRunError,
  reviewDiff,
  UnreviewableDiffError,
  verdictFromScores,
} from "./agent.js";
import {
  DEFAULT_REVIEW_TIMEOUT_MS,
  MAX_DIFF_CHARS_FOR_TOOLS,
  resolveRepoRevisions,
  resolveReviewerModel,
} from "./config.js";
import { resolveRepo, type ToolCallRecord } from "./tools.js";
import { formatUsageLine, loadEnv, readDiff } from "./utils.js";

loadEnv();

/** One stderr line per repo-tool call; the target is JSON-quoted, so a path or query stays on its line. */
function printToolCalls(toolCalls: readonly ToolCallRecord[]): void {
  for (const { tool, revision, target, path, chars } of toolCalls) {
    const scope = path === undefined ? "" : ` path=${JSON.stringify(path)}`;
    console.error(
      `tool=${tool} revision=${revision} target=${JSON.stringify(target)}${scope} chars=${chars}`,
    );
  }
}

/** The environment variable `name`, or `undefined` when it is unset, empty or whitespace only. */
function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  return value?.trim() ? value : undefined;
}

/** Runs one review and returns the exit code (see the table above); `process.exitCode` lets stderr flush before exit. */
async function main(): Promise<number> {
  const read = await readDiff();
  if ("error" in read) return read.error === "too-large" ? 3 : 2;
  try {
    const revisions = resolveRepoRevisions();
    const title = optionalEnv("PR_TITLE");
    const body = optionalEnv("PR_BODY");
    // `exactOptionalPropertyTypes`: unset fields are left out, not passed as `undefined`.
    const run = await reviewDiff(read.diff, {
      model: resolveReviewerModel(),
      ...(revisions ? { repo: await resolveRepo(revisions) } : {}),
      pullRequest: { ...(title ? { title } : {}), ...(body ? { body } : {}) },
      abortSignal: AbortSignal.timeout(DEFAULT_REVIEW_TIMEOUT_MS),
    });
    console.log(JSON.stringify(run.output, null, 2));
    printToolCalls(run.toolCalls);
    if (run.toolsSkipped) {
      console.error(
        `tools: skipped, the diff is ${read.diff.length} characters, over MAX_DIFF_CHARS_FOR_TOOLS (${MAX_DIFF_CHARS_FOR_TOOLS})`,
      );
    }
    console.error(formatUsageLine(run));
    // The model and the written rule can disagree either way; the stricter verdict binds (see `reviewDiff`).
    const ruleVerdict = verdictFromScores(run.output.criteria);
    if (run.modelVerdict !== ruleVerdict) {
      console.error(
        `note: the model said ${run.modelVerdict} and the score rule says ${ruleVerdict}; the stricter verdict, ${run.output.verdict}, binds`,
      );
    }
    return 0;
  } catch (error) {
    // A run without a valid result was still billed, so report what it consumed first.
    if (error instanceof ReviewRunError) {
      printToolCalls(error.toolCalls);
      console.error(formatUsageLine(error));
    }
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    // The size and binary checks run before any model call, so nothing was billed.
    if (error instanceof DiffTooLargeError) return 3;
    return error instanceof UnreviewableDiffError ? 4 : 1;
  }
}

process.exitCode = await main();
