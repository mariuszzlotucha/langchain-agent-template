# Konfiguracja środowiska z walidacją Zod (zadanie 0.2) Implementation Plan

## Overview

Zadanie 0.2 z `docs/PLAN-IMPLEMENTACJI.md`. Powstaje typowana konfiguracja z Zod 4: `envSchema`, `loadEnv` i `ConfigError` w `src/config/env.ts` oraz `buildStartupSummary` w `src/config/startup-summary.ts`. Do tego dochodzą helpery testowe, 8 testów z planu i pełny `.env.example`. Poza zakresem zadania z planu dodajemy krok `npm run build` do CI (decyzja z planowania), bo to pierwsze pliki w `src/`.

## Current State Analysis

- `src/config/` zawiera tylko `.gitkeep`. Cały `src/` jest pusty, więc `npm run build` kończy się `error TS18003: No inputs were found` (`context/foundation/health-check.md`, Configuration).
- `tests/support/` ma tylko `import-graph.ts` (zadanie 0.1). Test architektury (`tests/unit/architecture.test.ts`) pozwala `src/config/` importować `zod`; zakazuje tylko `@nestjs/*` poza `src/api/`, frameworków w `src/domain/` i importów z `tests/`.
- `.env.example` ma 12 z 27 zmiennych. Brakuje: `SUMMARY_MODEL`, `JUDGE_MODEL`, `MODEL_MAX_RETRIES`, `RUN_TIMEOUT_MS`, `RECURSION_LIMIT`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, `API_KEY`, `LANGSMITH_HIDE_INPUTS`, `LANGSMITH_HIDE_OUTPUTS`, `MAX_INPUT_CHARS`, `RETRIEVAL_TOP_K`, `RETRIEVAL_MIN_SCORE`, `REFUND_AUTO_APPROVE_LIMIT_MINOR`, `REFUND_MAX_AMOUNT_MINOR`.
- `tsconfig.json` ma `exactOptionalPropertyTypes: true` i obejmuje `tests/`, więc helpery testowe przechodzą przez `npm run typecheck`.
- CI (`.github/workflows/ci.yml`, job `check`): `npm ci` → `npm audit --omit=dev --audit-level=high` → `typecheck` → `lint` → `test`. Brak kroku build.

## Desired End State

- `loadEnv(process.env)` zwraca obiekt `Env` z wartościami domyślnymi z tabeli zadania 0.2 albo rzuca `ConfigError` z listą problemów, w której nie ma żadnej wartości wejściowej.
- `buildStartupSummary(env)` zwraca płaski obiekt bez sekretów i bez danych logowania w `DATABASE_URL`.
- `tests/support/test-env.ts` daje `testEnvSource()` i `testEnv(overrides?)`, z których korzystają zadania 1.2, 1.3, 5.2 i dalsze.
- `.env.example` wymienia wszystkie 27 zmiennych.
- CI buduje aplikację (`npm run build`).
- Weryfikacja: `npm run typecheck && npm run lint && npm test && npm run build`.

### Key Discoveries:

- Interfejsy, tabela zmiennych, testy i reguły implementacji: `docs/PLAN-IMPLEMENTACJI.md:292-372`.
- Zadanie 1.3 wywołuje `testEnv({ FALLBACK_MODEL: undefined })` (`docs/PLAN-IMPLEMENTACJI.md:540`). Sprawdzone próbą: w Zod 4.6.7 `.optional()` daje w `z.output` pole `?: T | undefined`, więc `Partial<Env>` przyjmuje jawne `undefined` mimo `exactOptionalPropertyTypes`.
- Sprawdzone próbą: `z.preprocess((v) => (v === "" ? undefined : v), schema.default(x))` zwraca `x` dla `""`. Domyślne komunikaty Zod 4 nie zawierają wartości wejściowej (np. `Invalid input: expected number, received NaN`), ale plan wymaga własnych komunikatów.
- Zadania 10.1 (`FALLBACK_MODEL` ≠ `MODEL`), 10.4 (`RATE_LIMIT_PER_MINUTE`) i 11.22 (`_` w prefiksie dostawcy) później zmieniają `envSchema` (`docs/PLAN-IMPLEMENTACJI.md:1977`, `:2188`, `:4057`).
- Zasada z etapu 11: każda nowa zmienna trafia do `envSchema`, `.env.example` i `buildStartupSummary`, a sekrety mają w podsumowaniu `"set"` albo `"missing"` (`docs/PLAN-IMPLEMENTACJI.md:2435`).

## What We're NOT Doing

- Zmian z etapów 10 i 11 (reguła `FALLBACK_MODEL` ≠ `MODEL`, `RATE_LIMIT_PER_MINUTE`, `_` w prefiksie dostawcy). Testy tych etapów zakładają stan po zadaniu 0.2 opisanym w planie.
- Ładowania pliku `.env`. Robi to Node (`--env-file=.env` w skryptach `dev`, `start`, `evals`, `db:setup`).
- Wywołania `loadEnv` w punkcie wejścia aplikacji: nie ma go jeszcze (zadania 1.3 i 7.1).
- Ponownej walidacji nadpisań w `testEnv`.
- Zmian w README (zadanie 9.2).

## Implementation Approach

Najpierw helpery testowe i 8 testów z planu (FAIL: brak modułu), potem implementacja (PASS). Schemat to jeden `z.object` z polami w kolejności tabeli. Każde pole przechodzi przez wspólny preprocess, który zamienia `""` na `undefined`, więc pusta wartość daje wartość domyślną, brak dla pola opcjonalnego albo błąd „wymagane”. Reguły zależne od kilku zmiennych są w jednym `superRefine`. `loadEnv` używa `safeParse` i zamienia `issues` na komunikaty `` `${path}: ${message}` `` budowane wyłącznie z kodu problemu i ograniczeń, nigdy z wejścia.

Commity: faza 1 to jeden commit zadania (`feat(config): validate environment with Zod`), zgodnie z zasadą „jeden commit na zadanie”. Faza 2 to osobny commit (`ci: build the app in the check job`). `/10x-implement` commituje na końcu każdej fazy.

## Critical Implementation Details

**Komunikaty bez wartości.** Nie przepisuj `issue.message` z Zod, a już na pewno nie `issue.input`. Komunikat buduj z `issue.code` i ograniczeń (np. `must be at least 32 characters`, `must match provider:model`, `is required`). Test `never echoes values in errors` sprawdza tylko jeden przypadek, więc reguła musi obowiązywać z konstrukcji, a nie dzięki testowi.

**`superRefine` a błędy pól.** Sprawdzone na Zod 4.6.7: `superRefine` na obiekcie nie uruchamia się, gdy którekolwiek pole ma błąd (`node_modules/zod/v4/core/schemas.js:34-48`). Przy kilku błędach naraz `ConfigError` pokaże najpierw tylko błędy pól, a reguły między zmiennymi dopiero przy kolejnym starcie. Przyjęte świadomie (przegląd planu, F2). Nie obchodź tego przez `when`, bo callback dostałby niezwalidowane dane.

## Phase 1: Moduł konfiguracji (TDD)

### Overview

Helpery testowe i 8 testów z planu (najpierw FAIL), potem `env.ts` i `startup-summary.ts` (PASS), na końcu pełny `.env.example`. Cała faza to jeden commit zadania.

### Changes Required:

#### 1. Helpery testowe

**File**: `tests/support/test-env.ts`

**Intent**: Jedno źródło poprawnej konfiguracji dla testów, żeby kolejne zadania nie składały env ręcznie.

**Contract**:
- `testEnvSource(): Record<string, string>` zwraca dokładnie `{ NODE_ENV: "test", DATABASE_URL: "postgresql://agent:agent@localhost:5432/agent", API_KEY: "k".repeat(32), REDACTION_HMAC_SECRET: "s".repeat(32), OPENAI_API_KEY: "sk-test-000" }`.
- `testEnv(overrides?: Partial<Env>): Env` to `{ ...loadEnv(testEnvSource()), ...overrides }`, bez ponownej walidacji. Musi się kompilować wywołanie `testEnv({ FALLBACK_MODEL: undefined })`.

#### 2. Testy

**File**: `tests/unit/config/env.test.ts`

**Intent**: 8 testów z `docs/PLAN-IMPLEMENTACJI.md:337-359` bez zmian oraz jeden test helpera.

**Contract**: testy z planu (`applies defaults`, `parses "false" as false`, `requires LANGSMITH_API_KEY when tracing`, `requires OPENAI_API_KEY outside test`, `rejects MODEL without provider prefix`, `rejects auto-approve limit above max`, `never echoes values in errors`, `summary masks secrets and DB credentials`) plus `testEnv({ FALLBACK_MODEL: undefined }).FALLBACK_MODEL` równe `undefined`. Importy przez `.js` (`../../../src/config/env.js`, `../../support/test-env.js`).

#### 3. Schemat i `loadEnv`

**File**: `src/config/env.ts`

**Intent**: Walidacja całej konfiguracji przy starcie, z typem `Env` jako jedynym źródłem typów konfiguracji.

**Contract**:
- `envSchema` z polami, typami i wartościami domyślnymi z tabeli zadania 0.2. Regex modelu `^[a-z0-9-]+:.+$` dla `MODEL`, `SUMMARY_MODEL`, `FALLBACK_MODEL` (opcjonalny) i `JUDGE_MODEL`. Liczby przez `z.coerce.number()` z `.int()` tam, gdzie tabela mówi int. Booleany: `z.enum(["true", "false"]).transform((v) => v === "true")`, nigdy `z.coerce.boolean()`. `DATABASE_URL`: URL ze schematem `postgres:` albo `postgresql:`.
- `superRefine`: `OPENAI_API_KEY` wymagany, gdy `NODE_ENV !== "test"`; `LANGSMITH_API_KEY` wymagany, gdy `LANGSMITH_TRACING` jest `true`; `REFUND_AUTO_APPROVE_LIMIT_MINOR ≤ REFUND_MAX_AMOUNT_MINOR`. Każdy problem na ścieżce tej zmiennej, której dotyczy.
- `type Env = z.output<typeof envSchema>`.
- `class ConfigError extends Error { readonly issues: readonly string[] }`, `name = "ConfigError"`, `message = \`Invalid environment: ${issues.join("; ")}\``.
- `loadEnv(source: Record<string, string | undefined>): Env`. Nieznane klucze z `process.env` są pomijane.

#### 4. Podsumowanie startowe

**File**: `src/config/startup-summary.ts`

**Intent**: Bezpieczny wpis do logów startowych z całą konfiguracją.

**Contract**: `buildStartupSummary(env: Env): Record<string, string | number | boolean>`. Zawiera wszystkie klucze `Env`: iteruj `Object.keys(envSchema.shape)`, nie `Object.keys(env)`, bo puste pole opcjonalne znika z obiektu po parsowaniu (sprawdzone). `OPENAI_API_KEY`, `LANGSMITH_API_KEY`, `API_KEY` i `REDACTION_HMAC_SECRET` mają `"set"` albo `"missing"`. `DATABASE_URL` bez danych logowania: `protocol//***@host/path`, gdy URL ma użytkownika lub hasło, inaczej `protocol//host/path`. Query (np. `?sslmode=require`) zostaje, chyba że ma parametr `password`; wtedy cała query jest pomijana. Opcjonalne pole niejawne bez wartości (`FALLBACK_MODEL`) ma `"none"`.

#### 5. Przykładowa konfiguracja

**File**: `.env.example`

**Intent**: Nowa osoba kopiuje plik do `.env`, uzupełnia sekrety i aplikacja startuje.

**Contract**: wszystkie 27 zmiennych z tabeli zadania 0.2, pogrupowane (aplikacja, modele, embeddingi, Postgres, bezpieczeństwo, LangSmith, retrieval, zwroty). Wartości domyślne z tabeli; sekrety i `FALLBACK_MODEL` puste. Nad `API_KEY` i `REDACTION_HMAC_SECRET` komentarz `# openssl rand -hex 32`. Komentarze po polsku, jak dziś. Zachowane obecne komentarze o formacie `provider:model`, docker-compose i LangSmith.

### Success Criteria:

#### Automated Verification:

- Przed implementacją testy nie przechodzą: `npx vitest run tests/unit/config` kończy się FAIL (brak modułu)
- Testy konfiguracji przechodzą: `npx vitest run tests/unit/config`
- Wszystkie testy jednostkowe przechodzą, w tym test architektury: `npm test`
- Typy się zgadzają, także `testEnv({ FALLBACK_MODEL: undefined })`: `npm run typecheck`
- Lint przechodzi: `npm run lint`
- Build przechodzi: `npm run build`
- Każda zmienna z `envSchema` jest w `.env.example` (wypisuje `OK`): `npx tsx --input-type=module -e 'const { envSchema } = await import("./src/config/env.ts"); const { readFileSync } = await import("node:fs"); const f = readFileSync(".env.example", "utf8"); const m = Object.keys(envSchema.shape).filter((k) => !new RegExp(`^${k}=`, "m").test(f)); console.log(m.length ? `MISSING ${m.join(" ")}` : "OK"); process.exit(m.length ? 1 : 0);'`
- `.env.example` z uzupełnionymi sekretami przechodzi przez `loadEnv` (wypisuje `OK`): `npx tsx --input-type=module -e 'const { loadEnv } = await import("./src/config/env.ts"); const { parseEnv } = await import("node:util"); const { readFileSync } = await import("node:fs"); const s = parseEnv(readFileSync(".env.example", "utf8")); loadEnv({ ...s, API_KEY: "k".repeat(32), REDACTION_HMAC_SECRET: "s".repeat(32), OPENAI_API_KEY: "sk-x" }); console.log("OK");'`

#### Manual Verification:

- W `src/config/env.ts` żaden komunikat błędu nie korzysta z `issue.input` ani z wartości zmiennej
- `.env.example` jest czytelny i ma komentarze `# openssl rand -hex 32` przy `API_KEY` i `REDACTION_HMAC_SECRET`

**Implementation Note**: Po zielonej weryfikacji automatycznej zatrzymaj się na ręcznym potwierdzeniu przed fazą 2.

---

## Phase 2: Build w CI

### Overview

Krok `npm run build` w CI i zamknięcie poprawki 6 z health-checka.

### Changes Required:

#### 1. Workflow CI

**File**: `.github/workflows/ci.yml`

**Intent**: Build z `tsconfig.build.json` (inne `include` i `rootDir` niż typecheck) sprawdzany przy każdym PR.

**Contract**: w jobie `check` krok `- run: npm run build` po `npm run typecheck`.

#### 2. Status poprawki

**File**: `context/foundation/health-check.md`

**Intent**: Raport pokazuje, że poprawka 6 jest zrobiona.

**Contract**: w tabeli „Status po poprawkach” wiersz 6 zmienia stan z „Odłożone” na „Zrobione (zadanie 0.2)”, bez SHA (commit jeszcze nie istnieje).

### Success Criteria:

#### Automated Verification:

- Pełna bramka z buildem lokalnie: `npm run typecheck && npm run build && npm run lint && npm test`
- `.github/workflows/ci.yml` ma krok `npm run build`: `grep -n "npm run build" .github/workflows/ci.yml`

#### Manual Verification:

- Po `git push` job `check` w GitHub Actions przechodzi

---

## Testing Strategy

### Unit Tests:

- 8 testów z planu: wartości domyślne, boolean `"false"`, warunkowe `LANGSMITH_API_KEY` i `OPENAI_API_KEY`, regex modelu, reguła limitów zwrotów, brak wartości w błędach, maskowanie w podsumowaniu.
- Test helpera `testEnv({ FALLBACK_MODEL: undefined })` (typy sprawdza `npm run typecheck`).

### Integration Tests:

- Brak. Moduł nie ma zależności zewnętrznych.

### Manual Testing Steps:

1. `cp .env.example .env`, uzupełnij `API_KEY` i `REDACTION_HMAC_SECRET` (`openssl rand -hex 32`) oraz `OPENAI_API_KEY`.
2. Jednorazowo: `npx tsx --env-file=.env -e 'import("./src/config/env.ts").then(async (m) => { const { buildStartupSummary } = await import("./src/config/startup-summary.ts"); console.log(buildStartupSummary(m.loadEnv(process.env))); })'` i sprawdź, że w wyniku nie ma sekretów ani hasła z `DATABASE_URL`.
3. Ustaw `API_KEY=krotki` i powtórz: błąd `ConfigError` bez tekstu `krotki`.

## Performance Considerations

Brak. `loadEnv` działa raz przy starcie.

## Migration Notes

Brak danych do migracji. Osoby z istniejącym `.env` muszą dopisać `API_KEY` (≥ 32 znaki), bo jest wymagany.

## References

- Zadanie: `docs/PLAN-IMPLEMENTACJI.md:292-372`
- Global Constraints: `docs/PLAN-IMPLEMENTACJI.md:17-42`
- Późniejsze zmiany `envSchema`: `docs/PLAN-IMPLEMENTACJI.md:1977`, `:2188`, `:4057`
- Poprawka 6: `context/foundation/health-check.md`
- Reguły Zod 4 i narzędzi: `CLAUDE.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Moduł konfiguracji (TDD)

#### Automated

- [x] 1.1 Przed implementacją testy nie przechodzą: `npx vitest run tests/unit/config` kończy się FAIL (brak modułu) — a99fe6e
- [x] 1.2 Testy konfiguracji przechodzą: `npx vitest run tests/unit/config` — a99fe6e
- [x] 1.3 Wszystkie testy jednostkowe przechodzą, w tym test architektury: `npm test` — a99fe6e
- [x] 1.4 Typy się zgadzają, także `testEnv({ FALLBACK_MODEL: undefined })`: `npm run typecheck` — a99fe6e
- [x] 1.5 Lint przechodzi: `npm run lint` — a99fe6e
- [x] 1.6 Build przechodzi: `npm run build` — a99fe6e
- [x] 1.7 Każda zmienna z `envSchema` jest w `.env.example` — a99fe6e
- [x] 1.8 `.env.example` z uzupełnionymi sekretami przechodzi przez `loadEnv` — a99fe6e

#### Manual

- [x] 1.9 W `src/config/env.ts` żaden komunikat błędu nie korzysta z `issue.input` ani z wartości zmiennej — a99fe6e
- [x] 1.10 `.env.example` jest czytelny i ma komentarze `# openssl rand -hex 32` przy `API_KEY` i `REDACTION_HMAC_SECRET` — a99fe6e

### Phase 2: Build w CI

#### Automated

- [x] 2.1 Pełna bramka z buildem lokalnie: `npm run typecheck && npm run build && npm run lint && npm test` — 522d4c8
- [x] 2.2 `.github/workflows/ci.yml` ma krok `npm run build` — 522d4c8

#### Manual

- [ ] 2.3 Po `git push` job `check` w GitHub Actions przechodzi
