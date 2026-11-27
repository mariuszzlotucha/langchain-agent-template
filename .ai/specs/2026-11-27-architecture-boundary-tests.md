# Architecture boundary tests and unit/integration test split

Source doc: `docs/PLAN-IMPLEMENTACJI.md`, Zadanie 0.1 (lines 204–289).
Audit: `.ai/analysis/pre-implement-zadanie-0-1.md` (Readiness: conditional; its "during implementation" items are folded in below).

Status: Ready

## 📝 TLDR

Developers and agents working on this template need module boundaries (ADR 0001, Global Constraints) enforced by the test suite, not by review alone. Today nothing checks them and `npm test` runs every test file in one project. This change will add a dependency-free import scanner with an architecture test, and split Vitest into `unit` and `integration` projects so integration tests (from stage 4) do not run in the default gate.

## 📝 Problem Statement

The plan's Global Constraints define four boundaries ("Granice modułów"). Every later task relies on them: NestJS only in `src/api/`, a framework-free `src/domain/`, no production imports from `tests/`, and `StateSchema` instead of `Annotation` in `src/graphs/`. Without an automated check, a violation lands silently and is found only in review. Separately, integration tests need Docker and long timeouts, so they must be runnable on their own and excluded from `npm test`.

## 📝 Proposed Solution

- A small scanner in `tests/support/import-graph.ts` that extracts module specifiers from TypeScript source text with regular expressions and checks them against a rule table.
- `tests/unit/architecture.test.ts`: unit tests for the scanner and one test that scans the real `src/` tree.
- `vitest.config.ts` with two projects, `unit` and `integration`; `package.json` scripts select the project.

Alternatives considered:
- **dependency-cruiser** or **eslint-plugin-boundaries** — mature, graph-aware, but add a dependency and a second config format. The rules here are four prefix checks, and the plan pins versions and keeps the toolchain to Biome. Rejected for now. Revisit when rules need transitive checks (A must not reach C through B).
- **TypeScript compiler API** for exact parsing — precise, but heavier and slower. Rejected: regex extraction with tests per import form is sufficient for direct-import rules.

## 📝 Architecture

- New, test-only: `tests/support/import-graph.ts` (no production code changes).
- Modified: `vitest.config.ts`, `package.json` scripts.
- Consumers: every later task's code is scanned by the `repository` test; CI runs it through `npm test` (`.github/workflows/ci.yml`, `.ai/agentic.config.json`).

Interfaces:

```ts
type ImportRule = { files: RegExp; forbiddenImport?: RegExp; forbiddenText?: RegExp; reason: string };
const ARCHITECTURE_RULES: readonly ImportRule[];
function listImports(source: string): string[];
function findViolations(files: ReadonlyArray<{ path: string; source: string }>, rules: readonly ImportRule[]): string[];
const REPO_ROOT: string; // resolved from import.meta.url, independent of the working directory
function readSourceFiles(dir: string, root?: string): Promise<Array<{ path: string; source: string }>>; // root defaults to REPO_ROOT; POSIX paths relative to root
```

Rules (`files` matches the POSIX path relative to the repository root):

| files | forbidden | reason |
|---|---|---|
| `^src/(?!api/)` | import `^@nestjs/` | `ADR 0001: Nest tylko w src/api` |
| `^src/domain/` | import `^(langchain\|@langchain/\|@nestjs/\|langsmith\|pg(?:/\|$))` | `czysta domena` |
| `^src/` | import `(^\|/)tests/` | `kod produkcyjny nie importuje testów` |
| `^src/graphs/` | text `\b\w*Annotation\b` (also `MessagesAnnotation`) | `stan przez StateSchema` |

Messages: import → `` `${path}: "${spec}" (${reason})` ``; text → `` `${path}: ${match} (${reason})` ``. Output order: files in input order, then rules in `ARCHITECTURE_RULES` order, then specifiers in source order.

`listImports` recognises, with single or double quotes and across line breaks:
- `import … from "x"` (including `import type` and multi-line named imports);
- `export … from "x"` (including `export * from` and `export type`);
- side-effect `import "x"`;
- dynamic `import("x")` with a string literal, optionally preceded by block comments and followed by import attributes (`import("x", { with: … })`), and `` import(`x`) `` with a template literal without interpolation;
- TypeScript import-equals `import x = require("x")`.

`readSourceFiles(dir, root)` walks `root/dir` recursively and returns only TypeScript files `.ts`, `.mts`, `.cts` and `.tsx` (skipping `node_modules` and non-TypeScript files such as `.gitkeep`), sorted by path.

Vitest:

```ts
export default defineConfig({
  test: {
    environment: "node",
    passWithNoTests: true,
    testTimeout: 10_000,
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/**/*.test.ts"], exclude: ["tests/integration/**"] } },
      { extends: true, test: { name: "integration", include: ["tests/integration/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 180_000 } },
    ],
    coverage: { provider: "v8", include: ["src/**/*.ts"] },
  },
});
```

`testTimeout: 10_000` keeps the value the current config already has (audit risk "Low"); the plan's block omits it.

Scripts: `"test": "vitest run --project unit"`, `"test:integration": "vitest run --project integration"`, `"test:watch": "vitest --project unit"`.

## 📝 Edge Cases & Failure Scenarios

- Empty `src/` (today: only `.gitkeep`) → `readSourceFiles` returns `[]`, the `repository` test passes.
- A specifier inside a comment or string (e.g. `// import x from "@nestjs/common"`) may be reported. Accepted: false positives are visible and cheap; false negatives are not.
- Plain `require("x")` calls are not recognised: the repository is ESM-only (Global Constraints). The TypeScript form `import x = require("x")` is recognised.
- Dynamic import with a non-literal argument (`import(name)`) is not resolvable statically and is not reported.
- `Annotation` in a comment in `src/graphs/` is reported (audit risk "Low").
- Known limits, accepted (review nits):
  - an import clause containing a quote character (an apostrophe in a comment inside a multi-line import list, or `{ "a-b" as ab }`) is not recognised;
  - `pg-pool` and other packages whose names only start with `pg` are not forbidden; the rule targets `pg` and its subpaths.

## 📝 Risks & Impact Review

- `npm test` now runs only the `unit` project. Integration tests, once they exist (task 4.1), run through `npm run test:integration` and a separate CI job (task 4.1, Step 6). No integration tests exist yet, so nothing is dropped from the gate today.
- `.ai/agentic.config.json` is reformatted to Biome's style (whitespace only). The file committed in `187666d` fails `biome check`, so `npm run lint` is red on `main` without this.
- `readSourceFiles` gains an optional `root` parameter (default `REPO_ROOT`, so running Vitest from another directory still scans this repository's `src/`) so its file filter can be tested on a temporary directory. The plan's one-argument call keeps working.
- Protected surface touched: `npm` scripts (`BACKWARD_COMPATIBILITY.md`). `test` and `test:watch` keep their names; `test:integration` is added. No script is removed or renamed, so no migration path is needed.

## 📋 Phasing

Phase 1 (single, independently shippable): scanner, architecture test, Vitest projects and scripts.

## 📋 Implementation Plan

1. **Split Vitest projects.** Edit `vitest.config.ts` and `package.json` scripts as above. Exit gate: `npm test` passes (no tests yet, `passWithNoTests`).
2. **Write failing tests** in `tests/unit/architecture.test.ts`:
   - the five `findViolations` cases and the `repository` case from the plan (Zadanie 0.1, Step 2), with the exact messages;
   - `listImports` cases from the audit (gap 1): multi-line named import → `["@nestjs/common"]`; `import type { X } from 'langchain';` → `["langchain"]`; `export * from "./a.js";` → `["./a.js"]`; `const m = await import("pg");` → `["pg"]`; side-effect `import "./setup.js";` → `["./setup.js"]`.
   - `readSourceFiles` returns only `.ts` files with POSIX relative paths (gap 3).
   Exit gate: `npx vitest run tests/unit/architecture.test.ts` fails because `../support/import-graph.js` does not exist.
3. **Implement** `tests/support/import-graph.ts`. Exit gate: `npm test` passes; `npm run typecheck` and `npm run lint` pass.
