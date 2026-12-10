import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../support/import-graph.js";
import {
  type FileReader,
  missingPaths,
  missingTestNames,
  quotedTestNames,
  repoFileReader,
} from "../../support/threat-model-doc.js";

const DOC = "docs/THREAT-MODEL.md";

/** In-memory reader: a path absent from the map is a missing file. */
const mapReader =
  (files: Record<string, string>): FileReader =>
  (path) =>
    files[path];

describe("docs/THREAT-MODEL.md", () => {
  const doc = readFileSync(join(REPO_ROOT, DOC), "utf8");
  const read = repoFileReader(REPO_ROOT);

  it("every path in backticks exists", () => {
    expect(missingPaths(doc, read)).toEqual([]);
  });

  it("every quoted test name is in its test file", () => {
    expect(missingTestNames(doc, read)).toEqual([]);
  });
});

describe("threat model checks", () => {
  it("gives two names before one test path two pairs with the same file", () => {
    expect(quotedTestNames("testy „A” i „B” w `tests/x.test.ts`.")).toEqual([
      { line: 1, name: "A", file: "tests/x.test.ts" },
      { line: 1, name: "B", file: "tests/x.test.ts" },
    ]);
  });

  it("gives each name the first test path after it in the line", () => {
    expect(
      quotedTestNames("„A” w `src/a.ts`, `tests/a.test.ts`, „B” w `tests/b.contract.ts`."),
    ).toEqual([
      { line: 1, name: "A", file: "tests/a.test.ts" },
      { line: 1, name: "B", file: "tests/b.contract.ts" },
    ]);
  });

  it("gives no pair for a quote without a test path after it in the line", () => {
    expect(quotedTestNames("`tests/x.test.ts` i sekcja „Ryzyka szczątkowe”.\n„A”")).toEqual([]);
  });

  it("reports a name missing from its test file with the line, the name and the file", () => {
    const doc = "intro\ntest „does not exist” w `tests/x.test.ts`.";
    const errors = missingTestNames(doc, mapReader({ "tests/x.test.ts": 'it("exists")' }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("docs/THREAT-MODEL.md:2");
    expect(errors[0]).toContain("does not exist");
    expect(errors[0]).toContain("tests/x.test.ts");
  });

  it("accepts a name that is in its test file", () => {
    const doc = "test „exists” w `tests/x.test.ts`.";
    expect(missingTestNames(doc, mapReader({ "tests/x.test.ts": 'it("exists")' }))).toEqual([]);
  });

  it("reports a quoted name whose test file is missing", () => {
    const errors = missingTestNames("test „A” w `tests/gone.test.ts`.", mapReader({}));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("„A”");
    expect(errors[0]).toContain("tests/gone.test.ts");
  });

  it("reports every missing path with its line, and only paths under known roots", () => {
    const doc = "`src/a.ts` i `src/gone.ts`\n`tests/gone.test.ts`, `README.md`, `.github/x.yml`";
    const errors = missingPaths(doc, mapReader({ "src/a.ts": "" }));
    expect(errors).toEqual([
      "docs/THREAT-MODEL.md:1: path src/gone.ts does not exist",
      "docs/THREAT-MODEL.md:2: path tests/gone.test.ts does not exist",
      "docs/THREAT-MODEL.md:2: path .github/x.yml does not exist",
    ]);
  });
});
