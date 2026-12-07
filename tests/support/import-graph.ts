import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Repository root, resolved from this file so results do not depend on the working directory. */
export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

export type ImportRule = {
  files: RegExp;
  forbiddenImport?: RegExp;
  forbiddenText?: RegExp;
  reason: string;
};

export const ARCHITECTURE_RULES: readonly ImportRule[] = [
  {
    files: /^src\/(?!api\/)/,
    forbiddenImport: /^@nestjs\//,
    reason: "ADR 0001: Nest tylko w src/api",
  },
  {
    files: /^src\/domain\//,
    forbiddenImport: /^(langchain|@langchain\/|@nestjs\/|langsmith|pg(?:\/|$))/,
    reason: "czysta domena",
  },
  {
    files: /^src\//,
    forbiddenImport: /(^|\/)tests\//,
    reason: "kod produkcyjny nie importuje testów",
  },
  {
    files: /^src\//,
    forbiddenImport: /(^|\/)(evals|scripts)\//,
    reason: "kod produkcyjny nie importuje evali ani skryptów",
  },
  {
    files: /^src\/(?!models\/)/,
    forbiddenImport:
      /^@langchain\/(openai|anthropic|openrouter|google[\w-]*|ollama|mistralai|groq|aws|deepseek|xai|cohere)(\/|$)/,
    reason: "pakiety dostawców tylko w src/models",
  },
  {
    files: /^src\/(?!adapters\/)/,
    forbiddenImport: /^prom-client(\/|$)/,
    reason: "prom-client tylko w src/adapters",
  },
  { files: /^src\/graphs\//, forbiddenText: /\b\w*Annotation\b/, reason: "stan przez StateSchema" },
];

// Each pattern captures the module specifier in the `spec` group. `[^;'"]*?` lets an
// import clause span lines without crossing into the next statement.
const IMPORT_PATTERNS: readonly RegExp[] = [
  /\b(?:import|export)\s+[^;'"]*?\sfrom\s*(['"])(?<spec>[^'"]+)\1/g, // import … from "x", export … from "x"
  /\bimport\s*(['"])(?<spec>[^'"]+)\1/g, // import "x"
  /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*(['"])(?<spec>[^'"]+)\1\s*[,)]/g, // import("x"), import(/* c */ "x", { with })
  /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*`(?<spec>[^`$]+)`\s*[,)]/g, // import(`x`) without interpolation
  /\bimport\s+(?:type\s+)?\w+\s*=\s*require\s*\(\s*(['"])(?<spec>[^'"]+)\1\s*\)/g, // import x = require("x")
];

/** Module specifiers in source order. */
export function listImports(source: string): string[] {
  const found: Array<{ index: number; spec: string }> = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const spec = match.groups?.spec;
      if (spec !== undefined) found.push({ index: match.index, spec });
    }
  }
  return found.sort((a, b) => a.index - b.index).map((entry) => entry.spec);
}

/** Violations ordered by file, then by rule, then by specifier position. */
export function findViolations(
  files: ReadonlyArray<{ path: string; source: string }>,
  rules: readonly ImportRule[],
): string[] {
  const violations: string[] = [];
  for (const file of files) {
    for (const rule of rules) {
      if (!rule.files.test(file.path)) continue;
      if (rule.forbiddenImport) {
        for (const spec of listImports(file.source)) {
          if (rule.forbiddenImport.test(spec))
            violations.push(`${file.path}: "${spec}" (${rule.reason})`);
        }
      }
      if (rule.forbiddenText) {
        const match = file.source.match(rule.forbiddenText);
        if (match) violations.push(`${file.path}: ${match[0]} (${rule.reason})`);
      }
    }
  }
  return violations;
}

const TS_SOURCE = /\.(?:c|m)?tsx?$/;

/** Recursively reads TypeScript files (`.ts`, `.mts`, `.cts`, `.tsx`) under `dir`, skipping `node_modules`; paths are POSIX and relative to `root` (default: the repository root). */
export async function readSourceFiles(
  dir: string,
  root: string = REPO_ROOT,
): Promise<Array<{ path: string; source: string }>> {
  const paths: string[] = [];
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") await walk(full);
      } else if (entry.isFile() && TS_SOURCE.test(entry.name)) {
        paths.push(relative(root, full).split(sep).join("/"));
      }
    }
  };
  await walk(join(root, dir));
  paths.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Promise.all(
    paths.map(async (path) => ({ path, source: await readFile(join(root, path), "utf8") })),
  );
}
