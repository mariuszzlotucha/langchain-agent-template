/**
 * Runs one `run:` block of a GitHub workflow or composite action under stubs,
 * so its shell logic can be tested without GitHub. The step is found by
 * `name`, written to a script and run with the shell GitHub uses: `bash -e`
 * for a workflow step without `shell:`, `bash --noprofile --norc -eo pipefail`
 * for a composite-action step with `shell: bash`. Step `if:` conditions are
 * not evaluated.
 *
 * The step gets only the `env` it is given plus `PATH`, `HOME` (the temporary
 * directory, so no user config is read), a temporary `GITHUB_OUTPUT`,
 * `GITHUB_STEP_SUMMARY` and `RUNNER_TEMP`, and for an action step
 * `GITHUB_ACTION_PATH`, `REVIEWER_ROOT` (with an empty `tools/code-reviewer`
 * package directory, where the action changes to) and an absolute `DIFF_FILE`. Stubs come
 * first in `PATH`:
 *
 * - `gh`: `gh api` answers from the fixtures by method and endpoint and logs
 *   the method, the endpoint and the `--input` payload. `--jq` is applied with
 *   the system `jq -r` on every call, `--paginate` included (one page), the
 *   way gh's built-in gojq prints strings unquoted. `--slurp` wraps the one
 *   page in an array and, like gh, refuses `--jq` next to it. A `DELETE` without a
 *   fixture answers `HTTP 404` on stderr with exit code 1, like a label that is
 *   not on the PR; any other call without a fixture does the same.
 * - `npm`: logs its arguments and exits with the given code, stdout and stderr.
 * - `git`: refused unless the `git` option is given. With an answer it logs
 *   its arguments and answers like `npm`. With `"system"` there is no stub and
 *   the system git runs, with `GIT_CONFIG_NOSYSTEM=1` and the temporary `HOME`,
 *   so it reads no config of the developer; for steps that build a throwaway
 *   repository in `RUNNER_TEMP`.
 * - `docker`: refused unless the `docker` option is given. Then it logs its
 *   arguments and answers like `npm`; a `report` is first written as JSON to
 *   the host path of `--report-path=`, found through the `-v host:container`
 *   mounts. In the report, the text `<rev:REF>` is replaced by the commit SHA
 *   of `REF` in the scanned repository (the last argument, through the
 *   mounts), resolved with the `git` on `PATH`.
 * - `npx` and `curl`, and `git` and `docker` without their option: refused
 *   with exit code 127, so a step never reaches the real ones, which would use
 *   the developer's config, credentials and the network, or start a container.
 *
 * `openssl`, `node` and the rest of the system `PATH` stay available.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";

/** One step of a workflow job or a composite action. */
export interface WorkflowStep {
  name?: string;
  if?: string;
  run?: string;
  shell?: string;
}

/** A canned `gh api` answer. */
export interface GhFixture {
  /** HTTP method; `GET` when left out. */
  method?: string;
  endpoint: string;
  /** HTTP status; 200 when left out. 400 and above print `HTTP <status>` on stderr and exit 1. */
  status?: number;
  /** The JSON body. */
  body?: unknown;
}

/** One logged `gh api` call. */
export interface GhCall {
  method: string;
  endpoint: string;
  /** The `--input` payload as text (`-` reads stdin). */
  input?: string;
}

/** The canned answer of a stubbed command: its exit code, stdout and stderr. */
export interface CommandAnswer {
  status: number;
  stdout?: string;
  stderr?: string;
}

/** The answer of the `docker` stub; `report` is written as JSON to the host path of `--report-path=`. */
export interface DockerAnswer extends CommandAnswer {
  report?: unknown;
}

export interface StepOptions {
  /** The step's environment; a function receives the temporary directory, to point at files in it. */
  env?: Record<string, string> | ((dir: string) => Record<string, string>);
  gh?: GhFixture[];
  npm?: CommandAnswer;
  /** Stubs `git` with this answer, or `"system"` for the system git without config; refused when left out. */
  git?: CommandAnswer | "system";
  /** Stubs `docker` with this answer; refused when left out. */
  docker?: DockerAnswer;
  /** Contents of the diff file of an action step (`DIFF_FILE`). */
  diff?: string;
  /** Files written relative to the temporary directory before the step runs; parent directories are created. */
  files?: Record<string, string>;
}

export interface StepResult {
  status: number;
  stdout: string;
  stderr: string;
  /** `GITHUB_OUTPUT` as `key=value` pairs. */
  outputs: Record<string, string>;
  /** `GITHUB_STEP_SUMMARY` as written. */
  summary: string;
  gh: GhCall[];
  /** The arguments of every `npm` call. */
  npm: string[][];
  /** The arguments of every call of the stubbed `git` (none with `"system"`). */
  git: string[][];
  /** The arguments of every call of the stubbed `docker`. */
  docker: string[][];
  /** The `RUNNER_TEMP` the step saw (removed after the run). */
  runnerTemp: string;
}

const GH_STUB = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const dir = process.env.WORKFLOW_STUB_DIR;
const args = process.argv.slice(2);
if (args[0] !== "api") {
  process.stderr.write("gh stub: only gh api is stubbed\\n");
  process.exit(2);
}
let method = "GET";
let endpoint;
let jq;
let input;
let silent = false;
let slurp = false;
for (let i = 1; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--method" || arg === "-X") method = args[++i];
  else if (arg === "--jq" || arg === "-q") jq = args[++i];
  else if (arg === "--input") input = args[++i];
  else if (arg === "--silent") silent = true;
  else if (arg === "--paginate") continue;
  else if (arg === "--slurp") slurp = true;
  else if (arg.startsWith("-")) {
    process.stderr.write("gh stub: unknown flag " + arg + "\\n");
    process.exit(2);
  } else endpoint = arg;
}
if (slurp && jq !== undefined) {
  process.stderr.write("the \`--slurp\` option is not supported with \`--jq\` or \`--template\`\\n");
  process.exit(1);
}
const call = { method, endpoint };
if (input !== undefined) call.input = readFileSync(input === "-" ? 0 : input, "utf8");
appendFileSync(dir + "/gh-calls.jsonl", JSON.stringify(call) + "\\n");
const fixtures = JSON.parse(readFileSync(dir + "/gh-fixtures.json", "utf8"));
const fixture = fixtures.find((f) => (f.method ?? "GET") === method && f.endpoint === endpoint);
const status = fixture ? (fixture.status ?? 200) : 404;
if (status >= 400) {
  process.stderr.write("gh: request failed (HTTP " + status + ")\\n");
  process.exit(1);
}
if (silent) process.exit(0);
const body = JSON.stringify(slurp ? [fixture.body ?? null] : (fixture.body ?? null));
if (jq === undefined) {
  process.stdout.write(body + "\\n");
  process.exit(0);
}
const result = spawnSync("jq", ["-r", jq], { input: body, encoding: "utf8" });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.status ?? 1);
`;

/** Logs its arguments to <name>-calls.jsonl and answers from <name>-answer.json; <name> is the command. */
const ANSWER_STUB = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const { basename } = require("node:path");
const dir = process.env.WORKFLOW_STUB_DIR;
const name = basename(process.argv[1]);
appendFileSync(dir + "/" + name + "-calls.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");
const answer = JSON.parse(readFileSync(dir + "/" + name + "-answer.json", "utf8"));
process.stdout.write(answer.stdout ?? "");
process.stderr.write(answer.stderr ?? "");
process.exit(answer.status);
`;

const DOCKER_STUB = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const dir = process.env.WORKFLOW_STUB_DIR;
const args = process.argv.slice(2);
appendFileSync(dir + "/docker-calls.jsonl", JSON.stringify(args) + "\\n");
const answer = JSON.parse(readFileSync(dir + "/docker-answer.json", "utf8"));
const fail = (message) => {
  process.stderr.write("docker stub: " + message + "\\n");
  process.exit(2);
};
const mounts = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "-v") {
    const [host, target] = args[++i].split(":");
    mounts.push({ host, target });
  }
}
const hostPath = (path) => {
  const mount = mounts
    .filter((m) => path === m.target || path.startsWith(m.target + "/"))
    .sort((a, b) => b.target.length - a.target.length)[0];
  if (mount === undefined) fail("no mount for " + path);
  return mount.host + path.slice(mount.target.length);
};
if (answer.report !== undefined) {
  const flag = args.find((arg) => arg.startsWith("--report-path="));
  if (flag === undefined) fail("a report needs --report-path=");
  const gitDir = hostPath(args[args.length - 1]);
  const report = JSON.stringify(answer.report).replace(/<rev:([^>]+)>/g, (_, ref) => {
    const rev = spawnSync("git", ["--git-dir", gitDir, "rev-parse", "--verify", ref], { encoding: "utf8" });
    if (rev.status !== 0) fail("cannot resolve " + ref + " in " + gitDir + ": " + rev.stderr);
    return rev.stdout.trim();
  });
  writeFileSync(hostPath(flag.slice("--report-path=".length)), report);
}
process.stdout.write(answer.stdout ?? "");
process.stderr.write(answer.stderr ?? "");
process.exit(answer.status);
`;

/** Commands no step may reach for real; each stub says so on stderr and exits 127. git and docker can be stubbed. */
const REFUSED_COMMANDS = ["git", "npx", "curl", "docker"] as const;
const REFUSED_STUB = `#!/bin/sh
echo "workflow-steps: $(basename "$0") is not stubbed" >&2
exit 127
`;

/** The repository root: this file is tools/code-reviewer/tests/helpers/workflow-steps.ts. */
const REPO_ROOT = resolve(import.meta.dirname, "../../../..");

/** The steps of `file` (repo-relative): every job's steps of a workflow, or the steps of a composite action. */
export function loadSteps(file: string): WorkflowStep[] {
  const doc = parse(readFileSync(join(REPO_ROOT, file), "utf8")) as {
    jobs?: Record<string, { steps?: WorkflowStep[] }>;
    runs?: { steps?: WorkflowStep[] };
  };
  if (doc.runs?.steps) return doc.runs.steps;
  return Object.values(doc.jobs ?? {}).flatMap((job) => job.steps ?? []);
}

/** Reads a JSON-lines log, or `[]` when nothing was logged. */
function readLines<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

/** `GITHUB_OUTPUT` in its single-line `key=value` form. */
function readOutputs(path: string): Record<string, string> {
  const outputs: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
    const eq = line.indexOf("=");
    outputs[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return outputs;
}

/** Runs the `run:` block of the step called `name` in `file` (see the module comment). */
export function runStep(file: string, name: string, options: StepOptions = {}): StepResult {
  const step = loadSteps(file).find((candidate) => candidate.name === name);
  if (step?.run === undefined)
    throw new Error(`no step with a run block named ${JSON.stringify(name)} in ${file}`);
  const isAction = file.endsWith("action.yml");

  const dir = mkdtempSync(join(tmpdir(), "workflow-step-"));
  try {
    const bin = join(dir, "bin");
    const runnerTemp = join(dir, "runner-temp");
    mkdirSync(bin);
    mkdirSync(runnerTemp);
    const stubs: Record<string, string> = { gh: GH_STUB, npm: ANSWER_STUB };
    for (const command of REFUSED_COMMANDS) stubs[command] = REFUSED_STUB;
    if (options.git === "system") delete stubs.git;
    else if (options.git !== undefined) stubs.git = ANSWER_STUB;
    if (options.docker !== undefined) stubs.docker = DOCKER_STUB;
    for (const [command, stub] of Object.entries(stubs)) {
      writeFileSync(join(bin, command), stub);
      chmodSync(join(bin, command), 0o755);
    }
    writeFileSync(join(dir, "gh-fixtures.json"), JSON.stringify(options.gh ?? []));
    writeFileSync(join(dir, "npm-answer.json"), JSON.stringify(options.npm ?? { status: 0 }));
    if (typeof options.git === "object")
      writeFileSync(join(dir, "git-answer.json"), JSON.stringify(options.git));
    if (options.docker !== undefined)
      writeFileSync(join(dir, "docker-answer.json"), JSON.stringify(options.docker));
    for (const [path, content] of Object.entries(options.files ?? {})) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    const outputFile = join(dir, "github-output");
    const summaryFile = join(dir, "step-summary");
    writeFileSync(outputFile, "");
    writeFileSync(summaryFile, "");
    const script = join(dir, "step.sh");
    writeFileSync(script, step.run);

    const env: Record<string, string> = {
      PATH: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      HOME: dir,
      WORKFLOW_STUB_DIR: dir,
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
      RUNNER_TEMP: runnerTemp,
    };
    if (options.git === "system") env.GIT_CONFIG_NOSYSTEM = "1";
    if (isAction) {
      const root = join(dir, "reviewer-root");
      const actionPath = join(root, ".github/actions/ai-reviewer");
      mkdirSync(actionPath, { recursive: true });
      mkdirSync(join(root, "tools/code-reviewer"), { recursive: true });
      const diffFile = join(dir, "pr.diff");
      writeFileSync(diffFile, options.diff ?? "");
      Object.assign(env, {
        GITHUB_ACTION_PATH: actionPath,
        REVIEWER_ROOT: root,
        DIFF_FILE: diffFile,
      });
    }
    Object.assign(env, typeof options.env === "function" ? options.env(dir) : (options.env ?? {}));

    const args = isAction ? ["--noprofile", "--norc", "-eo", "pipefail", script] : ["-e", script];
    const result = spawnSync("bash", args, { cwd: dir, env, encoding: "utf8", timeout: 30_000 });
    return {
      status: result.status ?? -1,
      stdout: result.stdout,
      stderr: result.stderr,
      outputs: readOutputs(outputFile),
      summary: readFileSync(summaryFile, "utf8"),
      gh: readLines<GhCall>(join(dir, "gh-calls.jsonl")),
      npm: readLines<string[]>(join(dir, "npm-calls.jsonl")),
      git: readLines<string[]>(join(dir, "git-calls.jsonl")),
      docker: readLines<string[]>(join(dir, "docker-calls.jsonl")),
      runnerTemp,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
