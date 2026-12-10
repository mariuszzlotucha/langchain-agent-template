import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Checks of `docs/THREAT-MODEL.md`. Each check takes the document text and a file reader and
 * returns a list of errors, empty when the document agrees with the repository.
 * Errors start with `docs/THREAT-MODEL.md:<line>:`, so a fix needs no searching.
 */

/** Reads a repository file. `undefined` means the path does not exist; a directory reads as "". */
export type FileReader = (path: string) => string | undefined;

/** A quoted test name and the test file it belongs to. */
export type QuotedTestName = { line: number; name: string; file: string };

export const THREAT_MODEL_DOC = "docs/THREAT-MODEL.md";

/** A repository path in backticks: the text up to the first backtick, colon or space. */
const REPO_PATH = /`((?:src|tests|docs|evals|scripts|tools|\.github)\/[^`: ]+)`/g;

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
export function docLines(doc: string): { line: number; text: string }[] {
  return doc.split("\n").map((text, index) => ({ line: index + 1, text }));
}

/** Prefix of every error: the document and the line. */
export function at(line: number): string {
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

/** Every quoted test name that is not literally in its test file, or whose file is missing. */
export function missingTestNames(doc: string, read: FileReader): string[] {
  const errors: string[] = [];
  for (const { line, name, file } of quotedTestNames(doc)) {
    const source = read(file);
    if (source === undefined) {
      errors.push(`${at(line)} test „${name}”: file ${file} does not exist`);
    } else if (!source.includes(name)) {
      errors.push(`${at(line)} test „${name}” is not in ${file}`);
    }
  }
  return errors;
}
