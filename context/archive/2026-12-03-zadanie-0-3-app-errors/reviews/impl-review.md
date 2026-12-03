<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Błędy aplikacji (zadanie 0.3)

- **Plan**: context/changes/zadanie-0-3-app-errors/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1
- **Date**: 2026-12-03
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Findings

### F1 — toAppError może rzucić wyjątek

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/errors/app-error.ts:64-98
- **Detail**: Funkcja działa w handlerach błędów, więc nie może rzucać. Rzuca jednak w trzech przypadkach, potwierdzonych skryptem testowym. (1) Cykl `cause` w `MiddlewareError` (`isInstance` sprawdza tylko markę, a ją da się podrobić) daje `RangeError: Maximum call stack size exceeded`. (2) Getter `name` albo `status`, który rzuca, oraz Proxy albo unieważnione Proxy rzucają przy `instanceof` lub odczycie pola. (3) Podrobiony `ZodError` bez `issues` daje `Cannot read properties of undefined`.
- **Fix**: Rozpakowywać w pętli z limitem głębokości (np. 10). Ciało funkcji za regułą 1 owinąć w `try/catch`, które zwraca `INTERNAL`, i dodać 2 testy: z rzucającym getterem i z cyklem `cause`.
- **Decision**: FIXED — unwrap w pętli (MAX_UNWRAP 10) + try/catch → INTERNAL; testy: cykl cause, rzucający getter, revoked proxy

### F2 — details.paths bez limitu

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/errors/app-error.ts:81-82
- **Detail**: `paths` przepisuje klucze rekordów z wejścia bez zmian, więc np. `"sk-live-…"` trafia do `details` i do logów. Lista nie ma limitu (100 tys. złych elementów to 100 tys. ścieżek). Błąd na poziomie korzenia daje pustą ścieżkę `""`.
- **Fix**: Brać pierwsze 20 ścieżek, dodać flagę `truncated` i pomijać puste ścieżki.
- **Decision**: FIXED — MAX_PATHS 20 + `truncated: true`, puste ścieżki pomijane; test

### F3 — instanceof przy dwóch kopiach pakietu

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/errors/app-error.ts:84
- **Detail**: `GraphRecursionError` i `ToolCallLimitExceededError` nie mają `Symbol.hasInstance`. Gdyby w `node_modules` pojawiła się druga kopia `@langchain/langgraph` (np. przez `langgraph-cli`), reguła 4 po cichu przestanie działać i błąd trafi do INTERNAL. Dziś jest jedna kopia.
- **Fix**: Dodać warunek zapasowy `name === "GraphRecursionError" || name === "ToolCallLimitExceededError"`.
- **Decision**: FIXED — zapasowy warunek po `name` w regule 4; test dla obu nazw

## Notes (bez ustaleń)

- Plan wspomina literał `as const` w opisie podejścia, a kod używa zwykłej unii. Kontrakt jest zachowany.
- Każdy wewnętrzny `ZodError` daje dziś 400 z regułą 3. Tak mówi plan; zadanie 10.1 zmienia to na INTERNAL.
- Błędy body-parsera (`status` 413/400) dają INTERNAL. To decyzja dla filtra HTTP w zadaniu 7.x.
