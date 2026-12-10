import { createHash } from "node:crypto";
import { z } from "zod";
import { CANARY_LINE_TEMPLATE, SUPPORT_SYSTEM_PROMPT } from "../agents/support/support.prompt.js";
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
  // The template, not a canary: the text the agent gets is `buildSystemPrompt` with the core's canary.
  support: {
    id: "support",
    version: 2,
    text: `${SUPPORT_SYSTEM_PROMPT}\n${CANARY_LINE_TEMPLATE}`,
  },
  multiQuery: { id: "multi_query", version: 1, text: MULTI_QUERY_PROMPT },
  triageClassify: { id: "triage_classify", version: 1, text: TRIAGE_CLASSIFY_PROMPT },
  triageDraft: { id: "triage_draft", version: 1, text: TRIAGE_DRAFT_PROMPT },
};

/** The prompt as run metadata show it: `support@1`. */
export function promptTag(prompt: Pick<PromptDefinition, "id" | "version">): string {
  return `${prompt.id}@${prompt.version}`;
}

/**
 * The versions one run works with; they go to the run metadata and the `prompt:` tag.
 * The three values reach LangSmith unmasked: the tag does not pass through the trace anonymizer
 * and the metadata keys are in `METADATA_ID_KEYS` (`src/observability/langsmith.ts`). Fill them
 * from the configuration and from constants only, never from a request.
 */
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

const PromptLockSchema = z.record(
  z.string(),
  z.strictObject({
    version: z.number().int().positive(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
);

/**
 * The lock from the text of `prompts.lock.json`. Throws an error that names the file when the
 * text is not JSON or an entry is not `{ version, sha256 }` with a positive integer version and
 * a SHA-256 in hex.
 */
export function parsePromptLock(text: string): Record<string, PromptLockEntry> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown error";
    throw new Error(`prompts.lock.json: niepoprawny JSON (${reason})`);
  }
  const parsed = PromptLockSchema.safeParse(value);
  if (!parsed.success) throw new Error(`prompts.lock.json: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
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
 * Why `prompt` must not go to the lock file, or `undefined` when it may. `seen` holds the ids of
 * the prompts before it.
 */
function lockRefusal(
  prompt: PromptDefinition,
  entry: PromptLockEntry | undefined,
  sha256: string,
  seen: ReadonlySet<string>,
): string | undefined {
  if (seen.has(prompt.id)) return `${prompt.id}: id powtarza się w rejestrze`;
  if (!Number.isInteger(prompt.version) || prompt.version < 1) {
    return `${prompt.id}: wersja ${prompt.version} nie jest dodatnią liczbą całkowitą`;
  }
  if (entry === undefined) return undefined;
  if (prompt.version < entry.version) {
    return `${prompt.id}: wersja ${prompt.version} jest niższa niż ${entry.version} w prompts.lock.json. Wersja może tylko rosnąć`;
  }
  if (prompt.version === entry.version && entry.sha256 !== sha256)
    return changedTextMessage(prompt);
  return undefined;
}

/**
 * The lock file for `prompts`: keys sorted, 2 spaces of indent, a new line at the end. An entry
 * without a prompt is left out; an empty lock (`{}`) is the first write.
 * Refuses when a text changed with the same version, or when a version is lower than in the file:
 * a version only goes up, so a text does not come back under an old tag. This holds for the
 * entries in the file only: a deleted entry or a deleted file starts again as the first write, so
 * the lock guards against a forgotten version, not against a bypass.
 * Also refuses a version that is not a positive integer and an id that repeats: the file would
 * not parse (`parsePromptLock`) or would lose an entry.
 */
export function buildPromptLock(
  prompts: readonly PromptDefinition[],
  lock: Readonly<Record<string, PromptLockEntry>>,
): PromptLockResult {
  const errors: string[] = [];
  const entries: [string, PromptLockEntry][] = [];
  const seen = new Set<string>();
  for (const prompt of prompts) {
    const sha256 = promptSha256(prompt.text);
    const refusal = lockRefusal(prompt, lockEntry(lock, prompt.id), sha256, seen);
    if (refusal !== undefined) errors.push(refusal);
    seen.add(prompt.id);
    entries.push([prompt.id, { version: prompt.version, sha256 }]);
  }
  if (errors.length > 0) return { ok: false, errors };
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { ok: true, content: `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n` };
}
