import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkScores,
  compareBaselines,
  expandModules,
  MARGIN,
  type MutationReport,
  mutateGlobs,
  readModules,
  selectChanged,
  selectForPr,
  TRIGGER_PATHS,
} from "../../../scripts/mutation-modules.mjs";
import strykerConfig from "../../../stryker.config.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LIST = `${ROOT}mutation-modules.txt`;

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "mutation-modules-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

/** Writes empty files at the given paths under `root`, creating their directories. */
function touch(root: string, paths: readonly string[]): void {
  for (const path of paths) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "");
  }
}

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
    const path = join(tmp, "list.txt");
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

  it("rejects a file without a baseline entry and says why", () => {
    const { failed, rows } = checkScores(reportOf({ "src/new.ts": ["Killed"] }), {}, 5);
    expect(failed).toEqual(["src/new.ts"]);
    expect(rows[0]).toMatchObject({ threshold: null, ok: false, reason: "no baseline" });
  });

  it("rejects a file without valid mutants when its baseline is positive", () => {
    const { failed, rows } = checkScores(
      reportOf({ "src/a.ts": ["CompileError", "RuntimeError"] }),
      { "src/a.ts": 80 },
      5,
    );
    expect(failed).toEqual(["src/a.ts"]);
    expect(rows[0]).toMatchObject({ score: null, ok: false, reason: "no valid mutants" });
  });

  it("accepts a file without valid mutants when its baseline is 0", () => {
    const { failed, rows } = checkScores(
      reportOf({ "src/a.ts": ["Ignored", "Ignored"] }),
      { "src/a.ts": 0 },
      5,
    );
    expect(failed).toEqual([]);
    expect(rows[0]).toMatchObject({ score: null, ok: true, reason: null });
  });

  it("rejects a requested file that is missing from the report", () => {
    const report = reportOf({ "src/a.ts": strong });
    const baseline = { "src/a.ts": 80, "src/b.ts": 80 };
    const { failed, rows } = checkScores(report, baseline, 5, ["src/a.ts", "./src/b.ts"]);
    expect(failed).toEqual(["src/b.ts"]);
    expect(rows.find((row) => row.file === "src/b.ts")).toMatchObject({
      mutants: 0,
      score: null,
      baseline: 80,
      ok: false,
      reason: "not in report",
    });
  });

  it("accepts a report that has every requested file", () => {
    const report = reportOf({ "src/a.ts": strong });
    expect(checkScores(report, { "src/a.ts": 80 }, 5, ["src/a.ts"]).failed).toEqual([]);
  });

  it("counts Killed and Timeout as detected and ignores errors", () => {
    const { rows } = checkScores(
      reportOf({ "src/a.ts": ["Killed", "Timeout", "Survived", "NoCoverage", "RuntimeError"] }),
      { "src/a.ts": 50 },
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

describe("expandModules", () => {
  it("lists the .ts files under a directory entry at any depth, without tests, and keeps file entries", () => {
    touch(tmp, [
      "src/domain/b.ts",
      "src/domain/a.ts",
      "src/domain/sub/c.ts",
      "src/domain/a.test.ts",
      "src/domain/notes.md",
      "src/config/refund-policy.ts",
    ]);
    expect(expandModules(["src/domain/", "src/config/refund-policy.ts"], tmp)).toEqual([
      "src/domain/a.ts",
      "src/domain/b.ts",
      "src/domain/sub/c.ts",
      "src/config/refund-policy.ts",
    ]);
  });

  it("fails on a directory entry that does not exist", () =>
    expect(() => expandModules(["src/missing/"], tmp)).toThrow());

  it("expands the real list to the keys of mutation-baseline.json", () => {
    const baseline = JSON.parse(readFileSync(`${ROOT}mutation-baseline.json`, "utf8")) as object;
    expect(expandModules(readModules(LIST), ROOT).sort()).toEqual(Object.keys(baseline).sort());
  });
});

describe("selectForPr", () => {
  const entries = ["src/domain/", "src/config/refund-policy.ts"];
  beforeEach(() =>
    touch(tmp, ["src/domain/a.ts", "src/domain/b.ts", "src/config/refund-policy.ts"]),
  );

  it("selects only the changed listed files when no trigger path changed", () =>
    expect(selectForPr(entries, ["README.md", "src/domain/b.ts"], tmp)).toEqual([
      "src/domain/b.ts",
    ]));

  it("selects the whole expanded list when any trigger path changed", () => {
    for (const trigger of TRIGGER_PATHS) {
      expect(selectForPr(entries, ["README.md", trigger], tmp), trigger).toEqual([
        "src/domain/a.ts",
        "src/domain/b.ts",
        "src/config/refund-policy.ts",
      ]);
    }
  });

  it("has the configuration of the check as trigger paths", () =>
    expect([...TRIGGER_PATHS].sort()).toEqual(
      [
        "mutation-baseline.json",
        "stryker.config.mjs",
        "vitest.stryker.config.ts",
        "vitest.config.ts",
        "mutation-modules.txt",
        "scripts/mutation-modules.mjs",
        "package-lock.json",
        ".github/workflows/mutation.yml",
      ].sort(),
    ));

  it("fails on a selected path with a comma, which Stryker would split", () =>
    expect(() => selectForPr(entries, ["src/domain/a,b.ts"], tmp)).toThrow(/comma/));

  it("ignores a comma in a path that is not selected", () =>
    expect(selectForPr(entries, ["docs/a,b.md"], tmp)).toEqual([]));
});

describe("compareBaselines", () => {
  const expanded = ["src/a.ts", "src/b.ts"];

  it("accepts equal and raised values and new keys", () =>
    expect(
      compareBaselines(
        { "src/a.ts": 70, "src/b.ts": 80 },
        { "src/a.ts": 70, "src/b.ts": 85, "src/c.ts": 1 },
        expanded,
      ),
    ).toEqual([]));

  it("rejects a lowered value", () =>
    expect(
      compareBaselines(
        { "src/a.ts": 70, "src/b.ts": 80 },
        { "src/a.ts": 69.99, "src/b.ts": 80 },
        expanded,
      ),
    ).toEqual([{ file: "src/a.ts", base: 70, head: 69.99 }]));

  it("rejects a removed key whose file is still on the list", () =>
    expect(
      compareBaselines({ "src/a.ts": 70, "src/b.ts": 80 }, { "src/b.ts": 80 }, expanded),
    ).toEqual([{ file: "src/a.ts", base: 70, head: null }]));

  it("accepts a removed key whose file left the list", () =>
    expect(
      compareBaselines({ "src/gone.ts": 70, "src/a.ts": 1 }, { "src/a.ts": 1 }, expanded),
    ).toEqual([]));

  it("rejects a value that is no longer a number", () =>
    expect(compareBaselines({ "src/a.ts": 70 }, { "src/a.ts": "90" }, expanded)).toEqual([
      { file: "src/a.ts", base: 70, head: null },
    ]));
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

  it("has a break no stricter than the lowest per-file threshold, floored to 5 points", () => {
    const baseline = JSON.parse(readFileSync(`${ROOT}mutation-baseline.json`, "utf8")) as Record<
      string,
      number
    >;
    // Files with valid mutants only: a baseline of 0 means no score, as for triage.ts.
    const lowest = Math.min(
      ...Object.values(baseline)
        .filter((value) => value > 0)
        .map((value) => value - MARGIN),
    );
    expect(strykerConfig.thresholds.break).toBe(Math.floor(lowest / 5) * 5);
  });

  it("points tsconfigFile at a file that does not exist, so Stryker leaves tsconfig.json alone", () =>
    expect(existsSync(`${ROOT}${strykerConfig.tsconfigFile}`)).toBe(false));
});
