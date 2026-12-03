# Błędy aplikacji (zadanie 0.3) — Plan Brief

> Full plan: `context/changes/zadanie-0-3-app-errors/plan.md`

## What & Why

Aplikacja potrzebuje jednego typu błędu z kodem i statusem HTTP oraz funkcji, która zamienia każdy rzucony błąd (Zod, LangGraph, middleware `langchain`, dostawca modelu, abort/timeout) na ten typ. Korzystają z niej filtr wyjątków API, strumień SSE i porty repozytoriów. Klient nie może zobaczyć tekstu oryginalnego błędu.

## Starting Point

`src/errors/` jest pusty. Specyfikacja jest w `docs/PLAN-IMPLEMENTACJI.md:374-423`: 16 kodów, tabela statusów i 8 reguł w ustalonej kolejności. API `MiddlewareError`, `GraphRecursionError`, `ToolCallLimitExceededError` i błędów `openai` jest sprawdzone w `.d.ts`.

## Desired End State

`src/errors/app-error.ts` eksportuje `AppErrorCode`, `HTTP_STATUS`, `AppError` i `toAppError`. Każda reguła ma test. Zmapowany błąd ma stały komunikat dla swojego kodu, a oryginał jest tylko w `cause`, dla logów.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
|---|---|---|
| Komunikat w regułach 3–7 | Stały dla kodu (np. `"Run timed out"`), nie tekst oryginału | Komunikat dostawcy albo Zod może zdradzić dane wejściowe lub infrastrukturę; ta sama zasada co w `ConfigError`. |
| Oryginalny błąd | Zachowany jako standardowe `cause` (opcjonalny czwarty argument konstruktora) | Logi widzą prawdziwą przyczynę `INTERNAL`; body HTTP nie serializuje `cause`. |
| `details.paths` dla `ZodError` | Unikalne napisy z kropką, np. `"body.items.1.qty"` | Ten sam format co `loadEnv`. |
| Reguła 7, nazwa | `name.startsWith("APIConnection")` | Łapie `APIConnectionError` i `APIConnectionTimeoutError` z `openai`, które nie mają `status`. |
| Zakres | Tylko zadanie 0.3, bez zmian z 10.1 i 11.x | Testy późniejszych zadań zakładają ten stan. |

## Scope

**In scope:**
- `src/errors/app-error.ts`
- `tests/unit/errors/app-error.test.ts` (test na każdą regułę, tabelę statusów i kontrakt `AppError`)

**Out of scope:**
- `ZodError` → `INTERNAL` (10.1), `RATE_LIMITED` (11.x), `ModelCallLimitMiddlewareError` w regule 4
- `INVALID_DECISION` dla `MiddlewareError` z `ZodError` (7.5)
- Filtr NestJS, body HTTP, logowanie

## Architecture / Approach

Jeden bezstanowy moduł. Kody są w literale `as const`, a `HTTP_STATUS` jest zamrożony. `toAppError` sprawdza kolejne `if` w kolejności z planu, a `MiddlewareError` rozpakowuje rekurencyjnie. `name` i `status` czyta defensywnie z dowolnego obiektu.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. AppError i toAppError (TDD) | Moduł, testy; commit `feat(errors): add AppError with HTTP mapping` | Zła kolejność reguł (np. `MiddlewareError` trafia do `INTERNAL` przed rozpakowaniem) |

**Prerequisites:** zadania 0.1 i 0.2 (zrobione), Node 22.12+ (`nvm use`).
**Estimated effort:** krótka sesja, 1 faza.

## Open Risks & Assumptions

- Czwarty argument konstruktora wykracza poza sygnaturę z planu. Jest opcjonalny, więc wywołania z późniejszych zadań (`new AppError(code, msg, details)`) działają bez zmian.
- `instanceof` dla klas z `langchain` i `@langchain/langgraph` zakłada jedną kopię pakietu w `node_modules`. Dla `MiddlewareError` używamy `isInstance`, które działa po marce.

## Success Criteria (Summary)

- Każda reguła `toAppError` ma test i daje kod i status z tabeli zadania.
- Żaden zmapowany błąd nie przenosi tekstu oryginału do `message`.
- `npm run typecheck && npm run lint && npm test` i `npm run build` przechodzą.
