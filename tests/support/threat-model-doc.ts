import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Checks of `docs/THREAT-MODEL.md`. Each check takes the document text (and, when it looks at
 * other files, a file reader) and returns a list of errors, empty when the document agrees
 * with the repository. Errors start with `docs/THREAT-MODEL.md:<line>:`, so a fix needs no searching.
 */

/** Reads a repository file. `undefined` means the path does not exist; a directory reads as "". */
export type FileReader = (path: string) => string | undefined;

/** A quoted test name and the test file it belongs to. */
type QuotedTestName = { line: number; name: string; file: string };

export const THREAT_MODEL_DOC = "docs/THREAT-MODEL.md";

/**
 * A repository path in backticks: the text up to the first colon, space or `#`, so
 * `src/a.ts:12` and `src/a.ts#L3` check `src/a.ts`.
 */
const REPO_PATH = /`((?:src|tests|docs|evals|scripts|tools|\.github)\/[^`: #]+)[^`]*`/g;

/** A path in backticks to a test or a contract test. */
const TEST_PATH = /`([^`\s]+\.(?:test|contract)\.ts)`/g;

/** A Polish quote „…”, without nested quotes. */
const QUOTE = /„([^„”]*)”/g;

/** Reader of files under `root`, for the checks of the real document. */
export function repoFileReader(root: string): FileReader {
  return (path) => {
    const full = join(root, path);
    if (!existsSync(full)) return undefined;
    return statSync(full).isFile() ? readFileSync(full, "utf8") : "";
  };
}

/** Lines of the document with their 1-based numbers. */
function docLines(doc: string): { line: number; text: string }[] {
  return doc.split("\n").map((text, index) => ({ line: index + 1, text }));
}

/** Prefix of every error: the document and the line. */
function at(line: number): string {
  return `${THREAT_MODEL_DOC}:${line}:`;
}

/** Every path in backticks under a known root that the reader does not find. */
export function missingPaths(doc: string, read: FileReader): string[] {
  const errors: string[] = [];
  for (const { line, text } of docLines(doc)) {
    for (const [, path = ""] of text.matchAll(REPO_PATH)) {
      if (read(path) === undefined) errors.push(`${at(line)} path ${path} does not exist`);
    }
  }
  return errors;
}

/**
 * Pairs (name, test file) of a document. In one line, the text in „…” belongs to the first
 * test path in backticks after it. A quote with no test path after it is not a test name.
 */
export function quotedTestNames(doc: string): QuotedTestName[] {
  const pairs: QuotedTestName[] = [];
  for (const { line, text } of docLines(doc)) {
    const testPaths = [...text.matchAll(TEST_PATH)].map((match) => ({
      index: match.index,
      file: match[1] ?? "",
    }));
    for (const quote of text.matchAll(QUOTE)) {
      const end = quote.index + quote[0].length;
      const testPath = testPaths.find((path) => path.index >= end);
      if (testPath !== undefined) pairs.push({ line, name: quote[1] ?? "", file: testPath.file });
    }
  }
  return pairs;
}

/** A `test.each` placeholder: `%s`, `$name` or `${expression}`. */
const PLACEHOLDER = String.raw`(?:%[sdifjo#%]|\$[\w.]+|\$\{[^}\n]*\})`;

/**
 * The name as a whole string literal in a test file: between `"`, `'` or backticks. Text
 * before or after the name counts only with a `test.each` placeholder in it (`"%s: name"`),
 * so the prefix of a longer test name does not count.
 */
function hasStringLiteral(source: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return ['"', "'", "`"].some((quote) => {
    const other = `[^${quote}\\n]*`;
    const around = `(?:${other}${PLACEHOLDER}${other})?`;
    return new RegExp(`${quote}${around}${escaped}${around}${quote}`).test(source);
  });
}

/** Every quoted test name that is not a string literal in its test file, or whose file is missing. */
export function missingTestNames(doc: string, read: FileReader): string[] {
  const errors: string[] = [];
  for (const { line, name, file } of quotedTestNames(doc)) {
    const source = read(file);
    if (source === undefined) {
      errors.push(`${at(line)} test „${name}”: file ${file} does not exist`);
    } else if (!hasStringLiteral(source, name)) {
      errors.push(`${at(line)} test „${name}” is not in ${file}`);
    }
  }
  return errors;
}

/** Heading of the OWASP map section. */
const OWASP_SECTION = "## OWASP LLM Top 10 (2025)";

/** The ten risks of the OWASP Top 10 for LLM Applications 2025, in order. */
const OWASP_RISKS = [
  "LLM01",
  "LLM02",
  "LLM03",
  "LLM04",
  "LLM05",
  "LLM06",
  "LLM07",
  "LLM08",
  "LLM09",
  "LLM10",
] as const;

/** Statuses a row of the map may have. */
const OWASP_STATUSES = ["pokryte", "częściowo", "luka"] as const;

/** Columns of the map: risk, status, safeguard, test or eval, gap. */
const OWASP_COLUMNS = 5;

/** Heading of the threat table. */
const THREAT_TABLE = "## Tabela zagrożeń";

/** A row of the map: the risk number and the cells after the first one. */
type OwaspRow = {
  line: number;
  cellCount: number;
  risk: string;
  status: string;
  safeguard: string;
  evidence: string;
  gap: string;
};

/** Where a gap reference must have its anchor: the file and the line start. */
const GAP_PLACES: { pattern: RegExp; file: string; anchor: (ref: string) => string }[] = [
  { pattern: /^T\d+$/, file: "docs/TO-BE-DISCUSSED.md", anchor: (ref) => `## ${ref}.` },
  { pattern: /^R\d+$/, file: "docs/REJECTED.md", anchor: (ref) => `| ${ref} |` },
  {
    pattern: /^11\.\d+$/,
    file: "docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md",
    anchor: (ref) => `## Zadanie ${ref}:`,
  },
];

/** A gap reference: a decision point, a rejected item or a task of stage 11. */
const GAP_REF = /(?<![\w.])(?:T\d+|R\d+|11\.\d+)(?!\w|\.\d)/g;

/** Text in bold. */
const BOLD = /\*\*([^*]+)\*\*/g;

/** Lines of the section under `heading`, up to the next `## ` heading. */
function sectionLines(doc: string, heading: string): { line: number; text: string }[] | undefined {
  const lines = docLines(doc);
  const start = lines.findIndex(({ text }) => text.trim() === heading);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(({ text }) => text.startsWith("## "));
  return end === -1 ? rest : rest.slice(0, end);
}

/** Data rows of the tables in `lines`: cells without the header and the separator row. */
function tableRows(lines: { line: number; text: string }[]): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let header = true;
  for (const { line, text } of lines) {
    if (!text.trim().startsWith("|")) {
      header = true;
      continue;
    }
    const cells = text
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (header) {
      header = false;
      continue;
    }
    if (cells.every((cell) => /^:?-*:?$/.test(cell))) continue;
    rows.push({ line, cells });
  }
  return rows;
}

/** Rows of the OWASP map whose first cell starts with `LLM<nn>`, in document order. */
function owaspRows(doc: string): OwaspRow[] {
  const lines = sectionLines(doc, OWASP_SECTION) ?? [];
  return tableRows(lines).flatMap(({ line, cells }) => {
    const risk = /^LLM\d+/.exec(cells[0] ?? "")?.[0];
    if (risk === undefined) return [];
    const [, status = "", safeguard = "", evidence = "", gap = ""] = cells;
    return [{ line, cellCount: cells.length, risk, status, safeguard, evidence, gap }];
  });
}

/**
 * The map exists and has exactly one row for each of LLM01–LLM10, in order. Every row has
 * the five columns of the header: a `|` inside a cell would shift the columns the other checks read.
 */
export function owaspRowErrors(doc: string): string[] {
  const section = docLines(doc).find(({ text }) => text.trim() === OWASP_SECTION);
  if (section === undefined) return [`${at(1)} no section ${OWASP_SECTION}`];
  const rows = owaspRows(doc);
  const errors: string[] = [];
  for (const risk of OWASP_RISKS) {
    const found = rows.filter((row) => row.risk === risk);
    if (found.length === 0) errors.push(`${at(section.line)} ${risk}: no row in the OWASP map`);
    for (const extra of found.slice(1)) errors.push(`${at(extra.line)} ${risk}: second row`);
  }
  for (const row of rows) {
    if (!(OWASP_RISKS as readonly string[]).includes(row.risk)) {
      errors.push(`${at(row.line)} ${row.risk}: not a risk of the OWASP LLM Top 10 (2025)`);
    }
    if (row.cellCount !== OWASP_COLUMNS) {
      errors.push(
        `${at(row.line)} ${row.risk}: ${row.cellCount} cells, expected ${OWASP_COLUMNS} (a "|" inside a cell?)`,
      );
    }
  }
  if (errors.length > 0) return errors;
  const order = rows.findIndex((row, index) => row.risk !== OWASP_RISKS[index]);
  const outOfOrder = rows[order];
  if (outOfOrder !== undefined) {
    errors.push(
      `${at(outOfOrder.line)} ${outOfOrder.risk}: out of order, expected ${OWASP_RISKS[order]}`,
    );
  }
  return errors;
}

/** Every row of the map has a status from `OWASP_STATUSES`. */
export function owaspStatusErrors(doc: string): string[] {
  return owaspRows(doc)
    .filter((row) => !(OWASP_STATUSES as readonly string[]).includes(row.status))
    .map(
      (row) =>
        `${at(row.line)} ${row.risk}: status "${row.status}" is not one of ${OWASP_STATUSES.join(", ")}`,
    );
}

/**
 * Every `pokryte` row quotes at least one test name with its test file in the test column, and
 * at least one of those files runs in `npm test` (the unit project leaves out `tests/integration/`).
 */
export function uncitedCoveredRows(doc: string): string[] {
  return owaspRows(doc)
    .filter(
      (row) =>
        row.status === "pokryte" &&
        !quotedTestNames(row.evidence).some(({ file }) => !file.startsWith("tests/integration/")),
    )
    .map(
      (row) =>
        `${at(row.line)} ${row.risk}: status pokryte without a quoted test name before a test file that npm test runs`,
    );
}

/** Errors for every T<n>, R<n> or 11.<n> in `gap` without its anchor; `label` names the row. */
function missingAnchors(gap: string, read: FileReader, line: number, label: string): string[] {
  const errors: string[] = [];
  for (const ref of gap.match(GAP_REF) ?? []) {
    const place = GAP_PLACES.find(({ pattern }) => pattern.test(ref));
    if (place === undefined) continue;
    const anchor = place.anchor(ref);
    const source = read(place.file);
    if (source === undefined) {
      errors.push(`${at(line)} ${label}: ${ref}: file ${place.file} does not exist`);
    } else if (!source.split("\n").some((text) => text.startsWith(anchor))) {
      errors.push(`${at(line)} ${label}: ${ref} has no "${anchor}" in ${place.file}`);
    }
  }
  return errors;
}

/**
 * A `częściowo` or `luka` row of the map names at least one T<n>, R<n> or 11.<n> in the gap
 * column. Every such name in the gap column of the map and of the threat table has its anchor:
 * `## T<n>.`, `| R<n> |` or `## Zadanie 11.<n>:`.
 */
export function missingGapPlaces(doc: string, read: FileReader): string[] {
  const errors: string[] = [];
  for (const row of owaspRows(doc)) {
    if (row.status !== "pokryte" && (row.gap.match(GAP_REF) ?? []).length === 0) {
      errors.push(`${at(row.line)} ${row.risk}: status ${row.status} without T<n>, R<n> or 11.<n>`);
    }
    errors.push(...missingAnchors(row.gap, read, row.line, row.risk));
  }
  for (const { line, cells } of tableRows(sectionLines(doc, THREAT_TABLE) ?? [])) {
    errors.push(...missingAnchors(cells.at(-1) ?? "", read, line, `threat „${cells[0] ?? ""}”`));
  }
  return errors;
}

/** Names in the first column of the threat table and of the trust boundaries. */
function referenceNames(doc: string): Set<string> {
  const names = new Set<string>();
  for (const heading of [THREAT_TABLE, "## Granice zaufania"]) {
    for (const { cells } of tableRows(sectionLines(doc, heading) ?? [])) {
      if (cells[0]) names.add(cells[0]);
    }
  }
  return names;
}

/**
 * The safeguard column of every map row has at least one bold text, and every bold text there
 * names a threat or a trust boundary.
 */
export function unknownBoldReferences(doc: string): string[] {
  const names = referenceNames(doc);
  const errors: string[] = [];
  for (const row of owaspRows(doc)) {
    const bold = [...row.safeguard.matchAll(BOLD)];
    if (bold.length === 0) {
      errors.push(
        `${at(row.line)} ${row.risk}: no bold threat or boundary in the safeguard column`,
      );
    }
    for (const [, name = ""] of bold) {
      if (!names.has(name)) {
        errors.push(
          `${at(row.line)} ${row.risk}: **${name}** is not a threat of "Tabela zagrożeń" or a boundary of "Granice zaufania"`,
        );
      }
    }
  }
  return errors;
}
