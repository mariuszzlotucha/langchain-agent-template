import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

interface Step {
  name?: string;
  id?: string;
  if?: string;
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

/** A file of the repository (two levels above this package). */
const readRepoFile = (file: string) =>
  readFileSync(resolve(import.meta.dirname, "../../..", file), "utf8");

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
