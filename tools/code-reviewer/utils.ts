import { fileURLToPath } from "node:url";
import type { FinishReason, LanguageModelUsage } from "ai";
import { DEFAULT_MAX_DIFF_CHARS } from "./config.js";
import type { ToolCallRecord } from "./tools.js";

/**
 * Upper bound on bytes read from stdin. A UTF-8 character takes at most four
 * bytes, so this never rejects a diff that `reviewDiff` would accept, and it
 * stops a huge pipe before it is buffered in full.
 */
const MAX_STDIN_BYTES = DEFAULT_MAX_DIFF_CHARS * 4;

/** `.env` in the repository root: this package lives in `tools/code-reviewer/`, two levels below it. */
const ROOT_ENV_FILE = fileURLToPath(new URL("../../.env", import.meta.url));

/**
 * Loads `.env` from the repository root into `process.env` when the file
 * exists (Node's `process.loadEnvFile`), whatever the current directory, since
 * `npm --prefix tools/code-reviewer run review` runs in the package; variables
 * already set in the shell win.
 */
export function loadEnv(path = ROOT_ENV_FILE): void {
  try {
    process.loadEnvFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/**
 * Returns `text` without its trailing `\n` characters. A loop, not `/\n+$/`,
 * which backtracks quadratically over a long run of newlines inside the text.
 */
export function trimTrailingNewlines(text: string): string {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
  return text.slice(0, end);
}

/** What `readDiff` read: the diff, or why there is none. */
export type ReadDiffResult = { diff: string } | { error: "empty" | "too-large" };

/**
 * Reads the diff piped on stdin. Returns `{ error: "empty" }` when stdin is a
 * terminal or the piped input is empty or whitespace only, and
 * `{ error: "too-large" }` when it is longer than `maxBytes`; either prints an
 * error on stderr. Only trailing newlines are stripped, so the diff's own
 * whitespace (e.g. a blank context line) is kept.
 */
export async function readDiff(maxBytes = MAX_STDIN_BYTES): Promise<ReadDiffResult> {
  if (!process.stdin.isTTY) {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of process.stdin as AsyncIterable<Buffer | string>) {
      // Chunks are strings if anyone has called `setEncoding` on stdin.
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxBytes) {
        console.error(`error: diff too large (over ${maxBytes} bytes on stdin)`);
        return { error: "too-large" };
      }
      chunks.push(buffer);
    }
    const piped = Buffer.concat(chunks).toString("utf8");
    if (piped.trim()) return { diff: `${trimTrailingNewlines(piped)}\n` };
  }
  console.error("error: no diff on stdin (usage: git diff | npm run --silent review)");
  return { error: "empty" };
}

/**
 * The run fields the usage line reports, as `ReviewRun` and `ReviewRunError`
 * carry them (declared here, not picked from `ReviewRun`: `agent.ts` reaches
 * this module through `prompts/reviewer.ts`, so importing it back would be a
 * cycle); a failed run may lack a finish reason.
 */
export interface UsageLineRun {
  model: string;
  usage: LanguageModelUsage;
  /** `null` when no step reported a cost. */
  costUsd: number | null;
  toolCalls: readonly ToolCallRecord[];
  finishReason?: FinishReason | undefined;
}

/**
 * One stderr line with the model, finish reason, token counts and cost of a
 * run, as the CLI prints it; a value the provider did not
 * report is printed as `unknown`.
 */
export function formatUsageLine({
  model,
  finishReason,
  usage,
  costUsd,
  toolCalls,
}: UsageLineRun): string {
  return [
    `model=${model}`,
    `finishReason=${finishReason ?? "unknown"}`,
    `input_tokens=${usage.inputTokens ?? "unknown"}`,
    `output_tokens=${usage.outputTokens ?? "unknown"}`,
    `total_tokens=${usage.totalTokens ?? "unknown"}`,
    // `null` means no step reported a cost, which is not the same as free.
    `cost_usd=${costUsd ?? "unknown"}`,
    `tool_calls=${toolCalls.length}`,
  ].join(" ");
}
