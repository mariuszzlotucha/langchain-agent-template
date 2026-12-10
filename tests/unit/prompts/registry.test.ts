import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { JUDGE_PROMPT } from "../../../evals/evaluators/groundedness.js";
import { ALL_PROMPTS, JUDGE_PROMPT_DEFINITION } from "../../../evals/judge-prompt.js";
import {
  CANARY_LINE_TEMPLATE,
  SUPPORT_SYSTEM_PROMPT,
} from "../../../src/agents/support/support.prompt.js";
import {
  buildClassifyMessages,
  buildDraftMessages,
} from "../../../src/graphs/ticket-triage/prompts.js";
import {
  buildPromptLock,
  checkPromptLock,
  PROMPTS,
  type PromptDefinition,
  type PromptLockEntry,
  parsePromptLock,
  promptSha256,
  promptTag,
  supportRunVersions,
  triageRunVersions,
} from "../../../src/prompts/registry.js";
import { MULTI_QUERY_PROMPT } from "../../../src/retrieval/query-transforms.js";
import { testEnv } from "../../support/test-env.js";

const LOCK_FILE = new URL("../../../src/prompts/prompts.lock.json", import.meta.url);

type Lock = Record<string, PromptLockEntry>;

async function readLockFile(): Promise<Lock> {
  return parsePromptLock(await readFile(LOCK_FILE, "utf8"));
}

function prompt(id: string, version: number, text: string): PromptDefinition {
  return { id, version, text };
}

/** The lock entry a prompt with this version and text has. */
function entry(version: number, text: string): PromptLockEntry {
  return { version, sha256: promptSha256(text) };
}

/** The new lock file content; fails the test when `buildPromptLock` refuses. */
function contentOf(result: ReturnType<typeof buildPromptLock>): string {
  if (!result.ok) throw new Error(`buildPromptLock refused: ${result.errors.join("; ")}`);
  return result.content;
}

describe("prompts.lock.json", () => {
  it("matches the prompts of the repository", async () => {
    expect(checkPromptLock(ALL_PROMPTS, await readLockFile())).toEqual([]);
  });

  it("has exactly the five prompts", async () => {
    expect(Object.keys(await readLockFile())).toEqual([
      "groundedness_judge",
      "multi_query",
      "support",
      "triage_classify",
      "triage_draft",
    ]);
  });
});

describe("PROMPTS", () => {
  it("has the four production prompts, support in version 2 and the rest in version 1", () => {
    expect(PROMPTS).toMatchObject({
      support: { id: "support", version: 2 },
      multiQuery: { id: "multi_query", version: 1 },
      triageClassify: { id: "triage_classify", version: 1 },
      triageDraft: { id: "triage_draft", version: 1 },
    });
  });

  it("uses the support system prompt and the canary line template as the support text", () => {
    expect(PROMPTS.support.text).toBe(`${SUPPORT_SYSTEM_PROMPT}\n${CANARY_LINE_TEMPLATE}`);
    expect(PROMPTS.support.text).toContain(CANARY_LINE_TEMPLATE);
  });

  it("holds the texts the application sends, not copies of them", () => {
    const ticket = { id: "T-1001", subject: "Zwrot" };
    expect(PROMPTS.multiQuery.text).toBe(MULTI_QUERY_PROMPT);
    expect(PROMPTS.triageClassify.text).toBe(buildClassifyMessages(ticket)[0]?.content);
    expect(PROMPTS.triageDraft.text).toBe(buildDraftMessages(ticket, [])[0]?.content);
    expect(JUDGE_PROMPT_DEFINITION.text).toBe(JUDGE_PROMPT);
  });
});

describe("JUDGE_PROMPT_DEFINITION", () => {
  it("is the groundedness judge in version 1", () => {
    expect(JUDGE_PROMPT_DEFINITION).toMatchObject({ id: "groundedness_judge", version: 1 });
  });
});

describe("ALL_PROMPTS", () => {
  it("has unique ids", () => {
    const ids = ALL_PROMPTS.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("promptTag", () => {
  it("joins the id and the version with @", () => {
    expect(promptTag({ id: "support", version: 1 })).toBe("support@1");
  });
});

describe("supportRunVersions", () => {
  it("gives the model, the support and multi-query prompts and the index of the test env", () => {
    expect(supportRunVersions(testEnv())).toEqual({
      model: "openai:gpt-4.1-mini",
      prompt: "support@2,multi_query@1",
      index: "v1",
    });
  });

  it("takes the model from MODEL and the index from INDEX_VERSION", () => {
    const env = testEnv({ MODEL: "anthropic:claude-sonnet-4-5", INDEX_VERSION: "v2" });
    expect(supportRunVersions(env)).toEqual({
      model: "anthropic:claude-sonnet-4-5",
      prompt: "support@2,multi_query@1",
      index: "v2",
    });
  });
});

describe("triageRunVersions", () => {
  it("gives the model, both triage prompts with multi-query and the index of the test env", () => {
    expect(triageRunVersions(testEnv())).toEqual({
      model: "openai:gpt-4.1-mini",
      prompt: "triage_classify@1,triage_draft@1,multi_query@1",
      index: "v1",
    });
  });

  it("takes the model from MODEL and the index from INDEX_VERSION", () => {
    const env = testEnv({ MODEL: "anthropic:claude-sonnet-4-5", INDEX_VERSION: "v2" });
    expect(triageRunVersions(env)).toEqual({
      model: "anthropic:claude-sonnet-4-5",
      prompt: "triage_classify@1,triage_draft@1,multi_query@1",
      index: "v2",
    });
  });
});

describe("promptSha256", () => {
  it("gives the SHA-256 of the text as hex", () => {
    expect(promptSha256("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("parsePromptLock", () => {
  it("gives the entries of a well-formed lock", () => {
    const lock = { alpha: entry(2, "Alpha text.") };
    expect(parsePromptLock(JSON.stringify(lock))).toEqual(lock);
  });

  it("names the file when the text is not JSON", () => {
    expect(() => parsePromptLock("{ not json")).toThrow(/^prompts\.lock\.json: niepoprawny JSON/);
  });

  it.each([
    ["a version that is not a positive integer", { alpha: { ...entry(1, "x"), version: 0 } }],
    ["a hash that is not SHA-256 in hex", { alpha: { version: 1, sha256: "ABC" } }],
    ["an entry without a hash", { alpha: { version: 1 } }],
    ["an entry with another key", { alpha: { ...entry(1, "x"), text: "x" } }],
    ["a list instead of an object", [entry(1, "x")]],
  ])("refuses %s and names the file", (_case, value) => {
    expect(() => parsePromptLock(JSON.stringify(value))).toThrow(/^prompts\.lock\.json: /);
  });
});

describe("checkPromptLock", () => {
  it("gives no messages when every prompt matches its entry", () => {
    const prompts = [prompt("alpha", 1, "Alpha text."), prompt("beta", 3, "Beta text.")];
    const lock = { alpha: entry(1, "Alpha text."), beta: entry(3, "Beta text.") };
    expect(checkPromptLock(prompts, lock)).toEqual([]);
  });

  it("reports a prompt without an entry", () => {
    expect(checkPromptLock([prompt("alpha", 1, "Alpha text.")], {})).toEqual([
      "alpha: brak wpisu w prompts.lock.json, uruchom npm run prompts:lock",
    ]);
  });

  it("reports a changed text with the same version", () => {
    const lock = { alpha: entry(2, "Alpha text.") };
    expect(checkPromptLock([prompt("alpha", 2, "Alpha text, changed.")], lock)).toEqual([
      "alpha: tekst się zmienił, a wersja nadal 2. Podnieś wersję",
    ]);
  });

  it("reports a version higher than in the file, with the text changed", () => {
    const lock = { alpha: entry(1, "Alpha text.") };
    expect(checkPromptLock([prompt("alpha", 2, "Alpha text, changed.")], lock)).toEqual([
      "alpha: wersja 2 różni się od 1 w prompts.lock.json, uruchom npm run prompts:lock",
    ]);
  });

  it("reports a version higher than in the file, with the same text", () => {
    const lock = { alpha: entry(1, "Alpha text.") };
    expect(checkPromptLock([prompt("alpha", 2, "Alpha text.")], lock)).toEqual([
      "alpha: wersja 2 różni się od 1 w prompts.lock.json, uruchom npm run prompts:lock",
    ]);
  });

  it("reports a version lower than in the file as a different version", () => {
    const lock = { alpha: entry(2, "Alpha text.") };
    expect(checkPromptLock([prompt("alpha", 1, "Alpha text, older.")], lock)).toEqual([
      "alpha: wersja 1 różni się od 2 w prompts.lock.json, uruchom npm run prompts:lock",
    ]);
  });

  it("reports an entry without a prompt", () => {
    const lock = { alpha: entry(1, "Alpha text."), gone: entry(1, "Gone text.") };
    expect(checkPromptLock([prompt("alpha", 1, "Alpha text.")], lock)).toEqual([
      "gone: wpis w prompts.lock.json bez promptu",
    ]);
  });

  it("reads own keys of the lock only: an id such as constructor has no entry", () => {
    expect(checkPromptLock([prompt("constructor", 1, "Text.")], {})).toEqual([
      "constructor: brak wpisu w prompts.lock.json, uruchom npm run prompts:lock",
    ]);
  });

  it("gives one message per prompt in the order of the prompts, then entries without a prompt in file order", () => {
    const prompts = [
      prompt("bumped", 2, "Bumped text."),
      prompt("fine", 1, "Fine text."),
      prompt("changed", 1, "Changed text, edited."),
      prompt("missing", 1, "Missing text."),
    ];
    const lock = {
      orphan_z: entry(1, "Orphan z."),
      bumped: entry(1, "Bumped text."),
      fine: entry(1, "Fine text."),
      orphan_a: entry(4, "Orphan a."),
      changed: entry(1, "Changed text."),
    };
    expect(checkPromptLock(prompts, lock)).toEqual([
      "bumped: wersja 2 różni się od 1 w prompts.lock.json, uruchom npm run prompts:lock",
      "changed: tekst się zmienił, a wersja nadal 1. Podnieś wersję",
      "missing: brak wpisu w prompts.lock.json, uruchom npm run prompts:lock",
      "orphan_z: wpis w prompts.lock.json bez promptu",
      "orphan_a: wpis w prompts.lock.json bez promptu",
    ]);
  });
});

describe("buildPromptLock", () => {
  it("refuses a changed text with the same version", () => {
    const lock = { alpha: entry(1, "Alpha text.") };
    expect(buildPromptLock([prompt("alpha", 1, "Alpha text, changed.")], lock)).toEqual({
      ok: false,
      errors: ["alpha: tekst się zmienił, a wersja nadal 1. Podnieś wersję"],
    });
  });

  it("refuses a version lower than in the file", () => {
    const lock = { alpha: entry(2, "Alpha text.") };
    expect(buildPromptLock([prompt("alpha", 1, "Alpha text, older.")], lock)).toEqual({
      ok: false,
      errors: ["alpha: wersja 1 jest niższa niż 2 w prompts.lock.json. Wersja może tylko rosnąć"],
    });
  });

  it("reads own keys of the lock only: an inherited entry does not refuse the write", () => {
    const lock: Lock = Object.create({ alpha: entry(2, "Alpha text.") });
    const written = parsePromptLock(
      contentOf(buildPromptLock([prompt("alpha", 1, "Alpha text, older.")], lock)),
    );
    expect(written).toEqual({ alpha: entry(1, "Alpha text, older.") });
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses version %s: not a positive integer", (version) => {
    expect(buildPromptLock([prompt("alpha", version, "Alpha text.")], {})).toEqual({
      ok: false,
      errors: [`alpha: wersja ${version} nie jest dodatnią liczbą całkowitą`],
    });
  });

  it("refuses an id that repeats", () => {
    const prompts = [prompt("alpha", 1, "Alpha text."), prompt("alpha", 2, "Other text.")];
    expect(buildPromptLock(prompts, {})).toEqual({
      ok: false,
      errors: ["alpha: id powtarza się w rejestrze"],
    });
  });

  it("writes five entries for the repository prompts and an empty lock", () => {
    const written = parsePromptLock(contentOf(buildPromptLock(ALL_PROMPTS, {})));
    expect(Object.keys(written)).toHaveLength(5);
    expect(written).toEqual(
      Object.fromEntries(
        ALL_PROMPTS.map(({ id, version, text }) => [id, { version, sha256: promptSha256(text) }]),
      ),
    );
  });

  it("leaves out an entry without a prompt", () => {
    const lock = { alpha: entry(1, "Alpha text."), gone: entry(1, "Gone text.") };
    const written = parsePromptLock(
      contentOf(buildPromptLock([prompt("alpha", 1, "Alpha text.")], lock)),
    );
    expect(written).toEqual({ alpha: entry(1, "Alpha text.") });
  });

  it("sorts the keys, indents with 2 spaces and ends with a new line", () => {
    const prompts = [
      prompt("gamma", 1, "Gamma text."),
      prompt("alpha", 2, "Alpha text."),
      prompt("beta", 1, "Beta text."),
    ];
    const content = contentOf(buildPromptLock(prompts, {}));
    const written: unknown = JSON.parse(content);
    expect(content).toBe(`${JSON.stringify(written, null, 2)}\n`);
    expect(Object.keys(parsePromptLock(content))).toEqual(["alpha", "beta", "gamma"]);
    expect(written).toEqual({
      alpha: entry(2, "Alpha text."),
      beta: entry(1, "Beta text."),
      gamma: entry(1, "Gamma text."),
    });
  });

  it("gives the same content when the lock is its own result", () => {
    const first = contentOf(buildPromptLock(ALL_PROMPTS, {}));
    expect(contentOf(buildPromptLock(ALL_PROMPTS, parsePromptLock(first)))).toBe(first);
  });

  it("accepts a raised version with a changed text and writes the new hash", () => {
    const lock = { alpha: entry(1, "Alpha text."), beta: entry(1, "Beta text.") };
    const prompts = [prompt("alpha", 2, "Alpha text, changed."), prompt("beta", 1, "Beta text.")];
    const result = buildPromptLock(prompts, lock);
    expect(result.ok).toBe(true);
    expect(parsePromptLock(contentOf(result))).toEqual({
      alpha: { version: 2, sha256: promptSha256("Alpha text, changed.") },
      beta: entry(1, "Beta text."),
    });
  });
});
