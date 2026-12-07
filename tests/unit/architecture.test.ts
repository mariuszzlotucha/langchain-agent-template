import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ARCHITECTURE_RULES,
  findViolations,
  listImports,
  REPO_ROOT,
  readSourceFiles,
} from "../support/import-graph.js";

describe("findViolations", () => {
  it("flags @nestjs import outside src/api", () => {
    expect(
      findViolations(
        [{ path: "src/agents/a.ts", source: 'import { Injectable } from "@nestjs/common";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(['src/agents/a.ts: "@nestjs/common" (ADR 0001: Nest tylko w src/api)']);
  });
  it("allows @nestjs inside src/api", () => {
    expect(
      findViolations(
        [{ path: "src/api/x.ts", source: 'import { Module } from "@nestjs/common";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([]);
  });
  it("keeps the domain free of frameworks", () => {
    expect(
      findViolations(
        [{ path: "src/domain/t.ts", source: 'import { tool } from "langchain";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(['src/domain/t.ts: "langchain" (czysta domena)']);
  });
  it("forbids Annotation in graphs", () => {
    expect(
      findViolations(
        [{ path: "src/graphs/g.ts", source: "const S = Annotation.Root({});" }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(["src/graphs/g.ts: Annotation (stan przez StateSchema)"]);
  });
  it("forbids pg subpaths in the domain", () => {
    expect(
      findViolations(
        [{ path: "src/domain/p.ts", source: 'import { Client } from "pg/lib/client.js";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(['src/domain/p.ts: "pg/lib/client.js" (czysta domena)']);
  });
  it("forbids Annotation helpers such as MessagesAnnotation in graphs", () => {
    expect(
      findViolations(
        [
          {
            path: "src/graphs/m.ts",
            source: 'import { MessagesAnnotation } from "@langchain/langgraph";',
          },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(["src/graphs/m.ts: MessagesAnnotation (stan przez StateSchema)"]);
  });
  it("forbids importing tests from src", () => {
    expect(
      findViolations(
        [{ path: "src/x.ts", source: 'import { f } from "../tests/fakes/f.js";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(['src/x.ts: "../tests/fakes/f.js" (kod produkcyjny nie importuje testów)']);
  });
  it("forbids importing evals and scripts from src", () => {
    expect(
      findViolations(
        [
          { path: "src/x.ts", source: 'import { f } from "../evals/report.js";' },
          { path: "src/y.ts", source: 'import { g } from "../scripts/redact-keys.js";' },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([
      'src/x.ts: "../evals/report.js" (kod produkcyjny nie importuje evali ani skryptów)',
      'src/y.ts: "../scripts/redact-keys.js" (kod produkcyjny nie importuje evali ani skryptów)',
    ]);
  });
  it("orders violations by file, then by rule", () => {
    expect(
      findViolations(
        [{ path: "src/domain/d.ts", source: 'import { Module } from "@nestjs/common";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([
      'src/domain/d.ts: "@nestjs/common" (ADR 0001: Nest tylko w src/api)',
      'src/domain/d.ts: "@nestjs/common" (czysta domena)',
    ]);
  });
  it("flags a provider package outside src/models", () => {
    expect(
      findViolations(
        [{ path: "src/agents/a.ts", source: 'import { ChatOpenAI } from "@langchain/openai";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual(['src/agents/a.ts: "@langchain/openai" (pakiety dostawców tylko w src/models)']);
  });
  it("flags a provider package subpath in src/api", () => {
    expect(
      findViolations(
        [
          {
            path: "src/api/x.ts",
            source: 'import { ChatAnthropic } from "@langchain/anthropic/chat_models";',
          },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([
      'src/api/x.ts: "@langchain/anthropic/chat_models" (pakiety dostawców tylko w src/models)',
    ]);
  });
  it("flags a provider package in src/composition.ts", () => {
    expect(
      findViolations(
        [
          {
            path: "src/composition.ts",
            source: 'import { ChatOpenRouter } from "@langchain/openrouter";',
          },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([
      'src/composition.ts: "@langchain/openrouter" (pakiety dostawców tylko w src/models)',
    ]);
  });
  it("allows provider packages inside src/models", () => {
    expect(
      findViolations(
        [{ path: "src/models/x.ts", source: 'import { ChatOpenAI } from "@langchain/openai";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([]);
  });
  it("flags prom-client outside src/adapters", () => {
    expect(
      findViolations(
        [
          { path: "src/api/m.ts", source: 'import { Registry } from "prom-client";' },
          { path: "src/composition.ts", source: 'import type { Counter } from "prom-client/x";' },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([
      'src/api/m.ts: "prom-client" (prom-client tylko w src/adapters)',
      'src/composition.ts: "prom-client/x" (prom-client tylko w src/adapters)',
    ]);
  });
  it("allows prom-client inside src/adapters", () => {
    expect(
      findViolations(
        [{ path: "src/adapters/p.ts", source: 'import { Registry } from "prom-client";' }],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([]);
  });
  it("allows @langchain/core outside src/models", () => {
    expect(
      findViolations(
        [
          {
            path: "src/agents/b.ts",
            source: 'import type { BaseMessage } from "@langchain/core/messages";',
          },
        ],
        ARCHITECTURE_RULES,
      ),
    ).toEqual([]);
  });
});

describe("listImports", () => {
  it("reads a multi-line named import", () => {
    expect(listImports('import {\n  a,\n  b,\n} from "@nestjs/common";')).toEqual([
      "@nestjs/common",
    ]);
  });
  it("reads a type-only import with single quotes", () => {
    expect(listImports("import type { X } from 'langchain';")).toEqual(["langchain"]);
  });
  it("reads re-exports", () => {
    expect(listImports('export * from "./a.js";\nexport { b } from "./b.js";')).toEqual([
      "./a.js",
      "./b.js",
    ]);
  });
  it("reads a dynamic import", () => {
    expect(listImports('const m = await import("pg");')).toEqual(["pg"]);
  });
  it("reads a dynamic import with a template literal without interpolation", () => {
    expect(listImports("const n = await import(`@nestjs/common`);")).toEqual(["@nestjs/common"]);
  });
  it("reads a dynamic import with import attributes or a leading comment", () => {
    expect(
      listImports('import("pg", { with: { type: "json" } });\nimport(/* lazy */ "langsmith");'),
    ).toEqual(["pg", "langsmith"]);
  });
  it("reads a TypeScript import-equals declaration", () => {
    expect(listImports('import pg = require("pg");')).toEqual(["pg"]);
  });
  it("reads a side-effect import", () => {
    expect(listImports('import "./setup.js";')).toEqual(["./setup.js"]);
  });
  it("ignores local exports without a source", () => {
    expect(listImports("export const a = 1;\nexport { a as b };")).toEqual([]);
  });
});

describe("readSourceFiles", () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });
  it("returns only TypeScript files with POSIX paths relative to the root", async () => {
    root = await mkdtemp(join(tmpdir(), "import-graph-"));
    await mkdir(join(root, "src", "domain"), { recursive: true });
    await mkdir(join(root, "src", "node_modules", "pkg"), { recursive: true });
    await writeFile(join(root, "src", "domain", "t.ts"), 'import "x";');
    await writeFile(join(root, "src", "domain", ".gitkeep"), "");
    await writeFile(join(root, "src", "node_modules", "pkg", "i.ts"), "");
    await writeFile(join(root, "src", "a.ts"), "");
    await writeFile(join(root, "src", "domain", "m.mts"), "");
    await writeFile(join(root, "src", "domain", "notes.md"), "");
    expect(await readSourceFiles("src", root)).toEqual([
      { path: "src/a.ts", source: "" },
      { path: "src/domain/m.mts", source: "" },
      { path: "src/domain/t.ts", source: 'import "x";' },
    ]);
  });
});

describe("REPO_ROOT", () => {
  it("points at the repository root regardless of the working directory", () => {
    expect(existsSync(`${REPO_ROOT}/package.json`)).toBe(true);
    expect(existsSync(`${REPO_ROOT}/tests/support/import-graph.ts`)).toBe(true);
  });
});

describe("repository", () => {
  it("has no architecture violations", async () => {
    expect(findViolations(await readSourceFiles("src"), ARCHITECTURE_RULES)).toEqual([]);
  });
});
