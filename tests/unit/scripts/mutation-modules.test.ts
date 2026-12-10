import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  checkScores,
  MARGIN,
  type MutationReport,
  mutateGlobs,
  readModules,
  selectChanged,
} from "../../../scripts/mutation-modules.mjs";
import strykerConfig from "../../../stryker.config.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LIST = `${ROOT}mutation-modules.txt`;

/** Every `*.ts` file (not `*.test.ts`) under a directory entry, as repo-relative paths. */
function filesUnder(dir: string): string[] {
  return readdirSync(`${ROOT}${dir}`, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => `${dir}${name.replaceAll("\\", "/")}`);
}

/** The list with directory entries expanded to their files. */
function expandedList(): string[] {
  return readModules(LIST).flatMap((entry) => (entry.endsWith("/") ? filesUnder(entry) : [entry]));
}

/** A report with one file and the given mutant statuses. */
function reportOf(files: Record<string, string[]>): MutationReport {
  return {
    files: Object.fromEntries(
      Object.entries(files).map(([file, statuses]) => [
        file,
        { mutants: statuses.map((status) => ({ status })) },
      ]),
    ),
  };
}

describe("mutation-modules.txt", () => {
  it("lists only existing files and directories with at least one .ts file", () => {
    const entries = readModules(LIST);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const path = `${ROOT}${entry}`;
      expect(existsSync(path), entry).toBe(true);
      if (entry.endsWith("/")) {
        expect(statSync(path).isDirectory(), entry).toBe(true);
        expect(filesUnder(entry).length, entry).toBeGreaterThan(0);
      } else {
        expect(statSync(path).isFile(), entry).toBe(true);
        expect(entry.endsWith(".ts") && !entry.endsWith(".test.ts"), entry).toBe(true);
      }
    }
  });

  it("does not point at type-only ports, Postgres adapters or tests", () => {
    for (const entry of readModules(LIST)) {
      expect(entry.startsWith("src/ports/"), entry).toBe(false);
      expect(entry.startsWith("src/adapters/pg-"), entry).toBe(false);
      expect(entry.startsWith("tests/"), entry).toBe(false);
    }
  });
});

describe("readModules and mutateGlobs", () => {
  it("skips comments and blank lines", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mutation-modules-")), "list.txt");
    writeFileSync(
      path,
      "# domain\n\nsrc/domain/\n  # indented comment\n  src/config/refund-policy.ts  \n",
    );
    expect(readModules(path)).toEqual(["src/domain/", "src/config/refund-policy.ts"]);
  });

  it("turns a directory into a glob and excludes test files", () =>
    expect(mutateGlobs(["src/domain/", "src/config/refund-policy.ts"])).toEqual([
      "src/domain/**/*.ts",
      "src/config/refund-policy.ts",
      "!**/*.test.ts",
    ]));
});

describe("selectChanged", () => {
  const entries = ["src/domain/", "src/config/refund-policy.ts"];

  it("keeps a listed file and drops a file outside the list", () =>
    expect(selectChanged(entries, ["src/config/refund-policy.ts", "src/config/env.ts"])).toEqual([
      "src/config/refund-policy.ts",
    ]));

  it("matches a file deeper in a listed directory", () =>
    expect(selectChanged(entries, ["src/domain/sub/deep.ts"])).toEqual(["src/domain/sub/deep.ts"]));

  it("does not match a sibling with the same prefix", () =>
    expect(selectChanged(entries, ["src/domain-extra.ts", "src/domainx/a.ts"])).toEqual([]));

  it("never matches a test file", () =>
    expect(selectChanged(entries, ["src/domain/refund.test.ts"])).toEqual([]));

  it("returns nothing for an empty diff", () => expect(selectChanged(entries, [])).toEqual([]));
});

describe("checkScores", () => {
  // 18 of 20 detected: 90%.
  const strong = [...Array(17).fill("Killed"), "Timeout", "Survived", "NoCoverage"];

  it("rejects a file below baseline minus the margin and accepts one exactly at it", () => {
    const report = reportOf({ "src/a.ts": strong, "src/b.ts": strong });
    const { rows, failed } = checkScores(report, { "src/a.ts": 95.01, "src/b.ts": 95 }, 5);
    expect(failed).toEqual(["src/a.ts"]);
    expect(rows.find((row) => row.file === "src/b.ts")?.ok).toBe(true);
  });

  it("does not reject a file without a baseline entry", () => {
    const { failed, rows } = checkScores(reportOf({ "src/new.ts": ["Survived"] }), {}, 5);
    expect(failed).toEqual([]);
    expect(rows[0]?.threshold).toBeNull();
  });

  it("does not reject a file without valid mutants", () => {
    const { failed, rows } = checkScores(
      reportOf({ "src/a.ts": ["CompileError", "Ignored"] }),
      { "src/a.ts": 80 },
      5,
    );
    expect(failed).toEqual([]);
    expect(rows[0]?.score).toBeNull();
  });

  it("counts Killed and Timeout as detected and ignores errors", () => {
    const { rows } = checkScores(
      reportOf({ "src/a.ts": ["Killed", "Timeout", "Survived", "NoCoverage", "RuntimeError"] }),
      {},
      5,
    );
    expect(rows[0]).toMatchObject({ mutants: 5, killed: 1, timeout: 1, score: 50 });
  });

  it("has a row for every mutated file, with absolute report keys made relative", () => {
    const report = reportOf({ [`${process.cwd()}/src/a.ts`]: strong, "./src/b.ts": strong });
    const { rows } = checkScores(report, {}, MARGIN);
    expect(rows.map((row) => row.file).sort()).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("uses a margin of 5 points", () => expect(MARGIN).toBe(5));
});

describe("mutation-baseline.json", () => {
  it("has exactly one score from 0 to 100 for every listed file", () => {
    const baseline = JSON.parse(readFileSync(`${ROOT}mutation-baseline.json`, "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(baseline).sort()).toEqual(expandedList().sort());
    for (const value of Object.values(baseline)) {
      expect(typeof value).toBe("number");
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });
});

describe("stryker.config.mjs", () => {
  it("mutates the globs from the module list", () =>
    expect(strykerConfig.mutate).toEqual(mutateGlobs(readModules(LIST))));

  it("has a break threshold from 0 to 100", () => {
    expect(strykerConfig.thresholds.break).toBeGreaterThanOrEqual(0);
    expect(strykerConfig.thresholds.break).toBeLessThanOrEqual(100);
  });
});
