import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * Proof for the Claude Code hooks in `.claude/`. Each case pipes a payload into the real
 * script inside a throwaway git repo. Only `npx` is stubbed: it flags markers instead of
 * running Biome, Vitest and tsc, so the test is fast and never runs Vitest inside Vitest.
 * Exit 2 + stderr is the only signal Claude sees (see `.claude/settings.json`).
 */

const HOOKS_SRC = resolve(import.meta.dirname, "../../../.claude");

const NPX_STUB = `#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
[ "$1" = "--no-install" ] && shift
tool=$1; shift
if [ "$tool" = "$STUB_MISSING" ]; then echo "npm error could not determine executable to run" >&2; exit 1; fi
case "$tool" in
  biome)
    shift 2; rc=0
    for f in "$@"; do if grep -q LINT_ERROR "$f"; then echo "$f: lint/LINT_ERROR"; rc=1; fi; done
    exit $rc ;;
  vitest)
    if grep -rqs --include='*.ts' TEST_FAIL .; then echo "FAIL TEST_FAIL"; exit 1; fi; exit 0 ;;
  tsc)
    if grep -rqs --include='*.ts' TYPE_ERROR .; then echo "a.ts(1,1): error TS2322: TYPE_ERROR"; exit 2; fi; exit 0 ;;
  *) echo "npm error could not determine executable to run" >&2; exit 1 ;;
esac
`;

type Hook = "lint-edited-file.sh" | "related-tests.sh" | "end-of-turn.sh";
type Result = { status: number | null; stderr: string; stdout: string };

let tmp: string;
let repo: string;
let bin: string;
let log: string;

function git(cwd: string, ...args: string[]): void {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`git ${args.join(" ")}: ${res.stderr}`);
}

function newRepo(dir: string, withHooks: boolean): void {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "test");
  git(dir, "config", "commit.gpgsign", "false");
  if (withHooks) cpSync(HOOKS_SRC, join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, "clean.ts"), "export const ok = 1;\n");
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
}

function run(
  hook: Hook,
  payload: unknown,
  opts: { cwd?: string; env?: Record<string, string> } = {},
): Result {
  const input = typeof payload === "string" ? payload : JSON.stringify(payload);
  const res = spawnSync("bash", [join(repo, ".claude/hooks", hook)], {
    cwd: opts.cwd ?? repo,
    input,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      TMPDIR: tmp,
      STUB_LOG: log,
      STUB_MISSING: "",
      CLAUDE_PROJECT_DIR: repo,
      ...opts.env,
    },
  });
  return { status: res.status, stderr: res.stderr, stdout: res.stdout };
}

const edit = (file: string, cwd = repo) => ({
  tool_name: "Edit",
  cwd,
  tool_input: { file_path: file },
});
const stop = (active = false, cwd = repo) => ({ cwd, stop_hook_active: active, session_id: "s1" });

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "agent-hooks-"));
  repo = join(tmp, "repo");
  bin = join(tmp, "bin");
  log = join(tmp, "npx.log");
  mkdirSync(bin);
  writeFileSync(join(bin, "npx"), NPX_STUB);
  chmodSync(join(bin, "npx"), 0o755);
  writeFileSync(log, "");
  newRepo(repo, true);
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("lint-edited-file.sh (PostToolUse)", () => {
  it("blocks a file with a lint error and names it", () => {
    writeFileSync(join(repo, "bad.ts"), "// LINT_ERROR\n");
    const res = run("lint-edited-file.sh", edit(join(repo, "bad.ts")));
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("bad.ts");
    expect(res.stderr).toContain("LINT_ERROR");
  });

  it("passes a clean file without output", () => {
    const res = run("lint-edited-file.sh", edit(join(repo, "clean.ts")));
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");
  });

  it.each([
    ["uncovered type", { tool_input: { file_path: "README.md" } }],
    ["missing file", { tool_input: { file_path: "/nonexistent/x.ts" } }],
    ["empty payload", {}],
    ["no path", { tool_name: "Bash", tool_input: { command: "ls" } }],
    ["not json", "not json"],
  ])("passes on %s", (_name, payload) => {
    expect(run("lint-edited-file.sh", payload).status).toBe(0);
  });

  it("resolves a relative path against the payload cwd", () => {
    writeFileSync(join(repo, "bad.ts"), "// LINT_ERROR\n");
    expect(run("lint-edited-file.sh", edit("bad.ts")).status).toBe(2);
  });

  it("checks the session checkout, not a stale CLAUDE_PROJECT_DIR", () => {
    const other = join(tmp, "other");
    newRepo(other, false);
    writeFileSync(join(other, "clean.ts"), "// LINT_ERROR\n");
    const res = run("lint-edited-file.sh", edit(join(repo, "clean.ts")), {
      env: { CLAUDE_PROJECT_DIR: other },
    });
    expect(res.status).toBe(0);
  });

  it("skips a broken file from another repository", () => {
    const other = join(tmp, "other");
    newRepo(other, false);
    writeFileSync(join(other, "bad.ts"), "// LINT_ERROR\n");
    expect(run("lint-edited-file.sh", edit(join(other, "bad.ts"))).status).toBe(0);
  });

  it("fails visibly when Biome is not installed", () => {
    const res = run("lint-edited-file.sh", edit(join(repo, "clean.ts")), {
      env: { STUB_MISSING: "biome" },
    });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("could not determine executable");
  });
});

describe("related-tests.sh (PostToolUse)", () => {
  it("blocks when a related test fails", () => {
    writeFileSync(join(repo, "a.test.ts"), "// TEST_FAIL\n");
    const res = run("related-tests.sh", edit(join(repo, "a.test.ts")));
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("TEST_FAIL");
  });

  it("runs only the unit project", () => {
    run("related-tests.sh", edit(join(repo, "clean.ts")));
    expect(readFileSync(log, "utf8")).toContain("--project unit");
  });

  it.each([
    ["clean file", { tool_input: { file_path: "clean.ts" } }],
    ["json file", { tool_input: { file_path: "package.json" } }],
    ["empty payload", {}],
    ["not json", "not json"],
  ])("passes on %s", (_name, payload) => {
    expect(run("related-tests.sh", payload).status).toBe(0);
  });

  it("fails visibly when Vitest is not installed", () => {
    const res = run("related-tests.sh", edit(join(repo, "clean.ts")), {
      env: { STUB_MISSING: "vitest" },
    });
    expect(res.status).toBe(2);
  });
});

describe("end-of-turn.sh (Stop)", () => {
  it("passes without running any check when nothing changed", () => {
    expect(run("end-of-turn.sh", stop()).status).toBe(0);
    expect(readFileSync(log, "utf8")).toBe("");
  });

  it("blocks a lint error written without a per-edit payload and names the file", () => {
    writeFileSync(join(repo, "shell-written.ts"), "// LINT_ERROR\n");
    const res = run("end-of-turn.sh", stop());
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("shell-written.ts");
  });

  it("blocks a red unit test in an unchanged file once the tree is dirty", () => {
    writeFileSync(join(repo, "a.test.ts"), "// TEST_FAIL\n");
    git(repo, "add", "a.test.ts");
    git(repo, "commit", "-q", "-m", "red test");
    writeFileSync(join(repo, "clean.ts"), "export const ok = 2;\n");
    const res = run("end-of-turn.sh", stop());
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("Unit tests fail");
  });

  it("blocks a type error", () => {
    writeFileSync(join(repo, "types.ts"), "// TYPE_ERROR\n");
    const res = run("end-of-turn.sh", stop());
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("TS2322");
  });

  it("lets the agent finish on the retry even when the error remains", () => {
    writeFileSync(join(repo, "bad.ts"), "// LINT_ERROR\n");
    expect(run("end-of-turn.sh", stop(true)).status).toBe(0);
  });

  it("passes a dirty but clean tree", () => {
    writeFileSync(join(repo, "clean.ts"), "export const ok = 2;\n");
    const res = run("end-of-turn.sh", stop());
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");
  });

  it("sweeps a sibling worktree registered by the per-edit hook", () => {
    const wt = join(tmp, "wt");
    git(repo, "worktree", "add", "-q", wt, "-b", "wt");
    writeFileSync(join(wt, "bad.ts"), "// LINT_ERROR\n");
    run("lint-edited-file.sh", { ...edit(join(wt, "bad.ts")), session_id: "s1" });
    const res = run("end-of-turn.sh", stop());
    expect(res.status).toBe(2);
    expect(res.stderr).toContain(wt);
  });

  it("fails visibly when tsc is not installed", () => {
    writeFileSync(join(repo, "clean.ts"), "export const ok = 2;\n");
    const res = run("end-of-turn.sh", stop(), { env: { STUB_MISSING: "tsc" } });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("Typecheck fails");
  });
});

describe(".claude/settings.json commands", () => {
  it("reach the scripts from a worktree with a stale CLAUDE_PROJECT_DIR", () => {
    const wt = join(tmp, "wt");
    git(repo, "worktree", "add", "-q", wt, "-b", "wt");
    const settings: unknown = JSON.parse(readFileSync(join(repo, ".claude/settings.json"), "utf8"));
    const commands = JSON.stringify(settings).match(/"command":"((?:[^"\\]|\\.)*)"/g) ?? [];
    expect(commands).toHaveLength(3);
    for (const raw of commands) {
      const command: string = JSON.parse(`{${raw}}`).command;
      const res = spawnSync("sh", ["-c", command], {
        cwd: wt,
        input: "{}",
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH ?? ""}`,
          TMPDIR: tmp,
          STUB_LOG: log,
          CLAUDE_PROJECT_DIR: "/nonexistent",
        },
      });
      expect(res.status, `${command}: ${res.stderr}`).toBe(0);
    }
  });
});
