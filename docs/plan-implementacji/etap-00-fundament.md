# Etap 0. Fundament

## Zadanie 0.1: Test architektury i podział testów

**Files:**
- Modify: `vitest.config.ts`, `package.json` (skrypty)
- Create: `tests/support/import-graph.ts`, `tests/unit/architecture.test.ts`

**Interfaces:**
- Produces:
  - `type ImportRule = { files: RegExp; forbiddenImport?: RegExp; forbiddenText?: RegExp; reason: string }`
  - `ARCHITECTURE_RULES: readonly ImportRule[]`
  - `listImports(source: string): string[]`
  - `findViolations(files: ReadonlyArray<{ path: string; source: string }>, rules: readonly ImportRule[]): string[]`
  - `REPO_ROOT: string` — katalog główny repozytorium liczony z `import.meta.url`, niezależny od katalogu roboczego
  - `readSourceFiles(dir: string, root: string = REPO_ROOT): Promise<Array<{ path: string; source: string }>>` — pliki `.ts`, `.mts`, `.cts` i `.tsx` bez `node_modules`; ścieżki POSIX względne do `root`

- [ ] **Step 1: Podziel testy na projekty Vitest**

`vitest.config.ts` (składnia `projects` sprawdzona na Vitest 5.1.1):

```ts
export default defineConfig({
  test: {
    environment: "node",
    passWithNoTests: true,
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/**/*.test.ts"], exclude: ["tests/integration/**"] } },
      { extends: true, test: { name: "integration", include: ["tests/integration/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 180_000 } },
    ],
    coverage: { provider: "v8", include: ["src/**/*.ts"] },
  },
});
```

Skrypty w `package.json`: `"test": "vitest run --project unit"`, `"test:integration": "vitest run --project integration"`, `"test:watch": "vitest --project unit"`.

- [ ] **Step 2: Napisz test, który na razie nie przechodzi**

```ts
describe("findViolations", () => {
  it("flags @nestjs import outside src/api", () => {
    expect(findViolations([{ path: "src/agents/a.ts", source: 'import { Injectable } from "@nestjs/common";' }], ARCHITECTURE_RULES))
      .toEqual(['src/agents/a.ts: "@nestjs/common" (ADR 0001: Nest tylko w src/api)']);
  });
  it("allows @nestjs inside src/api", () => {
    expect(findViolations([{ path: "src/api/x.ts", source: 'import { Module } from "@nestjs/common";' }], ARCHITECTURE_RULES)).toEqual([]);
  });
  it("keeps the domain free of frameworks", () => {
    expect(findViolations([{ path: "src/domain/t.ts", source: 'import { tool } from "langchain";' }], ARCHITECTURE_RULES))
      .toEqual(['src/domain/t.ts: "langchain" (czysta domena)']);
  });
  it("forbids Annotation in graphs", () => {
    expect(findViolations([{ path: "src/graphs/g.ts", source: "const S = Annotation.Root({});" }], ARCHITECTURE_RULES))
      .toEqual(["src/graphs/g.ts: Annotation (stan przez StateSchema)"]);
  });
  it("forbids importing tests from src", () => {
    expect(findViolations([{ path: "src/x.ts", source: 'import { f } from "../tests/fakes/f.js";' }], ARCHITECTURE_RULES))
      .toEqual(['src/x.ts: "../tests/fakes/f.js" (kod produkcyjny nie importuje testów)']);
  });
});
describe("repository", () => {
  it("has no architecture violations", async () => {
    expect(findViolations(await readSourceFiles("src"), ARCHITECTURE_RULES)).toEqual([]);
  });
});
```

- [ ] **Step 3: Uruchom test i potwierdź, że nie przechodzi**

Run: `npx vitest run tests/unit/architecture.test.ts`
Expected: FAIL, bo moduł `../support/import-graph.js` nie istnieje.

- [ ] **Step 4: Zaimplementuj `tests/support/import-graph.ts`**

`listImports` łapie `import … from "x"` (także `import type` i import na kilka linii), `export … from "x"`, `import "x"`, `import("x")` (także z atrybutami importu, komentarzem przed literałem i literałem w backtickach bez interpolacji) oraz `import x = require("x")`. Reguły:
- `^src/(?!api/)` zabrania `^@nestjs/`;
- `^src/domain/` zabrania `^(langchain|@langchain/|@nestjs/|langsmith|pg(?:/|$))`, więc także podścieżek `pg/…`;
- `^src/` zabrania `(^|/)tests/`;
- `^src/graphs/` zabrania tekstu `\b\w*Annotation\b`, więc także `MessagesAnnotation`.

Format komunikatu dla importu: `` `${path}: "${spec}" (${reason})` ``. Dla tekstu: `` `${path}: ${match} (${reason})` ``.

- [ ] **Step 5: Uruchom testy**

Run: `npm test`
Expected: PASS, 20 testów (testy z kroku 2 oraz testy form importu, `readSourceFiles` i `REPO_ROOT` z `context/archive/architecture-boundary-tests/plan.md`).

- [ ] **Step 6: Commit** — `test: add architecture boundary rules and split unit/integration projects`

## Zadanie 0.2: Konfiguracja środowiska

**Files:**
- Create: `src/config/env.ts`, `src/config/startup-summary.ts`, `tests/support/test-env.ts`, `tests/unit/config/env.test.ts`
- Modify: `.env.example`

**Interfaces:**
- Produces:
  - `envSchema`, `type Env = z.output<typeof envSchema>`
  - `loadEnv(source: Record<string, string | undefined>): Env`
  - `class ConfigError extends Error { readonly issues: readonly string[] }`
  - `buildStartupSummary(env: Env): Record<string, string | number | boolean>`
  - (testy) `testEnvSource(): Record<string, string>`, `testEnv(overrides?: Partial<Env>): Env`

Zmienne (puste `""` traktujemy jak brak):

| Zmienna | Typ | Domyślnie |
|---|---|---|
| `NODE_ENV` | `development \| test \| production` | `development` |
| `PORT` | int 1–65535 | `3000` |
| `LOG_LEVEL` | `fatal \| error \| warn \| info \| debug \| trace` | `info` |
| `MODEL`, `SUMMARY_MODEL` | regex `^[a-z0-9-]+:.+$` | `openai:gpt-4.1-mini` |
| `FALLBACK_MODEL` | ten sam regex, opcjonalny | — |
| `JUDGE_MODEL` | ten sam regex | `openai:gpt-4.1` |
| `MODEL_TIMEOUT_MS` | int ≥ 1000 | `60000` |
| `MODEL_MAX_RETRIES` | int 0–6 | `2` |
| `RUN_TIMEOUT_MS` | int ≥ 5000 | `120000` |
| `RECURSION_LIMIT` | int 5–100 | `25` |
| `EMBEDDING_MODEL` | string | `text-embedding-3-small` |
| `EMBEDDING_DIMENSIONS` | int 256–3072 | `1536` |
| `OPENAI_API_KEY` | string, wymagany gdy `NODE_ENV !== "test"` | — |
| `DATABASE_URL` | URL `postgres://` lub `postgresql://` | wymagany |
| `API_KEY` | string ≥ 32 znaki | wymagany |
| `REDACTION_HMAC_SECRET` | string ≥ 32 znaki | wymagany |
| `LANGSMITH_TRACING`, `LANGSMITH_HIDE_INPUTS`, `LANGSMITH_HIDE_OUTPUTS` | `"true" \| "false"` → boolean | `false` |
| `LANGSMITH_API_KEY` | string, wymagany gdy `LANGSMITH_TRACING=true` | — |
| `LANGSMITH_PROJECT` | string | `langchain-agent-template` |
| `MAX_INPUT_CHARS` | int 100–20000 | `4000` |
| `RETRIEVAL_TOP_K` | int 1–20 | `5` |
| `RETRIEVAL_MIN_SCORE` | number 0–1 | `0.3` |
| `REFUND_AUTO_APPROVE_LIMIT_MINOR` | int ≥ 0, ≤ `REFUND_MAX_AMOUNT_MINOR` | `10000` |
| `REFUND_MAX_AMOUNT_MINOR` | int ≥ 1 | `100000` |

- [ ] **Step 1: Napisz testy, które na razie nie przechodzą**

```ts
const base = testEnvSource();
it("applies defaults", () => {
  const env = loadEnv(base);
  expect([env.PORT, env.MODEL, env.LANGSMITH_TRACING, env.RECURSION_LIMIT]).toEqual([3000, "openai:gpt-4.1-mini", false, 25]);
});
it('parses "false" as false', () => expect(loadEnv({ ...base, LANGSMITH_TRACING: "false" }).LANGSMITH_TRACING).toBe(false));
it("requires LANGSMITH_API_KEY when tracing", () => expect(() => loadEnv({ ...base, LANGSMITH_TRACING: "true" })).toThrow(/LANGSMITH_API_KEY/));
it("requires OPENAI_API_KEY outside test", () =>
  expect(() => loadEnv({ ...base, NODE_ENV: "development", OPENAI_API_KEY: "" })).toThrow(/OPENAI_API_KEY/));
it("rejects MODEL without provider prefix", () => expect(() => loadEnv({ ...base, MODEL: "gpt-4.1" })).toThrow(/MODEL/));
it("rejects auto-approve limit above max", () =>
  expect(() => loadEnv({ ...base, REFUND_AUTO_APPROVE_LIMIT_MINOR: "5", REFUND_MAX_AMOUNT_MINOR: "4" })).toThrow(/REFUND_AUTO_APPROVE_LIMIT_MINOR/));
it("never echoes values in errors", () => {
  expect(() => loadEnv({ ...base, API_KEY: "short-secret-value" })).toThrow(ConfigError);
  try { loadEnv({ ...base, API_KEY: "short-secret-value" }); } catch (e) { expect(String(e)).not.toContain("short-secret-value"); }
});
it("summary masks secrets and DB credentials", () => {
  const s = buildStartupSummary(loadEnv(base));
  expect(s.OPENAI_API_KEY).toBe("set");
  expect(s.DATABASE_URL).toBe("postgresql://***@localhost:5432/agent");
  expect(JSON.stringify(s)).not.toContain(base.API_KEY);
});
```

`testEnvSource()` zwraca `{ NODE_ENV: "test", DATABASE_URL: "postgresql://agent:agent@localhost:5432/agent", API_KEY: "k".repeat(32), REDACTION_HMAC_SECRET: "s".repeat(32), OPENAI_API_KEY: "sk-test-000" }`.

- [ ] **Step 2: Uruchom testy i potwierdź, że nie przechodzą.** Run: `npx vitest run tests/unit/config`. Expected: FAIL (brak modułu).
- [ ] **Step 3: Zaimplementuj `env.ts` i `startup-summary.ts`.**
  - Booleany parsuj przez `z.enum(["true", "false"]).transform((v) => v === "true")`, nie przez `z.coerce.boolean()`, bo ten zamienia `"false"` na `true`.
  - Reguły zależne między zmiennymi umieść w `superRefine`.
  - `ConfigError.message` ma postać `Invalid environment: ${issues.join("; ")}`, gdzie każde `issue` to `` `${path}: ${message}` `` z własnym komunikatem, bez wartości.
  - W podsumowaniu `OPENAI_API_KEY`, `LANGSMITH_API_KEY`, `API_KEY` i `REDACTION_HMAC_SECRET` mają wartość `"set"` albo `"missing"`, a `DATABASE_URL` jest bez danych logowania.
- [ ] **Step 4: Uzupełnij `.env.example`** o wszystkie zmienne z tabeli. Przy `API_KEY` i `REDACTION_HMAC_SECRET` dodaj komentarz `# openssl rand -hex 32`.
- [ ] **Step 5: Uruchom testy.** Run: `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** — `feat(config): validate environment with Zod`

## Zadanie 0.3: Błędy aplikacji

**Files:** Create: `src/errors/app-error.ts`, `tests/unit/errors/app-error.test.ts`

**Interfaces:**
- Produces:
  - `type AppErrorCode`
  - `HTTP_STATUS: Readonly<Record<AppErrorCode, number>>`
  - `class AppError extends Error { readonly code: AppErrorCode; readonly httpStatus: number; readonly details?: Record<string, unknown>; constructor(code: AppErrorCode, message: string, details?: Record<string, unknown>) }`
  - `toAppError(error: unknown): AppError`

Kody i statusy HTTP:

| Kod | Status |
|---|---|
| `VALIDATION_FAILED` | 400 |
| `UNAUTHENTICATED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `THREAD_BUSY`, `APPROVAL_PENDING`, `NO_PENDING_APPROVAL`, `IDEMPOTENCY_IN_PROGRESS` | 409 |
| `PAYLOAD_TOO_LARGE` | 413 |
| `IDEMPOTENCY_KEY_REUSED`, `INVALID_DECISION`, `RUN_LIMIT_EXCEEDED` | 422 |
| `RUN_ABORTED` | 499 |
| `INTERNAL` | 500 |
| `UPSTREAM_UNAVAILABLE` | 503 |
| `RUN_TIMEOUT` | 504 |

Reguły `toAppError`, sprawdzane w tej kolejności:
1. `AppError` → bez zmian.
2. `MiddlewareError.isInstance(e)` z `cause` → `toAppError(cause)`.
3. `ZodError` → `VALIDATION_FAILED`, `details.paths`.
4. `GraphRecursionError` albo `ToolCallLimitExceededError` → `RUN_LIMIT_EXCEEDED`.
5. `name === "TimeoutError"` → `RUN_TIMEOUT`.
6. `name === "AbortError"` → `RUN_ABORTED`.
7. Liczbowe `status` równe 429 albo ≥ 500, albo `name` z `APIConnection` → `UPSTREAM_UNAVAILABLE`.
8. Wszystko inne → `INTERNAL` z komunikatem `"Internal error"`. Oryginalny komunikat nie wychodzi na zewnątrz.

- [ ] **Step 1: Napisz testy, które na razie nie przechodzą.** Jeden test na każdą regułę, m.in.:

```ts
it("maps GraphRecursionError", () => expect(toAppError(new GraphRecursionError("x"))).toMatchObject({ code: "RUN_LIMIT_EXCEEDED", httpStatus: 422 }));
it("unwraps MiddlewareError", () => expect(toAppError(MiddlewareError.wrap(new GraphRecursionError("x"), "m")).code).toBe("RUN_LIMIT_EXCEEDED"));
it("maps provider 503", () => expect(toAppError(Object.assign(new Error("x"), { status: 503 })).code).toBe("UPSTREAM_UNAVAILABLE"));
it("hides unknown messages", () => expect(toAppError(new Error("db password=123")).message).toBe("Internal error"));
```

- [ ] **Step 2:** Run `npx vitest run tests/unit/errors` → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(errors): add AppError with HTTP mapping`
