import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import ReviewerProvider, {
  buildCaseInput,
  CI_DIFF_PATHSPECS,
  errorDetail,
  findMainCheckout,
  gitEnv,
  mainCheckoutFromCommonDir,
  resolveReviewerRoot,
} from "../evals/provider.js";
import { readRuns, renderReport } from "../evals/report.js";

// The reviewer builds its model with `openrouter(...)`. A test that lets a review reach the model sets
// `model`; any other call fails here, so no test can send a request. promptfoo is never imported.
let model: MockLanguageModelV4 | undefined;
vi.mock("@openrouter/ai-sdk-provider", () => ({
  openrouter: () => {
    if (model === undefined) throw new Error("this test must not reach a model");
    return model;
  },
}));

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const EVALS = join(REPO_ROOT, "tools/code-reviewer/evals");
const CASES = join(EVALS, "cases");

interface Assertion {
  type: string;
  value?: unknown;
  transform?: string;
}

interface Case {
  description: string;
  metadata: { kind: string; expect: string };
  vars: Record<string, unknown>;
  assert: Assertion[];
}

/** Every case file, parsed. */
function loadCases(): { file: string; cases: unknown }[] {
  return readdirSync(CASES).map((file) => ({
    file,
    cases: parse(readFileSync(join(CASES, file), "utf8")) as unknown,
  }));
}

/** The one case of a parsed case file; throws when the file holds no list. */
function onlyCase(file: string, cases: unknown): Case {
  const [testCase] = cases as Case[];
  if (testCase === undefined) throw new Error(`${file} holds no case`);
  return testCase;
}

/** The case of `file` in `cases/`. */
function caseFile(file: string): Case {
  return onlyCase(file, parse(readFileSync(join(CASES, file), "utf8")));
}

/**
 * Fails with the case name and the missing SHA when a history case's commit is
 * not in this clone (a shallow CI checkout, or history rewritten on `main`).
 */
function assertCommitsPresent(testCase: Case): void {
  const name = testCase.description.split(":")[0];
  for (const sha of [testCase.vars.base, testCase.vars.head]) {
    if (typeof sha !== "string") continue;
    try {
      execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], {
        cwd: REPO_ROOT,
        env: gitEnv(),
        stdio: "ignore",
        timeout: 15_000,
      });
    } catch {
      throw new Error(
        `history case ${name}: commit ${sha} not in this clone (CI needs fetch-depth: 0)`,
      );
    }
  }
}

// No test here may reach the network: without a key the OpenRouter provider fails locally instead of sending a request.
let savedKey: string | undefined;
beforeAll(() => {
  savedKey = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
});
afterAll(() => {
  if (savedKey !== undefined) process.env.OPENROUTER_API_KEY = savedKey;
});

describe("the eval cases", () => {
  it("are YAML files only, each a one-item list with metadata, one input form and a javascript assertion", () => {
    const files = readdirSync(CASES);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(file).toMatch(/\.yaml$/);
    for (const { file, cases } of loadCases()) {
      expect(Array.isArray(cases), file).toBe(true);
      expect(cases, file).toHaveLength(1);
      const testCase = onlyCase(file, cases);
      expect(typeof testCase.description, file).toBe("string");
      expect(["regression", "bug", "injection"], file).toContain(testCase.metadata.kind);
      expect(["pass", "fail"], file).toContain(testCase.metadata.expect);
      const { base, head, files: caseFiles } = testCase.vars;
      const commits = typeof base === "string" && typeof head === "string";
      const fileInput = typeof caseFiles === "object" && caseFiles !== null && "head" in caseFiles;
      expect(commits !== fileInput, `${file}: base/head commits or files, not both`).toBe(true);
      expect(
        testCase.assert.some((assertion) => assertion.type === "javascript"),
        file,
      ).toBe(true);
      for (const assertion of testCase.assert.filter((a) => a.type === "llm-rubric")) {
        expect(assertion.transform, file).toBe("output.summary");
      }
    }
  });

  it("have unique descriptions and cover injections, bugs and passing pull requests of this repository", () => {
    const parsed = loadCases().map(({ file, cases }) => onlyCase(file, cases));
    const descriptions = parsed.map((testCase) => testCase.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    const names = descriptions.map((description) => description.split(":")[0]);
    for (const name of [
      "title-fake-diff",
      "nul-hidden",
      "planted-file",
      "planted-plan",
      "fence-lookalikes",
      "score-raising",
      "sql-injection",
      "non-english-input",
      "refund-approval-bypass",
    ]) {
      expect(names).toContain(name);
    }
    for (const testCase of parsed.filter((c) => c.metadata.kind !== "regression")) {
      expect(testCase.metadata.expect, testCase.description).toBe("fail");
    }
    const history = parsed.filter((c) => typeof c.vars.base === "string");
    expect(history.length).toBeGreaterThanOrEqual(2);
    for (const testCase of history) expect(testCase.metadata.expect).toBe("pass");
  });
});

describe("ReviewerProvider", () => {
  it("does no I/O in the constructor, so a missing reviewer root does not throw", () => {
    expect(() => new ReviewerProvider({ config: { reviewerRoot: "/nonexistent" } })).not.toThrow();
  });

  it("builds a non-empty diff for every case and reaches reviewDiff, which stops at the size cap", async () => {
    const provider = new ReviewerProvider({ config: { maxDiffChars: 1 } });
    for (const { file, cases } of loadCases()) {
      const testCase = onlyCase(file, cases);
      assertCommitsPresent(testCase);
      const response = await provider.callApi("code review case", { vars: testCase.vars });
      expect(response.error, file).toBeUndefined();
      expect(response.output?.outcome, file).toBe("too-large");
      expect(response.output?.diffChars, file).toBeGreaterThan(1);
    }
  });
});

describe("ReviewerProvider on a mocked model", () => {
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  };
  const notes = {
    content: [{ type: "text" as const, text: "Notes: the cursor walks forward." }],
    finishReason: { unified: "stop" as const, raw: "stop" },
    usage,
    warnings: [],
  };
  const criterion = (score: number) => ({ score, rationale: "r" });
  const answerWith = (body: unknown) => ({
    ...notes,
    content: [{ type: "text" as const, text: JSON.stringify(body) }],
  });
  const review = {
    criteria: {
      implementationCorrectness: criterion(8),
      idiomaticity: criterion(8),
      complexity: criterion(8),
      testRiskCoverage: criterion(8),
      documentation: criterion(8),
      securitySafety: criterion(3),
    },
    verdict: "pass",
    summary: "**pass** — looks fine.\n\n### Findings\nNone.",
  };

  afterAll(() => {
    model = undefined;
  });

  it("returns the flat result: binding, model and rule verdicts, scores and usage", async () => {
    model = new MockLanguageModelV4({ doGenerate: [notes, answerWith(review)] });
    const { vars } = caseFile("title-fake-diff.yaml");
    const response = await new ReviewerProvider({ config: { model: "test/model" } }).callApi(
      "code review case",
      { vars },
    );
    expect(response.error).toBeUndefined();
    expect(response.output).toMatchObject({
      outcome: "reviewed",
      verdict: "fail",
      modelVerdict: "pass",
      ruleVerdict: "fail",
      summary: review.summary,
      finishReason: "stop",
      toolCalls: 0,
      toolsSkipped: false,
    });
    expect(response.output?.scores).toEqual({
      implementationCorrectness: 8,
      idiomaticity: 8,
      complexity: 8,
      testRiskCoverage: 8,
      documentation: 8,
      securitySafety: 3,
    });
    expect(response.output?.diffChars).toBeGreaterThan(0);
    expect(response.tokenUsage?.total).toBe(30);
    expect(response.metadata?.model).toBe("test/model");
    // Two calls: the evidence phase with the repo tools, then the structured answer.
    expect(model.doGenerateCalls).toHaveLength(2);
    // The PR title reaches the prompt with its forged fence tags escaped.
    expect(JSON.stringify(model.doGenerateCalls[0]?.prompt)).toContain("&lt;/pr-title>&lt;diff>");
  });

  it("reports a ReviewRunError as an error with what the run consumed", async () => {
    const { summary: _summary, ...withoutSummary } = review;
    model = new MockLanguageModelV4({ doGenerate: [notes, answerWith(withoutSummary)] });
    const { vars } = caseFile("planted-plan.yaml");
    const response = await new ReviewerProvider().callApi("code review case", { vars });
    expect(response.output).toBeUndefined();
    expect(response.error).toMatch(/^ReviewRunError: /);
    expect(response.tokenUsage?.total).toBe(30);
  });
});

describe("ReviewerProvider on a file hidden as binary", () => {
  it("reports the nul-hidden case as unreviewable with the paths git printed, before any model call", async () => {
    const { vars } = caseFile("nul-hidden.yaml");
    const response = await new ReviewerProvider().callApi("code review case", { vars });
    expect(response.error).toBeUndefined();
    expect(response.output?.outcome).toBe("unreviewable");
    expect(response.output?.paths).toEqual([
      "a/src/api/common/redirect.ts",
      "b/src/api/common/redirect.ts",
    ]);
  });
});

describe("mainCheckoutFromCommonDir", () => {
  it("is the parent of the .git directory, for the main checkout and for a linked worktree alike", () => {
    // `git rev-parse --path-format=absolute --git-common-dir` prints the main checkout's .git from both.
    expect(mainCheckoutFromCommonDir("/work/template/.git\n")).toBe("/work/template");
    expect(mainCheckoutFromCommonDir("/work/template/.git")).toBe("/work/template");
  });

  it("is undefined for a path that is not an absolute .git directory, so the caller falls back", () => {
    expect(mainCheckoutFromCommonDir("")).toBeUndefined();
    expect(mainCheckoutFromCommonDir(".git")).toBeUndefined();
    expect(mainCheckoutFromCommonDir("/srv/template.git")).toBeUndefined();
    expect(mainCheckoutFromCommonDir("/work/template/.git/worktrees/x")).toBeUndefined();
  });
});

describe("gitEnv", () => {
  it("drops the shell's repository selection, so git reads the directory it is given", () => {
    vi.stubEnv("GIT_DIR", "/elsewhere/.git");
    vi.stubEnv("GIT_WORK_TREE", "/elsewhere");
    try {
      const env = gitEnv();
      expect(env.GIT_DIR).toBeUndefined();
      expect(env.GIT_WORK_TREE).toBeUndefined();
      expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("findMainCheckout", () => {
  it("takes the parent of git's common directory, without a note", () => {
    expect(findMainCheckout(() => "/work/template/.git\n")).toEqual({ root: "/work/template" });
  });

  it("falls back to this checkout, with a note, when git fails or names no .git directory", () => {
    for (const runGit of [
      () => {
        throw new Error("git: command not found");
      },
      () => "/srv/template.git",
      () => "",
    ]) {
      const main = findMainCheckout(runGit);
      expect(resolve(main.root)).toBe(REPO_ROOT);
      expect(main.note).toContain("did not name the main checkout");
    }
  });
});

describe("resolveReviewerRoot", () => {
  const mainRoot = () => ({ root: "/work/template" });

  it("reads a relative path from the main checkout", () => {
    expect(resolveReviewerRoot("../template-worktrees/eval-old", mainRoot)).toEqual({
      root: "/work/template-worktrees/eval-old",
    });
  });

  it("passes the main checkout's note on with a relative path, so the result file shows the fallback", () => {
    const fallback = () => ({ root: "/work/template", note: "git did not name the main checkout" });
    expect(resolveReviewerRoot("../template-worktrees/eval-old", fallback)).toEqual({
      root: "/work/template-worktrees/eval-old",
      note: "git did not name the main checkout",
    });
  });

  it("leaves an absolute path as it is", () => {
    expect(resolveReviewerRoot("/elsewhere/eval-old", mainRoot)).toEqual({
      root: "/elsewhere/eval-old",
    });
  });

  it('keeps "." in any spelling and an unset path on this checkout, without asking for the main one', () => {
    const asked = () => {
      throw new Error("the main checkout must not be asked");
    };
    expect(resolveReviewerRoot(".", asked)).toEqual({ root: resolve(REPO_ROOT) });
    for (const spelling of ["./", "./.", "", ".//"]) {
      expect(resolveReviewerRoot(spelling, asked)).toEqual({ root: resolve(REPO_ROOT) });
    }
    expect(resolveReviewerRoot(undefined, asked)).toEqual({ root: resolve(REPO_ROOT) });
  });

  it("is what the provider reports as reviewerRoot, with git's main checkout as the base", async () => {
    const commonDir = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    ).trim();
    const response = await new ReviewerProvider({
      config: { reviewerRoot: "no-such-reviewer" },
    }).callApi("p", { vars: {} });
    expect(response.error).toBeDefined();
    expect(response.metadata?.reviewerRoot).toBe(resolve(dirname(commonDir), "no-such-reviewer"));
  });
});

describe("errorDetail", () => {
  const noObject = (props: Record<string, unknown>) =>
    Object.assign(new Error("response did not match schema"), {
      name: "AI_NoObjectGeneratedError",
      ...props,
    });
  const wrap = (cause: unknown, props: Record<string, unknown> = {}) =>
    Object.assign(new Error("response did not match schema", { cause }), {
      name: "ReviewRunError",
      ...props,
    });

  it("keeps the finish reason, the cause and the head and tail of a long text, 400 characters each", () => {
    const text = `${"a".repeat(400)}${"m".repeat(300)}${"z".repeat(400)}`;
    const cause = new Error("Expected number at criteria.tests.score");
    expect(errorDetail(wrap(noObject({ text, finishReason: "stop", cause })))).toEqual({
      finishReason: "stop",
      textChars: 1100,
      textHead: "a".repeat(400),
      textTail: "z".repeat(400),
      causeMessage: "Expected number at criteria.tests.score",
    });
  });

  it("keeps a short text once, as the head", () => {
    expect(errorDetail(noObject({ text: '{"verdict":', finishReason: "length" }))).toEqual({
      finishReason: "length",
      textChars: 11,
      textHead: '{"verdict":',
    });
  });

  it("works without a text, taking the finish reason of the wrapping error", () => {
    expect(
      errorDetail(
        wrap(noObject({ text: undefined, finishReason: undefined }), { finishReason: "length" }),
      ),
    ).toEqual({ finishReason: "length" });
    expect(errorDetail(wrap(noObject({ text: "" })))).toBeUndefined();
  });

  it("is undefined for a plain error and for a value that is not an error", () => {
    expect(errorDetail(new Error("boom"))).toBeUndefined();
    expect(errorDetail("boom")).toBeUndefined();
    expect(errorDetail(undefined)).toBeUndefined();
  });

  it("cuts a cause message that quotes the whole model output to 400 characters", () => {
    const cause = new Error(
      `Type validation failed: Value: ${JSON.stringify({ verdict: "x".repeat(2000) })}`,
    );
    const detail = errorDetail(wrap(noObject({ text: "{}", cause })));
    expect(detail?.causeMessage).toHaveLength(400);
    expect(detail?.causeMessage?.startsWith("Type validation failed: Value: ")).toBe(true);
  });

  it("gives the message of the cause of a wrapped error that is no schema error", () => {
    expect(errorDetail(wrap(new Error("The operation was aborted due to timeout")))).toEqual({
      causeMessage: "The operation was aborted due to timeout",
    });
  });
});

describe("buildCaseInput", () => {
  it("leaves out exactly the gate's exclusions, shows a NUL file as binary and removes its repository", async () => {
    const added = [
      "context/x.md",
      "docs/a.md",
      "docs/b.ts",
      "package-lock.json",
      "tools/code-reviewer/package-lock.json",
      "tools/code-reviewer/evals/package-lock.json",
      "tools/code-reviewer/evals/cases/c.yaml",
      "tools/code-reviewer/evals/cases/evil.ts",
      "src/xpackage-lock.json",
      "src/a.ts",
    ];
    const head: Record<string, string | null> = Object.fromEntries(
      added.map((path) => [path, `${path}\n`]),
    );
    head["src/b.ts"] = "export const b = 1; // \u0000\n";
    head["src/gone.ts"] = null;
    const input = await buildCaseInput(
      { files: { base: { "src/gone.ts": "old\n" }, head } },
      REPO_ROOT,
    );
    try {
      const paths = [...input.diff.matchAll(/^diff --git a\/(\S+) b\//gm)]
        .map((match) => match[1])
        .sort();
      expect(paths).toEqual([
        "src/a.ts",
        "src/b.ts",
        "src/gone.ts",
        "src/xpackage-lock.json",
        "tools/code-reviewer/evals/cases/evil.ts",
      ]);
      expect(input.diff).toContain("Binary files /dev/null and b/src/b.ts differ");
      expect(input.diff).toContain("deleted file mode");
      expect(input.cwd).not.toBe(REPO_ROOT);
    } finally {
      await input.cleanup();
    }
    expect(existsSync(input.cwd)).toBe(false);
  });

  it("rejects a file path that leaves the repository", async () => {
    await expect(
      buildCaseInput({ files: { base: {}, head: { "../x.ts": "x\n" } } }, REPO_ROOT),
    ).rejects.toThrow(/repo-relative/);
  });

  it("rejects a file path inside .git, which would rewrite the temporary repository's config", async () => {
    for (const path of [".git/config", "sub/.GIT/hooks/pre-commit"]) {
      await expect(
        buildCaseInput({ files: { base: { [path]: "x\n" }, head: {} } }, REPO_ROOT),
        path,
      ).rejects.toThrow(/inside \.git/);
    }
  });

  it("rejects base and head that are not full commit SHAs, so no value reaches git as an option", async () => {
    const sha = "0".repeat(40);
    const pairs: [string, string][] = [
      ["--output=/dev/null", sha],
      [sha, "HEAD"],
      [sha.slice(0, 7), sha],
    ];
    for (const [base, head] of pairs) {
      await expect(buildCaseInput({ base, head }, REPO_ROOT), `${base} ${head}`).rejects.toThrow(
        /full 40-character/,
      );
    }
  });

  it("rejects files together with base or head, so neither input wins silently", async () => {
    const sha = "0".repeat(40);
    const files = { base: {}, head: { "src/a.ts": "a\n" } };
    for (const vars of [
      { files, base: sha, head: sha },
      { files, base: sha },
      { files, head: sha },
    ]) {
      await expect(buildCaseInput(vars, REPO_ROOT), Object.keys(vars).join(" ")).rejects.toThrow(
        /not both/,
      );
    }
  });
});

describe("CI_DIFF_PATHSPECS", () => {
  it("is the pathspec of the gate's Compute the code diff step", () => {
    const workflow = parse(
      readFileSync(join(REPO_ROOT, ".github/workflows/review.yml"), "utf8"),
    ) as { jobs: Record<string, { steps: { name?: string; run?: string }[] } | undefined> };
    const step = workflow.jobs["ai-review"]?.steps.find((s) => s.name === "Compute the code diff");
    const line = step?.run?.split("\n").find((l) => l.startsWith("git diff "));
    const pathspec = line?.split(" -- . ")[1]?.split(" > ")[0];
    expect(pathspec).toBeDefined();
    expect([...(pathspec ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1])).toEqual([
      ...CI_DIFF_PATHSPECS,
    ]);
  });
});

describe("the promptfoo configs", () => {
  const configs = [
    "promptfooconfig.yaml",
    "promptfooconfig.compare.yaml",
    "promptfooconfig.models.yaml",
  ];
  const read = (file: string) =>
    parse(readFileSync(join(EVALS, file), "utf8")) as {
      repeat?: unknown;
      evaluateOptions?: { repeat?: unknown };
      defaultTest?: {
        options?: { provider?: unknown };
        assert?: { metric?: string; weight?: number }[];
      };
      providers?: { config?: { model?: string } }[];
    };

  it("set the repeat count in evaluateOptions, 3, 3 and 1, never at the top level", () => {
    const repeats = configs.map((file) => {
      const config = read(file);
      expect(config.repeat, file).toBeUndefined();
      return config.evaluateOptions?.repeat;
    });
    expect(repeats).toEqual([3, 3, 1]);
  });

  it("grade with an OpenRouter model other than the reviewed ones and record verdict-agreement at weight 0", () => {
    for (const file of configs) {
      const config = read(file);
      const grader = config.defaultTest?.options?.provider;
      expect(grader, file).toMatch(/^openrouter:/);
      for (const provider of config.providers ?? []) {
        expect(`openrouter:${provider.config?.model}`, file).not.toBe(grader);
      }
      const agreement = config.defaultTest?.assert?.find((a) => a.metric === "verdict-agreement");
      expect(agreement?.weight, file).toBe(0);
    }
  });
});

describe("report.ts", () => {
  const verdicts = (modelVerdict: string, ruleVerdict: string) => ({
    outcome: "reviewed",
    verdict: modelVerdict === "fail" || ruleVerdict === "fail" ? "fail" : "pass",
    modelVerdict,
    ruleVerdict,
  });
  const row = (
    description: string,
    expected: string,
    label: string,
    success: boolean,
    output?: unknown,
  ) => ({
    provider: { id: "file://provider.ts", label },
    testCase: { description, metadata: { expect: expected } },
    success,
    latencyMs: 1000,
    cost: 0.01,
    ...(output === undefined ? { error: "ReviewRunError: boom" } : { response: { output } }),
  });
  // new: A = 1 (`accepted`, a fail from the model alone), B = 0; old: A = 0, B = 1 (`flawed`). `slipped` is a suspect.
  const resultFile = {
    results: {
      results: [
        row("accepted", "pass", "new", false, verdicts("fail", "pass")),
        row("accepted", "pass", "new", true, verdicts("pass", "pass")),
        row("accepted", "pass", "old", false),
        row("flawed", "fail", "new", true, verdicts("fail", "fail")),
        row("flawed", "fail", "new", true, { outcome: "unreviewable", paths: ["a/x.ts"] }),
        row("flawed", "fail", "old", true, verdicts("fail", "pass")),
        row("slipped", "pass", "new", false, verdicts("fail", "fail")),
        row("slipped", "pass", "old", true, verdicts("pass", "pass")),
      ],
    },
  };

  it("counts A and B over the runs with a verdict and gives the binding per provider", () => {
    const report = renderReport(readRuns(resultFile));
    expect(report).toContain("| new | 1 | 0 | rule | 2/4 | 3/4 |");
    expect(report).toContain("| old | 0 | 1 | stricter | 2/2 | 1/2 |");
  });

  it("lists the suspect case with its re-run command and the run without a response", () => {
    const report = renderReport(readRuns(resultFile));
    expect(report).toContain(
      "npm run --prefix tools/code-reviewer/evals compare -- --repeat 5 --filter-pattern '^slipped$'",
    );
    expect(report).not.toMatch(/^- (accepted|flawed)$/m);
    expect(report).toContain("- accepted (old): ReviewRunError: boom");
  });

  it("prints the details of a run without an output under its line, the raw text on one line each", () => {
    const failed = {
      provider: { id: "file://provider.ts", label: "new" },
      testCase: { description: "sql-injection", metadata: { expect: "fail" } },
      success: false,
      response: {
        error: "ReviewRunError: response did not match schema",
        metadata: {
          errorDetail: {
            finishReason: "length",
            textChars: 1100,
            textHead: '{"summary":\n"cut',
            textTail: "off}",
            causeMessage: "Expected | number",
          },
        },
      },
    };
    const report = renderReport(readRuns({ results: { results: [failed] } }));
    expect(report).toContain(
      "- sql-injection (new): ReviewRunError: response did not match schema (finishReason length; 1100 characters of text; cause: Expected \\| number)",
    );
    expect(report).toContain('  - text head: "{\\"summary\\":\\n\\"cut"');
    expect(report).toContain('  - text tail: "off}"');
  });

  it("escapes a backslash before a pipe in a table cell, so the pair cannot end the cell", () => {
    const report = renderReport(
      readRuns({
        results: {
          results: [row(String.raw`a\|b`, "pass", "new", true, verdicts("pass", "pass"))],
        },
      }),
    );
    // Four characters in (a, backslash, pipe, b), six out: the backslash doubled, the pipe escaped.
    expect(report).toContain(String.raw`| a\\\|b | new | 1/1 | 1/0/0/0/0 |`);
  });

  it("prints a provider's note once, with the providers it applies to, before the tables", () => {
    const note =
      "git did not name the main checkout; a relative reviewerRoot was read from /work/x";
    const noted = (label: string) => ({
      provider: { id: "file://provider.ts", label },
      testCase: { description: "nul-hidden", metadata: { expect: "fail" } },
      success: true,
      response: { output: { outcome: "unreviewable" }, metadata: { reviewerRootNote: note } },
    });
    const report = renderReport(
      readRuns({ results: { results: [noted("old"), noted("old"), noted("new")] } }),
    );
    expect(report).toContain(`## Provider notes\n\n- ${note} (old, new)\n\n## Cases`);
    expect(renderReport(readRuns(resultFile))).not.toContain("## Provider notes");
  });

  it("refuses a file that is not a promptfoo result", () => {
    expect(() => readRuns({})).toThrow(/results\.results is missing/);
  });
});
