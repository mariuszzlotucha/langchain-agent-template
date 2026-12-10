import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type CommandAnswer, loadSteps, runStep } from "./helpers/workflow-steps.js";

// The invariants of the mutation check (.github/workflows/mutation.yml) and its two run: blocks, executed under the
// stubs of tests/helpers/workflow-steps.ts (git and npm stubbed). Both steps get the real rules module and list of
// the repository, so they run the same code as CI; the rules themselves are tested in the root package
// (tests/unit/scripts/mutation-modules.test.ts), here only how the steps wire them.
const WORKFLOW = ".github/workflows/mutation.yml";
const CI_WORKFLOW = ".github/workflows/ci.yml";
const BASELINE_STEP = "Check that baselines only go up";
const SELECT_STEP = "Select changed key modules";
const STRYKER_STEP = "Run Stryker on the changed key modules";
const RULES = "scripts/mutation-modules.mjs";
const LIST = "mutation-modules.txt";
const BASELINE = "mutation-baseline.json";
const REPORT = "reports/mutation/mutation.json";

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
  needs?: string | string[];
  outputs?: Record<string, string>;
  "continue-on-error"?: boolean | string;
  permissions?: Record<string, string>;
  "timeout-minutes"?: number;
  steps?: Step[];
}

interface Workflow {
  name?: string;
  on: Record<string, Record<string, unknown> | null>;
  permissions?: Record<string, string>;
  concurrency?: Record<string, unknown>;
  jobs: Record<string, Job>;
}

/** The absolute path of a file of the repository (two levels above this package). */
const repoPath = (file: string) => resolve(import.meta.dirname, "../../..", file);

const readRepoFile = (file: string) => readFileSync(repoPath(file), "utf8");

/** The real baseline: its keys are the expanded list of key modules. */
const realBaseline = JSON.parse(readRepoFile(BASELINE)) as Record<string, number>;
const keyModules = Object.keys(realBaseline).sort();
/** An empty file for every key module, so the rules module can expand the list in the step's directory. */
const keyModuleFiles = Object.fromEntries(keyModules.map((file) => [file, ""]));

const workflow = parse(readRepoFile(WORKFLOW)) as Workflow;
const jobs = Object.entries(workflow.jobs);
const allSteps = jobs.flatMap(([, job]) => job.steps ?? []);
const ci = parse(readRepoFile(CI_WORKFLOW)) as Workflow;

function jobById(id: string): Job {
  const job = workflow.jobs[id];
  if (job === undefined) throw new Error(`no job ${id} in ${WORKFLOW}`);
  return job;
}

/** The pins of an action in ci.yml, e.g. every `actions/checkout@<sha>` it uses. */
function ciPins(action: string): string[] {
  const uses = Object.values(ci.jobs)
    .flatMap((job) => job.steps ?? [])
    .flatMap((step) => (step.uses?.startsWith(`${action}@`) ? [step.uses] : []));
  return [...new Set(uses)];
}

/** The steps of a job that use `action`. */
const usesOf = (job: Job, action: string) =>
  (job.steps ?? []).filter((step) => step.uses?.startsWith(`${action}@`));

describe("mutation workflow", () => {
  it("runs on every pull request to main, without path filters", () => {
    expect(workflow.name).toBe("Mutation");
    // A path filter would skip the whole workflow, and a required check that never reports blocks the PR.
    expect(workflow.on).toEqual({ pull_request: { branches: ["main"] } });
    for (const trigger of Object.values(workflow.on)) {
      expect(trigger).not.toHaveProperty("paths");
      expect(trigger).not.toHaveProperty("paths-ignore");
    }
  });

  it("has a job-level if only on mutation, which runs unless the changes job answers false", () => {
    // A skipped job satisfies the required check, so any other condition would let a change pass unmutated.
    expect(Object.keys(workflow.jobs).sort()).toEqual(["changes", "mutation"]);
    for (const [id, job] of jobs) {
      expect(job["continue-on-error"], id).toBeUndefined();
      expect(job["timeout-minutes"], id).toBeTypeOf("number");
      if (id !== "mutation") expect(job.if, id).toBeUndefined();
    }
    expect(jobById("mutation").needs).toBe("changes");
    expect(jobById("mutation").if).toMatch(
      /^\$\{\{ !cancelled\(\) && needs\.changes\.outputs\.run != 'false' \}\}$/,
    );
    expect(jobById("changes").needs).toBeUndefined();
    expect(jobById("changes").outputs).toEqual({
      files: expect.stringMatching(/^\$\{\{ steps\.select\.outputs\.files \}\}$/),
      run: expect.stringMatching(/^\$\{\{ steps\.select\.outputs\.run \}\}$/),
    });
  });

  it("has no step that a condition can skip or whose failure is ignored, in any job", () => {
    expect(allSteps.length).toBeGreaterThan(0);
    for (const [id, job] of jobs) {
      for (const step of job.steps ?? []) {
        const label = `${id}: ${step.name ?? step.uses}`;
        expect(step.if, label).toBeUndefined();
        expect(step["continue-on-error"], label).toBeUndefined();
      }
    }
  });

  it("cancels the older run of the same pull request", () => {
    expect(workflow.concurrency).toEqual({
      group: expect.stringMatching(
        /^mutation-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}$/,
      ),
      "cancel-in-progress": true,
    });
  });

  it("grants contents: read only, and no job raises it", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [id, job] of jobs) expect(job.permissions, id).toBeUndefined();
  });

  it("pins every action to a full commit SHA, checkout and setup-node to the pins of ci.yml", () => {
    const uses = allSteps.flatMap((step) => (step.uses === undefined ? [] : [step.uses]));
    expect(uses.length).toBeGreaterThan(0);
    for (const reference of uses) expect(reference).toMatch(/^[\w./-]+@[0-9a-f]{40}$/);
    for (const action of ["actions/checkout", "actions/setup-node"]) {
      const pinnedByCi = ciPins(action);
      expect(pinnedByCi, action).toHaveLength(1);
      for (const [id, job] of jobs) {
        const steps = usesOf(job, action);
        expect(steps, `${id}: ${action}`).toHaveLength(1);
        expect(steps[0]?.uses, `${id}: ${action}`).toBe(pinnedByCi[0]);
      }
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

describe("changes job", () => {
  const job = jobById("changes");

  it("checks out the full history without credentials and sets up node without cache or npm ci", () => {
    expect(usesOf(job, "actions/checkout")[0]?.with).toEqual({
      "fetch-depth": 0,
      "persist-credentials": false,
    });
    expect(usesOf(job, "actions/setup-node")[0]?.with).toEqual({ "node-version-file": ".nvmrc" });
    for (const step of job.steps ?? []) expect(step.run ?? "", step.name).not.toContain("npm ");
  });

  it("passes the base branch to the select step through env", () => {
    const select = (job.steps ?? []).find((step) => step.name === SELECT_STEP);
    expect(select?.id).toBe("select");
    expect(select?.env).toEqual({
      BASE_REF: expect.stringMatching(/^\$\{\{ github\.base_ref \}\}$/),
    });
  });

  it("checks the baselines before selecting, with the base branch through env", () => {
    // A failed baseline check must leave the job without outputs, so the required job `mutation` fails.
    const names = (job.steps ?? []).map((step) => step.name);
    expect(names).toContain(BASELINE_STEP);
    expect(names.indexOf(BASELINE_STEP)).toBeLessThan(names.indexOf(SELECT_STEP));
    const check = (job.steps ?? []).find((step) => step.name === BASELINE_STEP);
    expect(check?.env).toEqual({
      BASE_REF: expect.stringMatching(/^\$\{\{ github\.base_ref \}\}$/),
    });
  });
});

describe(BASELINE_STEP, () => {
  // The git stub gives every call the same answer: `ls-tree` only needs a non-empty output, and `show` prints the base.
  const check = (git: CommandAnswer, headBaseline: Record<string, number> = realBaseline) =>
    runStep(WORKFLOW, BASELINE_STEP, {
      env: { BASE_REF: "main" },
      git,
      files: {
        [RULES]: readRepoFile(RULES),
        [LIST]: readRepoFile(LIST),
        [BASELINE]: JSON.stringify(headBaseline),
        ...keyModuleFiles,
      },
    });
  const withBase = (base: Record<string, number>) => ({ status: 0, stdout: JSON.stringify(base) });
  const [first = "", second = ""] = keyModules;

  it("reads the baseline of the base branch with git", () => {
    const result = check(withBase(realBaseline));
    expect(result.status).toBe(0);
    expect(result.git).toEqual([
      ["ls-tree", "--name-only", "origin/main", "--", BASELINE],
      ["show", `origin/main:${BASELINE}`],
    ]);
  });

  it("fails and names the file when a baseline went down", () => {
    const lowered = { ...realBaseline, [first]: (realBaseline[first] ?? 0) - 0.01 };
    const result = check(withBase(realBaseline), lowered);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(first);
  });

  it("fails when a listed file lost its baseline", () => {
    const { [second]: _removed, ...rest } = realBaseline;
    const result = check(withBase(realBaseline), rest);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`${second}: `);
    expect(result.stdout).toContain("removed");
  });

  it("passes when a baseline went up", () => {
    const lowerBase = { ...realBaseline, [first]: 0 };
    const result = check(withBase(lowerBase));
    expect(result.status).toBe(0);
  });

  it("passes without git show when the base branch has no baseline", () => {
    const result = check({ status: 0, stdout: "" });
    expect(result.status).toBe(0);
    expect(result.git).toEqual([["ls-tree", "--name-only", "origin/main", "--", BASELINE]]);
  });

  it("fails when git fails", () => {
    const result = check({ status: 128, stderr: "fatal: Not a valid object name origin/main\n" });
    expect(result.status).not.toBe(0);
  });
});

describe(SELECT_STEP, () => {
  const select = (git: CommandAnswer) =>
    runStep(WORKFLOW, SELECT_STEP, {
      env: { BASE_REF: "main" },
      git,
      files: { [RULES]: readRepoFile(RULES), [LIST]: readRepoFile(LIST), ...keyModuleFiles },
    });
  const diff = (changed: string) => select({ status: 0, stdout: changed });

  it("runs the diff of the pull request without deleted files and with unquoted paths", () => {
    const result = diff("src/domain/usage-day.ts\n");
    expect(result.git).toEqual([
      [
        "-c",
        "core.quotePath=false",
        "diff",
        "--name-only",
        "--diff-filter=d",
        "origin/main...HEAD",
      ],
    ]);
  });

  it("answers true with the whole list when the configuration of the check changed", () => {
    for (const changed of [BASELINE, "package-lock.json", WORKFLOW, "stryker.config.mjs"]) {
      const result = diff(`README.md\n${changed}\n`);
      expect(result.status, changed).toBe(0);
      expect(result.outputs.run, changed).toBe("true");
      expect(result.outputs.files?.split(",").sort(), changed).toEqual(keyModules);
    }
  });

  it("fails without an answer when a selected path has a comma", () => {
    const result = diff("src/domain/a,b.ts\n");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("comma");
    expect(result.outputs).toEqual({});
  });

  it("answers true with the one key module a pull request changes", () => {
    const result = diff("src/domain/usage-day.ts\n");
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ files: "src/domain/usage-day.ts", run: "true" });
  });

  it("answers false for a change without key modules and for an empty diff", () => {
    for (const changed of ["README.md\nsrc/app.ts\n", ""]) {
      const result = diff(changed);
      expect(result.status, changed).toBe(0);
      expect(result.outputs, changed).toEqual({ files: "", run: "false" });
    }
  });

  it("passes only the key modules of a mixed change", () => {
    const result = diff(
      "README.md\nsrc/domain/refund.ts\nsrc/app.ts\nsrc/domain/refund.test.ts\nsrc/config/refund-policy.ts\n",
    );
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({
      files: "src/domain/refund.ts,src/config/refund-policy.ts",
      run: "true",
    });
  });

  it("fails without an answer when git fails", () => {
    const result = select({ status: 128, stderr: "fatal: bad revision 'origin/main...HEAD'\n" });
    expect(result.status).not.toBe(0);
    expect(result.outputs).toEqual({});
  });
});

describe(STRYKER_STEP, () => {
  const killed = { status: "Killed" };
  const survived = { status: "Survived" };
  /** A Stryker JSON report with the given mutants per file. */
  const report = (files: Record<string, { status: string }[]>) =>
    JSON.stringify({
      files: Object.fromEntries(
        Object.entries(files).map(([file, mutants]) => [file, { mutants }]),
      ),
    });
  const atBaseline = report({
    "src/domain/usage-day.ts": [killed, killed],
    "src/domain/refund.ts": [killed, killed, killed],
  });
  const belowBaseline = report({
    "src/domain/usage-day.ts": [killed, survived],
    "src/domain/refund.ts": [killed, killed, killed],
  });
  const FILES = "src/domain/usage-day.ts,src/domain/refund.ts";
  const stryker = (files: string, npm: CommandAnswer, mutationReport?: string) =>
    runStep(WORKFLOW, STRYKER_STEP, {
      env: { FILES: files },
      npm,
      files: {
        [RULES]: readRepoFile(RULES),
        [LIST]: readRepoFile(LIST),
        [BASELINE]: readRepoFile(BASELINE),
        ...(mutationReport === undefined ? {} : { [REPORT]: mutationReport }),
      },
    });

  it("fails without running Stryker when the list of files is empty", () => {
    const result = stryker("", { status: 0 }, atBaseline);
    expect(result.status).toBe(1);
    expect(result.npm).toEqual([]);
  });

  it("passes the list of files to Stryker as --mutate", () => {
    const result = stryker(FILES, { status: 0 }, atBaseline);
    expect(result.npm).toEqual([["run", "test:mutation", "--", "--mutate", FILES]]);
  });

  it("passes the list of files to the per-file check", () => {
    const step = loadSteps(WORKFLOW).find((candidate) => candidate.name === STRYKER_STEP);
    expect(step?.run).toContain(`node ${RULES} --check ${REPORT} --files "$FILES"`);
  });

  it("fails when a requested file is missing from the report, though Stryker passed", () => {
    const onlyUsageDay = report({ "src/domain/usage-day.ts": [killed, killed] });
    const result = stryker(FILES, { status: 0 }, onlyUsageDay);
    expect(result.status).toBe(1);
    expect(result.summary).toContain("**not in report**");
    expect(result.summary).toContain("`src/domain/refund.ts`");
  });

  it("passes with the table in the summary when every file is within its threshold", () => {
    const result = stryker(FILES, { status: 0 }, atBaseline);
    expect(result.status).toBe(0);
    expect(result.summary).toContain("| File |");
    expect(result.summary).toContain("`src/domain/usage-day.ts`");
    expect(result.summary).toContain("`src/domain/refund.ts`");
    expect(result.summary).not.toContain("below threshold");
  });

  it("fails when a file is below its threshold, though Stryker passed", () => {
    const result = stryker(FILES, { status: 0 }, belowBaseline);
    expect(result.status).toBe(1);
    expect(result.summary).toContain("**below threshold**");
  });

  it("fails when Stryker fails, and still writes the table to the summary", () => {
    const result = stryker(FILES, { status: 1 }, atBaseline);
    expect(result.status).toBe(1);
    expect(result.summary).toContain("| File |");
    expect(result.summary).toContain("`src/domain/usage-day.ts`");
  });

  it("fails when there is no mutation report", () => {
    const result = stryker(FILES, { status: 0 });
    expect(result.status).toBe(1);
    expect(result.summary).not.toContain("| File |");
  });
});
