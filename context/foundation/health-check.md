---
project: langchain-agent-template
checked_at: 2026-12-03T15:56:59+01:00
health_status: needs-attention
context_type: brownfield
language_family: js
stack_assessment_available: true
checks_run:
  - lockfile
  - dependency_audit
  - outdated_deps
  - test_runner
  - ci_cd
  - configuration
audit_findings:
  critical: 1
  high: 4
  moderate: 2
  low: 0
test_runner_detected: true
ci_provider: GitHub Actions
recommended_fixes: 7
---

## Dependency Health

### Lockfile

```
Status: present (package-lock.json)
Package manager: npm
```

CI instaluje przez `npm ci`, więc build jest odtwarzalny. Wersje w `package.json` są przypięte dokładnie (bez `^`).

### Security Audit

```
Tool: npm audit --json
Summary: 1 CRITICAL, 4 HIGH, 2 MODERATE, 0 LOW
Direct vs transitive: 1 direct (@langchain/langgraph-cli, devDependency), 6 transitive — all under @langchain/langgraph-cli
Production only (npm audit --omit=dev): 0 vulnerabilities
```

Wszystkie ustalenia pochodzą z jednego narzędzia deweloperskiego: `@langchain/langgraph-cli` 1.8.1 (skrypt `npm run langgraph:dev`, lokalne LangGraph Studio). Nic z tego nie trafia do `dependencies` ani do obrazu aplikacji.

#### CRITICAL findings

- **cross-spawn** 7.0.6 (przez `langgraph-cli` → `execa`) — GHSA-ghv9-86vm-4v8m: wstrzyknięcie polecenia przy uruchamianiu plików wsadowych, tylko na Windows. Fix: `npm audit fix` (bez `--force`) według npm jest możliwy; na Linuksie i w CI ryzyko nie występuje.

#### HIGH findings

- **extract-zip** 2.0.1 (przez `langgraph-cli` i `create-langgraph`) — GHSA-jmr9-qjv8-65gv, GHSA-7pqw-9j4j-h8q3: path traversal i zapis dowolnych plików przez symlinki w archiwum. Fix: brak poprawionej wersji; `langgraph-cli` 1.9.0 nadal wymaga `extract-zip@^2.0.1`. Ryzyko tylko przy rozpakowywaniu niezaufanego szablonu (`create-langgraph`), którego projekt nie używa.
- **tar** 7.5.23 (przez `langgraph-cli`) — GHSA-25mm-r35j-6hgm, GHSA-mhqm-9wj8-w7r4: obejście ograniczenia symlinków i zawieszenie przy błędnym wpisie. Fix: `npm audit fix` według npm jest możliwy.
- **@langchain/langgraph-cli** 1.8.1 i **create-langgraph** 1.1.5 — oznaczone jako HIGH tylko dlatego, że zawierają `extract-zip` i `tar`.

MODERATE:
- **@hono/node-server** 1.19.19 (przez `@hono/node-ws` w `@langchain/langgraph-api`) — GHSA-rmxm-3fg6-px4f: `serveStatic` dekoduje ścieżkę dwukrotnie i omija middleware. Dotyczy tylko lokalnego serwera Studio.
- **@hono/node-ws** 1.3.1 — przez `@hono/node-server`.

### Outdated Dependencies

```
Packages with major version gaps: 1
```

- **@types/node**: 22.20.5 → 26.6.11. Celowe: typy odpowiadają runtime Node 22 (`.nvmrc`). Nie aktualizować.

Pozostałe różnice to wersje patch i minor: `@langchain/core` 1.4.1 → 1.5.1, `@langchain/langgraph` 1.7.4 → 1.7.7, `@langchain/langgraph-checkpoint-postgres` 1.1.4 → 1.2.0, `@langchain/langgraph-cli` 1.8.1 → 1.9.0, `@langchain/openai` 1.8.4 → 1.8.6, `langchain` 1.6.6 → 1.6.9, `langsmith` 0.12.0 → 0.14.3, `@biomejs/biome` 2.6.8 → 2.6.10, `vitest` 5.1.1 → 5.1.2. Wersje są przypięte w `docs/PLAN-IMPLEMENTACJI.md` (Tech Stack, ustalenia z weryfikacji), więc aktualizacja to zmiana planu, a nie samego `package.json`. Uwaga na `langsmith`: w wersjach 0.x minor może łamać API.

## Test Suite

```
Test runner: Vitest
Tests found: 20 tests (1 file: tests/unit/architecture.test.ts)
Test execution: passing
```

```
Configuration: vitest.config.ts (projects: unit, integration)
Framework: Vitest 5.1.1
```

`npm test` (projekt `unit`) przechodzi w 151 ms. Projekt `integration` nie ma jeszcze plików i kończy się kodem 0 dzięki `passWithNoTests: true`. `npm run typecheck` i `npm run lint` (Biome, 10 plików) przechodzą bez błędów.

Agent może weryfikować swoje zmiany od pierwszego zadania. Test architektury pilnuje granic modułów, zanim pojawi się kod w `src/`.

## CI/CD

```
Provider: GitHub Actions
Configuration: .github/workflows/ci.yml
```

| Stage | Status | Notes |
|---|---|---|
| Lint | ✓ | `npm run lint` (Biome) |
| Test | ✓ | `npm test` (Vitest, projekt `unit`); integracja nie jest uruchamiana |
| Build | ✗ | brak `npm run build`; dziś i tak by nie przeszedł (zob. Configuration) |
| Type check | ✓ | `npm run typecheck` (`tsc --noEmit`) |
| Security | ✗ | brak `npm audit`, Dependabot i CodeQL |

Job `evals` uruchamia się tylko dla PR i jest zaślepką (`echo`), co jest zgodne z planem (zadanie 8.3). Akcje są przypięte tagiem (`actions/checkout@v4`), a nie SHA; plan obejmuje to w zadaniu 11.21.

## Configuration

### High severity

Brak.

### Medium severity

- **Wersja Node** — `.nvmrc` = `22`, `engines.node` = `>=22`, a plan (Global Constraints) wymaga `>=22.12` ze względu na `nestjs-pino` 5.3.2. Lokalnie działa Node 24.21.0, a CI używa 22, więc testy lokalne i w CI biegną na różnych wersjach. Fix: `engines.node` = `>=22.12` w `package.json` i `nvm use` przed pracą.
- **`npm run build` nie przechodzi** — `error TS18003: No inputs were found in config file 'tsconfig.build.json'`, bo `src/` zawiera tylko `.gitkeep`. Polecenie kończy się kodem niezerowym, ale nikt go dziś nie uruchamia. Fix: zniknie po zadaniu 0.2 (`src/config/env.ts`); wtedy dodać krok `npm run build` do CI.
- **`src/http/` zamiast `src/api/`** — szkielet katalogów przeczy planowi (ADR 0001, tabela korekt README). Fix: `git mv src/http src/api` albo usunięcie `src/http/` i utworzenie `src/api/` w zadaniu 7.1.

### Low severity

- **`.editorconfig`** — brak. Biome formatuje kod TS/JSON, ale nie Markdown (`!**/*.md` w `biome.json`), a dokumentacja to większość repozytorium. Fix: dodać `.editorconfig` z `indent_style = space`, `indent_size = 2`, `charset = utf-8`, `end_of_line = lf`, `insert_final_newline = true`.

Obecne: `package-lock.json`, `biome.json` (formatter i linter), `tsconfig.json` ze `strict: true`, `.gitignore`, `.env.example`, `CLAUDE.md`.

## Stack Assessment Cross-Reference

```
Stack assessment: context/foundation/stack-assessment.md
Agent readiness (from stack-assess): ready-with-compensation
```

| Quality Gate Gap | Health-Check Finding | Status |
|---|---|---|
| LangChain/LangGraph: stare API w danych treningowych | `CLAUDE.md` nie ma listy „używaj / nie używaj”; test architektury łapie tylko `Annotation` w `src/graphs/` | Not mitigated |
| LangChain/LangGraph: konwencje tylko w README i planie | `CLAUDE.md` opisuje proces 10x, bez struktury i granic; brak `AGENTS.md`. Granice sprawdza test architektury (20 testów, zielony) | Partly mitigated |
| Rozjazd `src/http/` i `src/api/` | Katalog `src/http/` nadal istnieje | Reinforced |
| Zod 4 kontra Zod 3 | Brak reguł Zod 4 w `CLAUDE.md`; zadanie 0.2 będzie pierwszym kodem z Zod | Not mitigated |
| Biome, TypeScript 7, `tsx` | Biome działa lokalnie i w CI; `tsc --noEmit` w CI | Mitigated |

Typowanie jest wzmocnione podwójnie: `strict: true` w `tsconfig.json` i `tsc --noEmit` w CI.

## Recommended Fixes

### Fix before agent work (Category A)

### 1. Podatności w łańcuchu `@langchain/langgraph-cli`

**Impact**: agent, który uruchomi `npm audit`, zobaczy CRITICAL i może próbować `npm audit fix --force`, co zmieni przypięte wersje. Realne ryzyko jest niskie: tylko narzędzie deweloperskie, a CRITICAL dotyczy tylko Windows.
**Severity**: medium
**Effort**: moderate (15–30 min)
**Fix**:

```bash
npm audit fix            # bez --force; ma podbić tar, cross-spawn i @hono/node-server w lockfile
npm audit --omit=dev     # musi zostać: found 0 vulnerabilities
npm run langgraph:dev    # sprawdź, czy Studio nadal startuje
```

`extract-zip` nie ma poprawki. Zapisz akceptację ryzyka w `docs/TO-BE-DISCUSSED.md` albo w opisie PR: narzędzie tylko lokalne, bez `create-langgraph`.

### 2. Wersja Node niezgodna z planem

**Impact**: agent uruchamia testy na Node 24, CI na 22. Różnice w runtime (np. `--env-file`, `fetch`, moduły ESM) wyjdą dopiero w CI.
**Severity**: medium
**Effort**: quick (< 5 min)
**Fix**:

```bash
npm pkg set engines.node=">=22.12"
nvm use   # czyta .nvmrc = 22
```

Ten sam rozjazd jest odnotowany w notatkach `docs/komendy` (uwagi do etapu 0).

### 3. Brak kroku bezpieczeństwa w CI

**Impact**: nowa podatność w zależnościach produkcyjnych przejdzie niezauważona przez PR otwarty przez agenta.
**Severity**: medium
**Effort**: quick (< 5 min)
**Fix**: w `.github/workflows/ci.yml`, w jobie `check` po `npm ci`:

```yaml
      - run: npm audit --omit=dev --audit-level=high
```

### 4. Reguły kompensujące ze `stack-assessment.md` nie są w pliku instrukcji

**Impact**: zadanie 0.2 to pierwszy kod z Zod 4, a etapy 5–6 z LangChain v1. Bez reguł agent użyje Zod 3 i API 0.x.
**Severity**: medium
**Effort**: quick (< 5 min)
**Fix**: wklej do `CLAUDE.md` sekcje „LangChain v1 i LangGraph 1.7: używaj / nie używaj” oraz „Zod 4” z `context/foundation/stack-assessment.md`. Przedtem sprawdź nazwy `createMiddleware` i `tool()` w `node_modules/langchain/dist/*.d.ts`. Pełne `AGENTS.md` zostaje w kategorii B.

### 5. `src/http/` zamiast `src/api/`

**Impact**: agent buduje warstwę HTTP tam, gdzie widzi katalog, a test architektury zezwala na `@nestjs/*` tylko w `src/api/**`. Skończy się czerwonym testem albo wyłączaniem reguły.
**Severity**: low
**Effort**: quick (< 5 min)
**Fix**:

```bash
git mv src/http src/api
```

### 6. `npm run build` bez wejścia i bez kroku w CI

**Impact**: dziś brak; po zadaniu 0.2 build bez sprawdzenia w CI może się rozjechać z `tsc --noEmit` (`tsconfig.build.json` ma inny `include` i `rootDir`).
**Severity**: low
**Effort**: quick (< 5 min), po zadaniu 0.2
**Fix**: po pierwszym pliku w `src/` dodaj w `ci.yml` krok `- run: npm run build`.

### 7. Brak `.editorconfig`

**Impact**: Markdown jest poza Biome, a plan i dokumentacja to główne wejście agenta. Bez reguł edytory i agenci mieszają końce linii i wcięcia.
**Severity**: low
**Effort**: quick (< 5 min)
**Fix**:

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 2
insert_final_newline = true
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
```

### Addressed in upcoming lessons (Category B)

### Plik `AGENTS.md`

**Lesson**: [Agent Onboarding: Agents.md, AI Rules i feedback loops (M1L4)](https://platforma.przeprogramowani.pl/external/10xdevs-3/m1-l4)
**What you'll do there**: `/10x-agents-md` i `/10x-rule-review` na podstawie zadania 11.22 i reguł ze `stack-assessment.md`.

### Wdrożenie i obraz Dockera

**Lesson**: [Sprint Zero z Agentem: infrastruktura, walking skeleton i pierwszy deploy (M1L5)](https://platforma.przeprogramowani.pl/external/10xdevs-3/m1-l5)
**What you'll do there**: cel wdrożenia i pierwszy deploy; w planie `Dockerfile` to zadanie 10.9, a publikacja obrazu i zabezpieczenia workflow (przypięcie akcji SHA) to zadanie 11.21.

### Bramka ewaluacji w CI

**Lesson**: [Sprint Zero z Agentem: infrastruktura, walking skeleton i pierwszy deploy (M1L5)](https://platforma.przeprogramowani.pl/external/10xdevs-3/m1-l5)
**What you'll do there**: rozbudowa CI; job `evals` zastąpi zaślepkę w zadaniu 8.3, testy integracyjne dojdą od etapu 4.

## Status po poprawkach (2026-12-03)

| # | Poprawka | Stan |
|---|---|---|
| 1 | `npm audit fix` | Zrobione: `cross-spawn` 7.0.6 → 7.1.2, `tar` 7.5.23 → 7.5.24. CRITICAL zniknęło. Zostaje 4 HIGH i 2 MODERATE, wszystkie w `@langchain/langgraph-cli`: `extract-zip` nie ma poprawki, `tar` wymaga 8.x, a `@hono/node-server` 2.x, czego `langgraph-cli` nie dopuszcza. Ryzyko przyjęte: narzędzie tylko lokalne, bez `create-langgraph`; `npm audit --omit=dev` = 0. Wrócić, gdy wyjdzie `langgraph-cli` z nowymi zależnościami. |
| 2 | Node | Zrobione: `engines.node` = `>=22.12`. |
| 3 | Audyt w CI | Zrobione: `npm audit --omit=dev --audit-level=high` w jobie `check`. |
| 4 | Reguły w `CLAUDE.md` | Zrobione: stos, LangChain v1, granice modułów, Zod 4, narzędzia. Nazwy API sprawdzone w `node_modules/langchain/dist/index.d.ts`. |
| 5 | `src/api/` | Zrobione: `src/http/` usunięty, `src/api/.gitkeep` dodany. README poprawia zadanie 9.2. |
| 6 | Build w CI | Odłożone: `npm run build` kończy się `TS18003`, dopóki `src/` jest pusty. Dodać krok po zadaniu 0.2. |
| 7 | `.editorconfig` | Zrobione. |

## Summary

Health status: needs-attention

Projekt jest zdrowy jak na szkielet: lockfile i przypięte wersje, strict TypeScript, Biome, 20 zielonych testów z testem architektury i CI z typecheck, lint i testami. Formalnie audyt pokazuje 1 CRITICAL i 4 HIGH, co według reguły dawałoby `critical-issues`. Wszystkie te ustalenia leżą jednak w narzędziu deweloperskim `@langchain/langgraph-cli`, CRITICAL dotyczy tylko Windows, a audyt zależności produkcyjnych daje 0. Dlatego werdykt to `needs-attention`. Właściwe luki to rozjazd wersji Node, brak kroku bezpieczeństwa w CI i brak reguł kompensujących w `CLAUDE.md` przed pierwszym kodem z Zod 4 i LangChain v1.

Next step: poprawki 2–5 (każda poniżej 5 minut), potem zadanie 0.2 przez `/10x-new`, a w lekcji M1L4 `AGENTS.md`.
