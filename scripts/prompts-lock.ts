/**
 * Writes `src/prompts/prompts.lock.json` from the versioned prompts: the id, version and SHA-256
 * of each prompt text. Run with `npm run prompts:lock` after raising a prompt version. Exit code 1
 * when a text changed with the same version, when a version is lower than in the file, or on any
 * error; the file then stays as it was.
 */
import { readFile, writeFile } from "node:fs/promises";
import { ALL_PROMPTS } from "../evals/judge-prompt.js";
import { buildPromptLock, type PromptLockEntry, parsePromptLock } from "../src/prompts/registry.js";

const LOCK_FILE = new URL("../src/prompts/prompts.lock.json", import.meta.url);

/** The lock file as it is now; a missing file is an empty lock (the first write). */
async function readLock(): Promise<Record<string, PromptLockEntry>> {
  let text: string;
  try {
    text = await readFile(LOCK_FILE, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return {};
    throw error;
  }
  return parsePromptLock(text);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const result = buildPromptLock(ALL_PROMPTS, await readLock());
    if (!result.ok) {
      process.stderr.write(`${result.errors.join("\n")}\n`);
      process.exitCode = 1;
      return;
    }
    await writeFile(LOCK_FILE, result.content, "utf8");
    process.stdout.write(`wrote prompts.lock.json: ${ALL_PROMPTS.length} prompts\n`);
  } catch (error) {
    process.stderr.write(`${describeError(error)}\n`);
    process.exitCode = 1;
  }
}

await main();
