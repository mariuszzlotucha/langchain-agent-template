import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../support/import-graph.js";
import {
  type FileReader,
  missingGapPlaces,
  missingPaths,
  missingTestNames,
  owaspRowErrors,
  owaspStatusErrors,
  quotedTestNames,
  repoFileReader,
  THREAT_MODEL_DOC,
  uncitedCoveredRows,
  unknownBoldReferences,
} from "../../support/threat-model-doc.js";

/** In-memory reader: a path absent from the map is a missing file. */
const mapReader =
  (files: Record<string, string>): FileReader =>
  (path) =>
    files[path];

describe("docs/THREAT-MODEL.md", () => {
  const doc = readFileSync(join(REPO_ROOT, THREAT_MODEL_DOC), "utf8");
  const read = repoFileReader(REPO_ROOT);

  it("every path in backticks exists", () => {
    expect(missingPaths(doc, read)).toEqual([]);
  });

  it("every quoted test name is in its test file", () => {
    expect(missingTestNames(doc, read)).toEqual([]);
  });

  it("has exactly one OWASP row for each of LLM01–LLM10", () => {
    expect(owaspRowErrors(doc)).toEqual([]);
  });

  it("gives every OWASP row an allowed status", () => {
    expect(owaspStatusErrors(doc)).toEqual([]);
  });

  it("cites a test in every covered OWASP row", () => {
    expect(uncitedCoveredRows(doc)).toEqual([]);
  });

  it("points every gap to a place that exists", () => {
    expect(missingGapPlaces(doc, read)).toEqual([]);
  });

  it("points every bold reference to a row of the threat table", () => {
    expect(unknownBoldReferences(doc)).toEqual([]);
  });
});

/** Risks LLM01–LLM10 for sample maps. */
const RISKS = Array.from({ length: 10 }, (_, index) => `LLM${String(index + 1).padStart(2, "0")}`);

/** A row of a sample map: covered, with a test, a bold threat and a gap. */
const coveredRow = (risk: string) =>
  `| ${risk} Ryzyko | pokryte | **Zwrot** | test „A” w \`tests/a.test.ts\` | T1 |`;

/** A sample document with one boundary, one threat and a map of the given rows. */
const sampleDoc = (rows: string[]) =>
  [
    "# Model zagrożeń",
    "## Granice zaufania",
    "| Granica | Co | Zaufanie | Jak |",
    "|---|---|---|---|",
    "| Narzędzia MCP | x | x | x |",
    "## Tabela zagrożeń",
    "| Zagrożenie | Granica | Skutek | Zabezpieczenie | Luka |",
    "|---|---|---|---|---|",
    "| Zwrot | x | x | x | — |",
    "## OWASP LLM Top 10 (2025)",
    "",
    "| Ryzyko | Status | Zabezpieczenie | Test albo eval | Luka |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    "## Ryzyka szczątkowe",
  ].join("\n");

/** Reader with the three places a gap may point to. */
const placesReader = mapReader({
  "docs/TO-BE-DISCUSSED.md": "## T1. Pytanie\n## T33. Inne",
  "docs/REJECTED.md": "| # | Pozycja |\n| R1 | Pozycja |",
  "docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md": "## Zadanie 11.8: Zadanie",
});

describe("OWASP map checks", () => {
  const complete = RISKS.map(coveredRow);

  it("accepts a complete map whose references exist", () => {
    const doc = sampleDoc(complete);
    expect(owaspRowErrors(doc)).toEqual([]);
    expect(owaspStatusErrors(doc)).toEqual([]);
    expect(uncitedCoveredRows(doc)).toEqual([]);
    expect(missingGapPlaces(doc, placesReader)).toEqual([]);
    expect(unknownBoldReferences(doc)).toEqual([]);
  });

  it("reports a document without the OWASP section", () => {
    expect(owaspRowErrors("# Model zagrożeń\n## Tabela zagrożeń")).toEqual([
      "docs/THREAT-MODEL.md:1: no section ## OWASP LLM Top 10 (2025)",
    ]);
  });

  it("reports a missing LLM07 row with the risk number", () => {
    const errors = owaspRowErrors(sampleDoc(complete.filter((row) => !row.includes("LLM07"))));
    expect(errors).toEqual(["docs/THREAT-MODEL.md:10: LLM07: no row in the OWASP map"]);
  });

  it("reports a second row of a risk and a row out of order", () => {
    expect(owaspRowErrors(sampleDoc([...complete, coveredRow("LLM03")]))).toEqual([
      "docs/THREAT-MODEL.md:24: LLM03: second row",
    ]);
    const swapped = [complete[1] ?? "", complete[0] ?? "", ...complete.slice(2)];
    expect(owaspRowErrors(sampleDoc(swapped))).toEqual([
      "docs/THREAT-MODEL.md:14: LLM02: out of order, expected LLM01",
    ]);
  });

  it("reports a status outside the list with the risk number and the status", () => {
    const rows = complete.map((row) =>
      row.replace("| LLM05 Ryzyko | pokryte", "| LLM05 Ryzyko | ok"),
    );
    const errors = owaspStatusErrors(sampleDoc(rows));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("docs/THREAT-MODEL.md:18");
    expect(errors[0]).toContain("LLM05");
    expect(errors[0]).toContain('"ok"');
  });

  it("reports a covered row without a quoted test, and accepts a gap row without one", () => {
    const rows = complete.map((row) =>
      row
        .replace(
          "| LLM02 Ryzyko | pokryte | **Zwrot** | test „A” w `tests/a.test.ts`",
          "| LLM02 Ryzyko | pokryte | **Zwrot** | `tests/a.test.ts`",
        )
        .replace(
          "| LLM07 Ryzyko | pokryte | **Zwrot** | test „A” w `tests/a.test.ts`",
          "| LLM07 Ryzyko | luka | **Zwrot** | brak",
        ),
    );
    const errors = uncitedCoveredRows(sampleDoc(rows));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("docs/THREAT-MODEL.md:15");
    expect(errors[0]).toContain("LLM02");
    expect(errors[0]).toContain("pokryte");
  });

  it("reports a reference to task 11.99 with the risk number and the reference", () => {
    const rows = complete.map((row) =>
      row.startsWith("| LLM07") ? row.replace("| T1 |", "| 11.99 |") : row,
    );
    const errors = missingGapPlaces(sampleDoc(rows), placesReader);
    expect(errors).toEqual([
      'docs/THREAT-MODEL.md:20: LLM07: 11.99 has no "## Zadanie 11.99:" in docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md',
    ]);
  });

  it("reports a missing T<n> and R<n>, and does not take T33 for T3", () => {
    const rows = complete.map((row) =>
      row.startsWith("| LLM04") ? row.replace("| T1 |", "| T3, R2, 11.8 |") : row,
    );
    const errors = missingGapPlaces(sampleDoc(rows), placesReader);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("LLM04: T3");
    expect(errors[0]).toContain("docs/TO-BE-DISCUSSED.md");
    expect(errors[1]).toContain("LLM04: R2");
    expect(errors[1]).toContain("docs/REJECTED.md");
  });

  it("reports a partial row without a gap reference", () => {
    const rows = complete.map((row) =>
      row.startsWith("| LLM09")
        ? row.replace("pokryte", "częściowo").replace("| T1 |", "| — |")
        : row,
    );
    const errors = missingGapPlaces(sampleDoc(rows), placesReader);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("LLM09: status częściowo without T<n>, R<n> or 11.<n>");
  });

  it("reports a bold name that is not in the threat table, and accepts a boundary", () => {
    const rows = complete.map((row) =>
      row
        .replace("| LLM03 Ryzyko | pokryte | **Zwrot**", "| LLM03 Ryzyko | pokryte | **Zwrot zły**")
        .replace(
          "| LLM06 Ryzyko | pokryte | **Zwrot**",
          "| LLM06 Ryzyko | pokryte | **Zwrot**, granica **Narzędzia MCP**",
        ),
    );
    const errors = unknownBoldReferences(sampleDoc(rows));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("docs/THREAT-MODEL.md:16");
    expect(errors[0]).toContain("LLM03");
    expect(errors[0]).toContain("**Zwrot zły**");
  });

  it("reports a map row without a bold reference", () => {
    const rows = complete.map((row) =>
      row.replace("| LLM08 Ryzyko | pokryte | **Zwrot**", "| LLM08 Ryzyko | pokryte | zwrot"),
    );
    expect(unknownBoldReferences(sampleDoc(rows))).toEqual([
      "docs/THREAT-MODEL.md:21: LLM08: no bold threat or boundary in the safeguard column",
    ]);
  });

  it("reports a row whose cells a pipe has shifted, and reads a row without the closing pipe", () => {
    const rows = complete.map((row) =>
      row.startsWith("| LLM02")
        ? row.replace("**Zwrot**", "**Zwrot** `a|b`")
        : row.startsWith("| LLM03")
          ? row.replace(/ \|$/, "")
          : row,
    );
    const doc = sampleDoc(rows);
    expect(owaspRowErrors(doc)).toEqual([
      'docs/THREAT-MODEL.md:15: LLM02: 6 cells, expected 5 (a "|" inside a cell?)',
    ]);
    expect(missingGapPlaces(doc, placesReader)).toEqual([]);
  });

  it("reports a covered row that cites only an integration test", () => {
    const rows = complete.map((row) =>
      row.startsWith("| LLM06")
        ? row.replace("tests/a.test.ts", "tests/integration/a.test.ts")
        : row,
    );
    const errors = uncitedCoveredRows(sampleDoc(rows));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("LLM06");
    expect(errors[0]).toContain("npm test");
  });

  it("checks the gap column of the threat table, and not numbers like 1.11.2", () => {
    const doc = sampleDoc(complete).replace(
      "| Zwrot | x | x | x | — |",
      "| Zwrot | x | x | x | Wersja 1.11.2, T-1001, RF14. Decyzja: T999. |",
    );
    expect(missingGapPlaces(doc, placesReader)).toEqual([
      'docs/THREAT-MODEL.md:9: threat „Zwrot”: T999 has no "## T999." in docs/TO-BE-DISCUSSED.md',
    ]);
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

  it("reports a name that is only the prefix of a longer test name", () => {
    const doc = "test „pins every action” w `tests/x.test.ts`.";
    const source = 'it("pins every action to a full commit SHA")';
    expect(missingTestNames(doc, mapReader({ "tests/x.test.ts": source }))).toEqual([
      "docs/THREAT-MODEL.md:1: test „pins every action” is not in tests/x.test.ts",
    ]);
  });

  it("accepts a name after a test.each placeholder, and not after plain text", () => {
    const doc = "testy „keeps t1” i „gone” w `tests/x.test.ts`.";
    const source = 'it.each(rows)("%s: keeps t1"); it("not gone")';
    expect(missingTestNames(doc, mapReader({ "tests/x.test.ts": source }))).toEqual([
      "docs/THREAT-MODEL.md:1: test „gone” is not in tests/x.test.ts",
    ]);
  });

  it("accepts a name in single quotes, backticks and a test.each row", () => {
    const doc = "testy „a”, „b” i „c” w `tests/x.test.ts`.";
    const source = 'it(\'a\'); it(`b`); test.each([["c", 1]])("%s")';
    expect(missingTestNames(doc, mapReader({ "tests/x.test.ts": source }))).toEqual([]);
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

  it("checks a path with a line suffix or an anchor without the suffix", () => {
    const doc = "`src/gone.ts:12`, `src/a.ts:3`, `src/a.ts#L3`";
    expect(missingPaths(doc, mapReader({ "src/a.ts": "" }))).toEqual([
      "docs/THREAT-MODEL.md:1: path src/gone.ts does not exist",
    ]);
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
