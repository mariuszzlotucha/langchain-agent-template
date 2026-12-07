import { createHash } from "node:crypto";
import { SUPPORT_SYSTEM_PROMPT } from "../agents/support/support.prompt.js";
import type { Env } from "../config/env.js";
import { TRIAGE_CLASSIFY_PROMPT, TRIAGE_DRAFT_PROMPT } from "../graphs/ticket-triage/prompts.js";
import { MULTI_QUERY_PROMPT } from "../retrieval/query-transforms.js";

/** A prompt with its id and version. The text stays in the module that sends it. */
export interface PromptDefinition {
  id: string;
  version: number;
  text: string;
}

/**
 * The production prompts. Raise `version` in the same change that edits the text, then run
 * `npm run prompts:lock`: `prompts.lock.json` and a unit test refuse a changed text with the
 * same version.
 */
export const PROMPTS: Readonly<{
  support: PromptDefinition;
  multiQuery: PromptDefinition;
  triageClassify: PromptDefinition;
  triageDraft: PromptDefinition;
}> = {
  support: { id: "support", version: 1, text: SUPPORT_SYSTEM_PROMPT },
  multiQuery: { id: "multi_query", version: 1, text: MULTI_QUERY_PROMPT },
  triageClassify: { id: "triage_classify", version: 1, text: TRIAGE_CLASSIFY_PROMPT },
  triageDraft: { id: "triage_draft", version: 1, text: TRIAGE_DRAFT_PROMPT },
};

/** The prompt as run metadata show it: `support@1`. */
export function promptTag(prompt: Pick<PromptDefinition, "id" | "version">): string {
  return `${prompt.id}@${prompt.version}`;
}

/** The versions one run works with; they go to the run metadata and the `prompt:` tag. */
export interface RunVersions {
  /** The model set in `MODEL`, not the one that answered (see `buildSupportRunConfig`). */
  model: string;
  /** Tags of every prompt that may run in the run, joined with commas: `support@1,multi_query@1`. */
  prompt: string;
  /** `INDEX_VERSION`: the configured index version, not the state of the index. */
  index: string;
}

function runVersions(
  env: Pick<Env, "MODEL" | "INDEX_VERSION">,
  prompts: readonly PromptDefinition[],
): RunVersions {
  return {
    model: env.MODEL,
    prompt: prompts.map(promptTag).join(","),
    index: env.INDEX_VERSION,
  };
}

/**
 * Versions of a support agent run. Multi-query is listed because the agent's search tool calls
 * the retriever that uses it; a run without a search gets the same value.
 */
export function supportRunVersions(env: Pick<Env, "MODEL" | "INDEX_VERSION">): RunVersions {
  return runVersions(env, [PROMPTS.support, PROMPTS.multiQuery]);
}

/**
 * Versions of a triage run. Multi-query is listed because the `draft_reply` node calls the
 * retriever that uses it; a run escalated by a rule gets the same value.
 */
export function triageRunVersions(env: Pick<Env, "MODEL" | "INDEX_VERSION">): RunVersions {
  return runVersions(env, [PROMPTS.triageClassify, PROMPTS.triageDraft, PROMPTS.multiQuery]);
}

/** One entry of `prompts.lock.json`, under the prompt id. */
export interface PromptLockEntry {
  version: number;
  sha256: string;
}

/** SHA-256 of the UTF-8 text, as hex. */
export function promptSha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** The entry of `id`; own keys only, so an id such as `constructor` has none. */
function lockEntry(
  lock: Readonly<Record<string, PromptLockEntry>>,
  id: string,
): PromptLockEntry | undefined {
  return Object.hasOwn(lock, id) ? lock[id] : undefined;
}

function changedTextMessage(prompt: PromptDefinition): string {
  return `${prompt.id}: tekst się zmienił, a wersja nadal ${prompt.version}. Podnieś wersję`;
}

/**
 * Differences between the prompts and the lock file; an empty list means they match.
 * Each prompt gets at most one message, checked in this order: no entry, a changed text with the
 * same version, another version than in the file (a lower one too). Messages follow the order of
 * `prompts`. Entries without a prompt come last, in the order of the file's keys.
 */
export function checkPromptLock(
  prompts: readonly PromptDefinition[],
  lock: Readonly<Record<string, PromptLockEntry>>,
): string[] {
  const messages: string[] = [];
  for (const prompt of prompts) {
    const entry = lockEntry(lock, prompt.id);
    if (entry === undefined) {
      messages.push(`${prompt.id}: brak wpisu w prompts.lock.json, uruchom npm run prompts:lock`);
    } else if (entry.version === prompt.version) {
      if (entry.sha256 !== promptSha256(prompt.text)) messages.push(changedTextMessage(prompt));
    } else {
      messages.push(
        `${prompt.id}: wersja ${prompt.version} różni się od ${entry.version} w prompts.lock.json, uruchom npm run prompts:lock`,
      );
    }
  }
  const ids = new Set(prompts.map((prompt) => prompt.id));
  for (const id of Object.keys(lock)) {
    if (!ids.has(id)) messages.push(`${id}: wpis w prompts.lock.json bez promptu`);
  }
  return messages;
}

/** The content of the new lock file, or the reasons why it must not be written. */
export type PromptLockResult = { ok: true; content: string } | { ok: false; errors: string[] };

/**
 * The lock file for `prompts`: keys sorted, 2 spaces of indent, a new line at the end. An entry
 * without a prompt is left out; an empty lock (`{}`) is the first write.
 * Refuses when a text changed with the same version, or when a version is lower than in the file:
 * a version only goes up, so a text never comes back under an old tag.
 */
export function buildPromptLock(
  prompts: readonly PromptDefinition[],
  lock: Readonly<Record<string, PromptLockEntry>>,
): PromptLockResult {
  const errors: string[] = [];
  const entries: [string, PromptLockEntry][] = [];
  for (const prompt of prompts) {
    const sha256 = promptSha256(prompt.text);
    const entry = lockEntry(lock, prompt.id);
    if (entry !== undefined && prompt.version < entry.version) {
      errors.push(
        `${prompt.id}: wersja ${prompt.version} jest niższa niż ${entry.version} w prompts.lock.json. Wersja może tylko rosnąć`,
      );
    } else if (entry !== undefined && prompt.version === entry.version && entry.sha256 !== sha256) {
      errors.push(changedTextMessage(prompt));
    }
    entries.push([prompt.id, { version: prompt.version, sha256 }]);
  }
  if (errors.length > 0) return { ok: false, errors };
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { ok: true, content: `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n` };
}
