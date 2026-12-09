import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { loadSteps, runStep } from "./helpers/workflow-steps.js";

// The invariants of the security gate (.github/workflows/security.yml) and the run: blocks of it that need
// neither git nor docker, executed under the stubs of tests/helpers/workflow-steps.ts. loadSteps returns the
// run: blocks only, so triggers, permissions, env, uses and with are read from the parsed file here.
const WORKFLOW = ".github/workflows/security.yml";
const CI_WORKFLOW = ".github/workflows/ci.yml";
const GITLEAKS_CONFIG = ".github/gitleaks.toml";
const RANGE_STEP = "Select the commit range";
const SELF_TEST_STEP = "Prove that the scanner detects a planted secret";
const SCAN_STEP = "Scan the commits for secrets";
const CODEQL_CONFIG = ".github/codeql/codeql-config.yml";
const SAST_ALLOWLIST = ".github/codeql/allowlist.json";
const GATE_STEP = "Gate on high-severity findings";

interface Step {
  name?: string;
  id?: string;
  if?: string;
  "continue-on-error"?: boolean;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
}

interface Job {
  if?: string;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  "timeout-minutes"?: number;
  steps?: Step[];
}

interface Workflow {
  name?: string;
  on: Record<string, Record<string, unknown> | null>;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  jobs: Record<string, Job>;
}

/** The absolute path of a file of the repository (two levels above this package). */
const repoPath = (file: string) => resolve(import.meta.dirname, "../../..", file);

const readRepoFile = (file: string) => readFileSync(repoPath(file), "utf8");

const workflow = parse(readRepoFile(WORKFLOW)) as Workflow;
const jobs = Object.entries(workflow.jobs);
const allSteps = jobs.flatMap(([, job]) => job.steps ?? []);

function jobById(id: string): Job {
  const job = workflow.jobs[id];
  if (job === undefined) throw new Error(`no job ${id} in ${WORKFLOW}`);
  return job;
}

function stepByName(job: Job, name: string): Step & { run: string } {
  const step = (job.steps ?? []).find((candidate) => candidate.name === name);
  if (step?.run === undefined) throw new Error(`no step with a run block named "${name}"`);
  return { ...step, run: step.run };
}

/** How many times `needle` occurs in `text`. */
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("security workflow", () => {
  it("runs on every pull request to main and every push to main, without path filters", () => {
    expect(workflow.name).toBe("Security");
    // A path filter would skip the whole workflow, and a required check that never reports blocks the PR.
    expect(workflow.on).toEqual({
      pull_request: { branches: ["main"] },
      push: { branches: ["main"] },
    });
    for (const trigger of Object.values(workflow.on)) {
      expect(trigger).not.toHaveProperty("paths");
      expect(trigger).not.toHaveProperty("paths-ignore");
    }
  });

  it("has no job-level if: a skipped job would satisfy the required check", () => {
    expect(jobs.length).toBeGreaterThan(0);
    for (const [id, job] of jobs) {
      expect(job.if, id).toBeUndefined();
      expect(job["timeout-minutes"], id).toBeTypeOf("number");
    }
  });

  it("grants contents: read only, and secret-scan does not raise it", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(jobById("secret-scan").permissions ?? { contents: "read" }).toEqual({
      contents: "read",
    });
  });

  it("pins every action to a full commit SHA", () => {
    const uses = allSteps.flatMap((step) => (step.uses === undefined ? [] : [step.uses]));
    expect(uses.length).toBeGreaterThan(0);
    for (const reference of uses) expect(reference).toMatch(/^[\w./-]+@[0-9a-f]{40}$/);
  });

  it("pins every container image by digest, in env and in run blocks", () => {
    const texts = [
      ...Object.values(workflow.env ?? {}),
      ...jobs.flatMap(([, job]) => Object.values(job.env ?? {})),
      ...allSteps.flatMap((step) => [...Object.values(step.env ?? {}), step.run ?? ""]),
    ];
    const images = texts.flatMap(
      (text) =>
        String(text).match(
          /\b(?:ghcr\.io|docker\.io|quay\.io|gcr\.io|registry\.k8s\.io|mcr\.microsoft\.com|public\.ecr\.aws)\/[^\s"']+/g,
        ) ?? [],
    );
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
    // An image named in a run block without a registry would slip past the pattern above, so every docker call
    // is a `docker run` of the pinned variable.
    for (const step of allSteps) {
      const run = step.run ?? "";
      expect(run, step.name).not.toMatch(/\bdocker\b(?! run\b)/);
      expect(count(run, "docker run"), step.name).toBe(count(run, '"$GITLEAKS_IMAGE"'));
    }
  });

  it("never interpolates an expression into a run block; values reach it through env", () => {
    for (const step of loadSteps(WORKFLOW)) {
      if (step.run !== undefined) expect(step.run, step.name ?? "(unnamed)").not.toContain("${{");
    }
  });

  it("names every step that has a run block, and no two alike", () => {
    // runStep takes the first step with a given name in the whole file.
    const names = loadSteps(WORKFLOW)
      .filter((step) => step.run !== undefined)
      .map((step) => step.name);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toBeTypeOf("string");
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("secret-scan job", () => {
  const job = jobById("secret-scan");
  const steps = job.steps ?? [];
  const flags = (job.env?.GITLEAKS_FLAGS ?? "").split(/\s+/);
  const selfTest = stepByName(job, SELF_TEST_STEP);
  const scan = stepByName(job, SCAN_STEP);

  it("checks out the full history without credentials, with the checkout that ci.yml pins", () => {
    const checkout = steps[0];
    expect(checkout?.uses).toMatch(/^actions\/checkout@/);
    expect(checkout?.with).toEqual({ "fetch-depth": 0, "persist-credentials": false });

    const ci = parse(readRepoFile(CI_WORKFLOW)) as Workflow;
    const pinnedByCi = new Set(
      Object.values(ci.jobs)
        .flatMap((ciJob) => ciJob.steps ?? [])
        .flatMap((step) => (step.uses?.startsWith("actions/checkout@") ? [step.uses] : [])),
    );
    expect([...pinnedByCi]).toEqual([checkout?.uses]);
  });

  it("runs Gitleaks with the config and the ignore file of .github/, without gitleaks:allow, redacted", () => {
    expect(flags).toContain("--config=/workspace/.github/gitleaks.toml");
    expect(flags).toContain("--gitleaks-ignore-path=/workspace/.github");
    expect(flags).toContain("--ignore-gitleaks-allow");
    expect(flags).toContain("--redact");
    expect(flags).toContain("--no-banner");
    // /workspace is the checkout, so the two paths above are .github/ of the repository.
    expect(readRepoFile(GITLEAKS_CONFIG)).toContain('id = "url-embedded-credentials"');
    for (const step of [selfTest, scan]) {
      expect(step.run, step.name).toContain('-v "$GITHUB_WORKSPACE:/workspace:ro"');
      expect(step.run, step.name).toContain("GIT_CONFIG_KEY_0=safe.directory");
    }
  });

  it("defines the image and the flags once, in the job env", () => {
    expect(job.env?.GITLEAKS_IMAGE).toMatch(
      /^ghcr\.io\/gitleaks\/gitleaks:v[\d.]+@sha256:[0-9a-f]{64}$/,
    );
    const definition = JSON.stringify(job);
    for (const once of ["ghcr.io/gitleaks/gitleaks", ...flags]) {
      expect(count(definition, once), once).toBe(1);
    }
    for (const env of [workflow.env ?? {}, ...steps.map((step) => step.env ?? {})]) {
      expect(Object.keys(env).filter((name) => name.startsWith("GITLEAKS_"))).toEqual([]);
    }
    // No step brings flags of its own that would replace the shared ones.
    for (const step of steps) {
      expect(step.run ?? "", step.name).not.toMatch(
        /--config|--gitleaks-ignore-path|--baseline-path/,
      );
    }
  });

  it("runs the self-test and the scan with the same image and flags, the self-test first", () => {
    const callers = steps.filter((step) => step.run?.includes("docker run"));
    expect(callers.map((step) => step.name)).toEqual([SELF_TEST_STEP, SCAN_STEP]);
    for (const step of [selfTest, scan]) {
      expect(count(step.run, '"$GITLEAKS_IMAGE" git $GITLEAKS_FLAGS '), step.name).toBe(1);
    }
  });

  it("scans the .git directory in both steps, where a pull request cannot place a .gitleaksignore", () => {
    // Gitleaks reads a .gitleaksignore from the root of its scan target whatever --gitleaks-ignore-path says.
    expect(selfTest.run).toMatch(/--log-opts="[^"]+" \/probe\/\.git /);
    expect(scan.run).toMatch(/--log-opts="[^"]+" \/workspace\/\.git /);
    expect(selfTest.run).toContain('> "$probe/.gitleaksignore"');
  });

  it("self-tests with run-time keys and the range form of a pull request", () => {
    expect(selfTest.run).toContain("openssl rand");
    expect(selfTest.run).toMatch(/--log-opts="--diff-merges=first-parent \$\w+\.\.\$\w+"/);
    expect(selfTest.run).toContain('.RuleID == "generic-api-key"');
    expect(selfTest.run).toContain('.RuleID == "url-embedded-credentials"');
  });

  it("passes the selected range to the scan through env", () => {
    const range = steps.find((step) => step.name === RANGE_STEP);
    expect(range?.id).toBe("range");
    expect(Object.keys(scan.env ?? {})).toEqual(["LOG_OPTS"]);
    expect(scan.env?.LOG_OPTS).toMatch(/^\$\{\{ steps\.range\.outputs\.log_opts \}\}$/);
    expect(scan.run).toContain('--log-opts="$LOG_OPTS"');
  });

  it("fails the scan step when the container does not run; the test helper refuses docker", () => {
    const result = runStep(WORKFLOW, SCAN_STEP, {
      env: { LOG_OPTS: "--diff-merges=first-parent HEAD" },
    });
    expect(result.stderr).toContain("workflow-steps: docker is not stubbed");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("::error::Gitleaks exited with code 127");
  });
});

describe("Select the commit range", () => {
  const BASE_SHA = "a".repeat(40);
  const HEAD_SHA = "b".repeat(40);
  const BEFORE = "c".repeat(40);
  const SHA = "d".repeat(40);
  const NO_COMMIT = "0".repeat(40);
  const range = (env: Record<string, string>) => runStep(WORKFLOW, RANGE_STEP, { env });
  const pullRequest = { EVENT: "pull_request", BASE_SHA, HEAD_SHA, BEFORE: "", SHA };
  const push = { EVENT: "push", BASE_SHA: "", HEAD_SHA: "", BEFORE, SHA };

  it("scans base..head of a pull request", () => {
    const result = range(pullRequest);
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({
      log_opts: `--diff-merges=first-parent ${BASE_SHA}..${HEAD_SHA}`,
    });
  });

  it("scans before..after of a push", () => {
    const result = range(push);
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ log_opts: `--diff-merges=first-parent ${BEFORE}..${SHA}` });
  });

  it("scans the whole history of the pushed commit when the push has no before commit", () => {
    const result = range({ ...push, BEFORE: NO_COMMIT });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ log_opts: `--diff-merges=first-parent ${SHA}` });
  });

  it("fails without a range for another event and for a value that is not a full SHA", () => {
    const failing: Record<string, string>[] = [
      { ...push, EVENT: "workflow_dispatch" },
      { ...pullRequest, BASE_SHA: "" },
      { ...pullRequest, HEAD_SHA: "main" },
      { ...push, BEFORE: "" },
      { ...push, SHA: SHA.slice(0, 7) },
    ];
    for (const env of failing) {
      const result = range(env);
      expect(result.status, JSON.stringify(env)).toBe(1);
      expect(result.outputs, JSON.stringify(env)).toEqual({});
      expect(result.stdout, JSON.stringify(env)).toContain("::error::");
    }
  });
});

describe("gitleaks.toml", () => {
  const config = readRepoFile(GITLEAKS_CONFIG);

  it("keeps the default rules", () => {
    expect(config).toMatch(/^\[extend\]\nuseDefault = true$/m);
  });

  it("gives every allowlist a description with its reason", () => {
    const tables = config.split(/^(?=\[)/m);
    const allowlists = tables.filter((table) => /^\[\[?(?:rules\.)?allowlists?\]\]?/.test(table));
    expect(allowlists.length).toBeGreaterThan(0);
    for (const table of allowlists) expect(table).toMatch(/^description = ".+"$/m);
  });
});

describe("sast job", () => {
  const job = jobById("sast");
  const steps = job.steps ?? [];
  const action = (name: string) => {
    const step = steps.find((candidate) =>
      candidate.uses?.startsWith(`github/codeql-action/${name}@`),
    );
    if (step?.uses === undefined) throw new Error(`no github/codeql-action/${name} step`);
    return { ...step, uses: step.uses };
  };
  const init = action("init");
  const analyze = action("analyze");
  const gate = stepByName(job, GATE_STEP);

  it("adds security-events: write to contents: read, and no other job has it", () => {
    expect(job.permissions).toEqual({ contents: "read", "security-events": "write" });
    expect(job["timeout-minutes"]).toBe(15);
    for (const [id, other] of jobs) {
      if (id !== "sast") expect(other.permissions ?? {}, id).not.toHaveProperty("security-events");
    }
    expect(count(readRepoFile(WORKFLOW), "security-events: write")).toBe(1);
  });

  it("switches off the diff-informed mode of the CodeQL action, as text", () => {
    // Unquoted, YAML would read a boolean; the action compares the variable with the text "false".
    expect(job.env).toEqual({ CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false" });
  });

  it("checks out without credentials, with the checkout that secret-scan pins", () => {
    const checkout = steps[0];
    expect(checkout?.uses).toMatch(/^actions\/checkout@/);
    expect(checkout?.uses).toBe(jobById("secret-scan").steps?.[0]?.uses);
    expect(checkout?.with).toEqual({ "persist-credentials": false });
  });

  it("initialises CodeQL for both languages without a build, with the config file and no queries of its own", () => {
    expect(init.with).toEqual({
      languages: "javascript-typescript, actions",
      "build-mode": "none",
      "config-file": CODEQL_CONFIG,
    });
    const config = parse(readRepoFile(CODEQL_CONFIG)) as Record<string, unknown>;
    expect(config).toEqual({ "paths-ignore": ["tests", "tools/code-reviewer/tests"] });
  });

  it("pins init and analyze to the same commit", () => {
    const sha = (reference: string) => reference.split("@")[1];
    expect(sha(init.uses)).toMatch(/^[0-9a-f]{40}$/);
    expect(sha(analyze.uses)).toBe(sha(init.uses));
    const codeql = steps.filter((step) => step.uses?.startsWith("github/codeql-action/"));
    expect(codeql).toHaveLength(2);
  });

  it("passes the SARIF directory of analyze and the allowlist of .github/ to the gate through env", () => {
    expect(analyze.id).toBe("analyze");
    // The default upload (always) and the default output directory stay.
    expect(analyze.with).toBeUndefined();
    expect(Object.keys(gate.env ?? {})).toEqual(["SARIF_DIR", "ALLOWLIST"]);
    expect(gate.env?.SARIF_DIR).toMatch(/^\$\{\{ steps\.analyze\.outputs\.sarif-output \}\}$/);
    expect(gate.env?.ALLOWLIST).toBe(SAST_ALLOWLIST);
  });

  it("ends with the gate, which no step condition can skip, and starts it with pipefail", () => {
    expect(steps.map((step) => step.name ?? step.uses?.split("@")[0])).toEqual([
      "actions/checkout",
      "github/codeql-action/init",
      "github/codeql-action/analyze",
      GATE_STEP,
    ]);
    for (const step of steps) {
      expect(step.if, step.name ?? step.uses).toBeUndefined();
      expect(step["continue-on-error"], step.name ?? step.uses).toBeUndefined();
    }
    expect(gate.run.split("\n")[0]).toBe("set -o pipefail");
  });
});

/** A SARIF rule as CodeQL 2.27.6 writes it; `severity` is the `security-severity` property. */
interface SarifRule {
  id: string;
  severity?: string;
  level?: string;
}

interface SarifResult {
  ruleId: string;
  path: string;
  line: number;
  lineHash: string;
  suppressions?: unknown[];
}

interface AllowlistEntry {
  rule: string;
  path: string;
  lineHash: string;
  reason: string;
}

function sarifRule({ id, severity, level = "warning" }: SarifRule) {
  return {
    id,
    name: id,
    shortDescription: { text: id },
    defaultConfiguration: { enabled: true, level },
    properties: {
      tags: ["security"],
      kind: "path-problem",
      ...(severity === undefined ? {} : { "security-severity": severity }),
    },
  };
}

type RulesIn = "driver" | "extensions";

/** A result as CodeQL writes it: it names its rule by `ruleId` and by the index in the list of `rulesIn`. */
function sarifResult(result: SarifResult, ruleIndex: number, rulesIn: RulesIn) {
  return {
    ruleId: result.ruleId,
    ...(rulesIn === "driver"
      ? { ruleIndex, rule: { id: result.ruleId, index: ruleIndex } }
      : { rule: { id: result.ruleId, index: ruleIndex, toolComponent: { index: 0 } } }),
    message: { text: "A finding." },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: result.path, uriBaseId: "%SRCROOT%", index: 0 },
          region: { startLine: result.line, startColumn: 3, endColumn: 30 },
        },
      },
    ],
    partialFingerprints: {
      primaryLocationLineHash: result.lineHash,
      primaryLocationStartColumnFingerprint: "0",
    },
    ...(result.suppressions === undefined ? {} : { suppressions: result.suppressions }),
  };
}

/**
 * One SARIF run. `rulesIn` says where the rules are stored: the CodeQL CLI puts them in `tool.driver.rules`,
 * and with the grouping by pack that the CodeQL action asks for, in `tool.extensions[].rules`.
 */
function sarifRun(rules: SarifRule[], results: SarifResult[], rulesIn: RulesIn = "driver") {
  const sarifRules = rules.map(sarifRule);
  return {
    tool: {
      driver: {
        name: "CodeQL",
        semanticVersion: "2.27.6",
        rules: rulesIn === "driver" ? sarifRules : [],
      },
      extensions:
        rulesIn === "extensions"
          ? [
              { name: "codeql/javascript-queries", rules: sarifRules },
              { name: "codeql/javascript-all", rules: [] },
            ]
          : [],
    },
    results: results.map((result) =>
      sarifResult(
        result,
        rules.findIndex((rule) => rule.id === result.ruleId),
        rulesIn,
      ),
    ),
  };
}

const sarifLog = (...runs: ReturnType<typeof sarifRun>[]) =>
  JSON.stringify({ version: "2.1.0", runs });

/** A SARIF file with one run. */
const sarif = (rules: SarifRule[], results: SarifResult[]) => sarifLog(sarifRun(rules, results));

const at = (ruleId: string, path: string, line: number, lineHash: string): SarifResult => ({
  ruleId,
  path,
  line,
  lineHash,
});

/**
 * Runs the gate step. `files` are SARIF files by name, written to the step's SARIF directory. `allowlist` is
 * the content of the exceptions file (text is written as it is), or `{ file }` for a file of the repository.
 */
function runGate(
  files: Record<string, string>,
  allowlist: AllowlistEntry[] | string | { file: string } = [],
) {
  const fromRepo = typeof allowlist === "object" && !Array.isArray(allowlist);
  return runStep(WORKFLOW, GATE_STEP, {
    files: {
      ...Object.fromEntries(
        Object.entries(files).map(([name, content]) => [`runner-temp/${name}`, content]),
      ),
      ...(fromRepo
        ? {}
        : {
            "allowlist.json": typeof allowlist === "string" ? allowlist : JSON.stringify(allowlist),
          }),
    },
    env: (dir) => ({
      SARIF_DIR: join(dir, "runner-temp"),
      ALLOWLIST: fromRepo ? repoPath(allowlist.file) : join(dir, "allowlist.json"),
    }),
  });
}

/** The rows of the summary table as lists of cells, without the header. */
function summaryRows(summary: string): string[][] {
  return summary
    .split("\n")
    .filter(
      (line) => line.startsWith("| ") && !line.startsWith("| Query ") && !line.startsWith("| --"),
    )
    .map((line) =>
      line
        .slice(2, -2)
        .split(" | ")
        .map((cellText) => cellText.trim()),
    );
}

describe("Gate on high-severity findings", () => {
  const SQL: SarifRule = { id: "js/sql-injection", severity: "8.8", level: "error" };
  const sqlFinding = at("js/sql-injection", "src/orders.ts", 12, "aaaa000000000001:1");
  const exception: AllowlistEntry = {
    rule: sqlFinding.ruleId,
    path: sqlFinding.path,
    lineHash: sqlFinding.lineHash,
    reason: "The query text is a constant; only the bound values come from the request.",
  };

  it("blocks at a security-severity of 7.0 and lets 6.9 pass", () => {
    const boundary = (severity: string) =>
      runGate({
        "javascript.sarif": sarif(
          [{ id: "js/boundary", severity }],
          [at("js/boundary", "src/a.ts", 3, "aaaa000000000002:1")],
        ),
      });

    const blocked = boundary("7.0");
    expect(blocked.status).toBe(1);
    expect(summaryRows(blocked.summary)).toEqual([["js/boundary", "7.0", "src/a.ts:3", "blocks"]]);
    expect(blocked.stdout).toContain("::error::js/boundary at src/a.ts:3 blocks the merge");

    const passed = boundary("6.9");
    expect(passed.status).toBe(0);
    expect(summaryRows(passed.summary)).toEqual([["js/boundary", "6.9", "src/a.ts:3", "info"]]);
    expect(passed.stdout).not.toContain("::error::");
  });

  it("does not block a security-severity of 6.1 at level error", () => {
    const result = runGate({
      "javascript.sarif": sarif(
        [{ id: "js/server-side-unvalidated-url-redirection", severity: "6.1", level: "error" }],
        [at("js/server-side-unvalidated-url-redirection", "src/go.ts", 7, "aaaa000000000003:1")],
      ),
    });
    expect(result.status).toBe(0);
    expect(summaryRows(result.summary)).toEqual([
      ["js/server-side-unvalidated-url-redirection", "6.1", "src/go.ts:7", "info"],
    ]);
  });

  it("without a security-severity, blocks level error and lets level warning pass", () => {
    const withLevel = (level: string) =>
      runGate({
        "actions.sarif": sarif(
          [{ id: "actions/unrated", level }],
          [at("actions/unrated", ".github/workflows/ci.yml", 20, "aaaa000000000004:1")],
        ),
      });

    const blocked = withLevel("error");
    expect(blocked.status).toBe(1);
    expect(summaryRows(blocked.summary)).toEqual([
      ["actions/unrated", "none (level error)", ".github/workflows/ci.yml:20", "blocks"],
    ]);

    const passed = withLevel("warning");
    expect(passed.status).toBe(0);
    expect(summaryRows(passed.summary)).toEqual([
      ["actions/unrated", "none (level warning)", ".github/workflows/ci.yml:20", "info"],
    ]);
  });

  it("fails with 1 when the directory holds no SARIF file", () => {
    const result = runGate({ "javascript.json": sarif([SQL], []) });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("::error::No SARIF file in ");
    expect(result.summary).toBe("");
  });

  it("blocks a result whose rule is not in the file", () => {
    const result = runGate({
      "javascript.sarif": sarif([SQL], [at("js/unlisted", "src/a.ts", 5, "aaaa000000000005:1")]),
    });
    expect(result.status).toBe(1);
    expect(summaryRows(result.summary)).toEqual([
      ["js/unlisted", "unknown rule", "src/a.ts:5", "blocks"],
    ]);
  });

  it("finds a rule stored in tool.extensions[].rules", () => {
    const grouped = (rule: SarifRule) =>
      runGate({
        "javascript.sarif": sarifLog(
          sarifRun([rule], [at(rule.id, "src/a.ts", 5, "aaaa000000000006:1")], "extensions"),
        ),
      });

    // Found, so its 3.0 decides; an unknown rule would block.
    const low = grouped({ id: "js/low", severity: "3.0", level: "error" });
    expect(low.status).toBe(0);
    expect(summaryRows(low.summary)).toEqual([["js/low", "3.0", "src/a.ts:5", "info"]]);

    const high = grouped(SQL);
    expect(high.status).toBe(1);
    expect(summaryRows(high.summary)).toEqual([
      ["js/sql-injection", "8.8", "src/a.ts:5", "blocks"],
    ]);
  });

  it("reads every SARIF file: a blocking result in the second one fails the step", () => {
    const result = runGate({
      "actions.sarif": sarif([], []),
      "javascript.sarif": sarif([SQL], [sqlFinding]),
    });
    expect(result.status).toBe(1);
    expect(summaryRows(result.summary)).toEqual([
      ["js/sql-injection", "8.8", "src/orders.ts:12", "blocks"],
    ]);
  });

  it("reads every run of a SARIF file", () => {
    const result = runGate({
      "javascript.sarif": sarifLog(sarifRun([], []), sarifRun([SQL], [sqlFinding])),
    });
    expect(result.status).toBe(1);
    expect(summaryRows(result.summary)).toHaveLength(1);
  });

  it("passes a clean analysis and says so in the summary", () => {
    const result = runGate({ "javascript.sarif": sarif([SQL], []) });
    expect(result.status).toBe(0);
    expect(result.summary).toContain("No findings.");
    expect(result.stdout).toContain("Findings: 0. Blocking: 0.");
  });

  it("lets a result with a matching exception pass and shows its reason in the summary", () => {
    const result = runGate({ "javascript.sarif": sarif([SQL], [sqlFinding]) }, [exception]);
    expect(result.status).toBe(0);
    expect(summaryRows(result.summary)).toEqual([
      ["js/sql-injection", "8.8", "src/orders.ts:12", `exception: ${exception.reason}`],
    ]);
    expect(result.stdout).not.toContain("::error::");
  });

  it("does not apply an exception with another lineHash, rule or path", () => {
    const others: AllowlistEntry[] = [
      { ...exception, lineHash: "aaaa000000000001:2" },
      { ...exception, rule: "js/code-injection" },
      { ...exception, path: "src/Orders.ts" },
    ];
    for (const other of others) {
      const result = runGate({ "javascript.sarif": sarif([SQL], [sqlFinding]) }, [other]);
      expect(result.status, JSON.stringify(other)).toBe(1);
      expect(summaryRows(result.summary), JSON.stringify(other)).toEqual([
        ["js/sql-injection", "8.8", "src/orders.ts:12", "blocks"],
      ]);
    }
  });

  it("fails with 1 for an exception with an empty reason and for one with an additional field", () => {
    const invalid: unknown[] = [
      [{ ...exception, reason: "" }],
      [{ ...exception, reason: "  " }],
      [{ ...exception, expires: "2027-01-01" }],
      [{ rule: exception.rule, path: exception.path, lineHash: exception.lineHash }],
      [{ ...exception, lineHash: 1 }],
      { ...exception },
    ];
    for (const allowlist of invalid) {
      // The finding has a matching entry, so only the shape of the file can fail the step.
      const result = runGate(
        { "javascript.sarif": sarif([SQL], [sqlFinding]) },
        JSON.stringify(allowlist),
      );
      expect(result.status, JSON.stringify(allowlist)).toBe(1);
      expect(result.stdout, JSON.stringify(allowlist)).toContain(
        "allowlist.json is not a valid list of exceptions",
      );
      expect(result.summary, JSON.stringify(allowlist)).toBe("");
    }
  });

  it("fails with 1 when the exceptions file is not JSON, is empty or holds two documents", () => {
    for (const text of ["[{", "", "[]\n[]"]) {
      const result = runGate({ "javascript.sarif": sarif([SQL], []) }, text);
      expect(result.status, JSON.stringify(text)).toBe(1);
      expect(result.stdout, JSON.stringify(text)).toContain("is not a valid list of exceptions");
    }
  });

  it("still blocks a result with suppressions", () => {
    const result = runGate({
      "javascript.sarif": sarif(
        [SQL],
        [{ ...sqlFinding, suppressions: [{ kind: "inSource", justification: "reviewed" }] }],
      ),
    });
    expect(result.status).toBe(1);
    expect(summaryRows(result.summary)).toEqual([
      ["js/sql-injection", "8.8", "src/orders.ts:12", "blocks"],
    ]);
  });

  it("fails with 1 for an exception that matches no result, naming the entry and both causes", () => {
    const result = runGate({ "javascript.sarif": sarif([SQL], []) }, [exception]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "::error::The exception for js/sql-injection at src/orders.ts (lineHash aaaa000000000001:1)",
    );
    expect(result.stdout).toContain("matches no finding");
    expect(result.stdout).toContain("the code changed");
    expect(result.stdout).toContain("narrowed to the diff");
    expect(result.stdout).toContain("Blocking: 0.");
  });

  it("fails with 1 when jq fails in the middle of the pipeline on a corrupt SARIF file", () => {
    // A whole log without findings and then the start of another one: the first jq prints the list of the whole
    // log and fails at the cut. Without pipefail the second jq would end the pipeline with 0 and the step would pass.
    const result = runGate({
      "javascript.sarif": `${sarif([SQL], [])}\n${sarif([SQL], [sqlFinding]).slice(0, -20)}`,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^jq: /m);
    expect(result.stdout).toContain("::error::Could not read the SARIF files in ");
    expect(result.summary).toBe("");
  });

  it("fails with 1 for a SARIF file that is cut off, is empty or has no runs", () => {
    for (const broken of [sarif([SQL], [sqlFinding]).slice(0, -20), "", "{}"]) {
      const result = runGate({
        "actions.sarif": sarif([], []),
        "javascript.sarif": broken,
      });
      expect(result.status, JSON.stringify(broken)).toBe(1);
      expect(result.stdout, JSON.stringify(broken)).toContain("::error::Could not read the SARIF");
      expect(result.summary, JSON.stringify(broken)).toBe("");
    }
  });

  it("keeps a pipe and a line break of a reason inside its table cell", () => {
    const reason = "Constant query | bound values\nonly";
    const result = runGate({ "javascript.sarif": sarif([SQL], [sqlFinding]) }, [
      { ...exception, reason },
    ]);
    expect(result.status).toBe(0);
    expect(result.summary).toContain(
      "| src/orders.ts:12 | exception: Constant query \\| bound values only |\n",
    );
  });
});

describe("Gate on high-severity findings with the allowlist of the repository", () => {
  // The three findings of CodeQL 2.27.6 on main before this job existed, with the test directories left out.
  const INCOMPLETE: SarifRule = { id: "js/incomplete-sanitization", severity: "7.8" };
  const PASSWORD_HASH: SarifRule = { id: "js/insufficient-password-hash", severity: "8.1" };
  const safeCompare = at(
    "js/insufficient-password-hash",
    "src/api/common/auth/safe-compare.ts",
    3,
    "4420550d240901d0:1",
  );
  const report = at(
    "js/incomplete-sanitization",
    "tools/code-reviewer/evals/report.ts",
    108,
    "2cb489d9bca04626:1",
  );
  const tools = at(
    "js/incomplete-sanitization",
    "tools/code-reviewer/tools.ts",
    76,
    "8c4ffb4a9a228da0:1",
  );
  const entries = JSON.parse(readRepoFile(SAST_ALLOWLIST)) as AllowlistEntry[];

  it("blocks exactly the two tools/code-reviewer findings of the baseline scan and shows safe-compare.ts as an exception", () => {
    const result = runGate(
      {
        "javascript.sarif": sarifLog(
          sarifRun([INCOMPLETE, PASSWORD_HASH], [safeCompare, report, tools], "extensions"),
        ),
        "actions.sarif": sarif([], []),
      },
      { file: SAST_ALLOWLIST },
    );
    expect(result.status).toBe(1);
    expect(summaryRows(result.summary)).toEqual([
      ["js/incomplete-sanitization", "7.8", "tools/code-reviewer/evals/report.ts:108", "blocks"],
      ["js/incomplete-sanitization", "7.8", "tools/code-reviewer/tools.ts:76", "blocks"],
      [
        "js/insufficient-password-hash",
        "8.1",
        "src/api/common/auth/safe-compare.ts:3",
        `exception: ${entries[0]?.reason}`,
      ],
    ]);
    const errors = result.stdout.split("\n").filter((line) => line.startsWith("::error::"));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("tools/code-reviewer/evals/report.ts:108 blocks the merge");
    expect(errors[1]).toContain("tools/code-reviewer/tools.ts:76 blocks the merge");
    expect(result.stdout).toContain(
      "Findings: 3. Blocking: 2. Excepted: 1. Exceptions without a finding: 0.",
    );
  });

  it("passes the scan that holds only the safe-compare.ts finding, as an exception", () => {
    const result = runGate(
      {
        "javascript.sarif": sarifLog(sarifRun([PASSWORD_HASH], [safeCompare], "extensions")),
        "actions.sarif": sarif([], []),
      },
      { file: SAST_ALLOWLIST },
    );
    expect(result.status).toBe(0);
    expect(summaryRows(result.summary)).toEqual([
      [
        "js/insufficient-password-hash",
        "8.1",
        "src/api/common/auth/safe-compare.ts:3",
        `exception: ${entries[0]?.reason}`,
      ],
    ]);
    expect(result.stdout).not.toContain("::error::");
    expect(result.stdout).toContain(
      "Findings: 1. Blocking: 0. Excepted: 1. Exceptions without a finding: 0.",
    );
  });
});

describe("allowlist.json", () => {
  const entries = JSON.parse(readRepoFile(SAST_ALLOWLIST)) as unknown;

  it("is a list of entries with exactly the four non-empty text fields", () => {
    expect(Array.isArray(entries)).toBe(true);
    for (const entry of entries as Record<string, unknown>[]) {
      expect(Object.keys(entry).sort()).toEqual(["lineHash", "path", "reason", "rule"]);
      for (const [field, value] of Object.entries(entry)) {
        expect(value, field).toBeTypeOf("string");
        expect(String(value).trim(), field).not.toBe("");
      }
    }
  });

  it("points every entry at a file of the repository", () => {
    for (const entry of entries as AllowlistEntry[]) {
      expect(existsSync(repoPath(entry.path)), entry.path).toBe(true);
    }
  });
});
