# Błędy aplikacji (zadanie 0.3) Implementation Plan

## Overview

Wspólny typ błędu dla całej aplikacji: `AppError` z kodem i statusem HTTP oraz `toAppError`, która zamienia dowolny rzucony błąd (Zod, LangGraph, middleware `langchain`, dostawca modelu, abort/timeout) na `AppError`. Na tym module opierają się filtr wyjątków API (7.x), strumień SSE (7.4), porty repozytoriów (3.x) i reguły z zadań 10.1, 10.x i 11.x.

## Current State Analysis

- `src/errors/` jest pusty. Jedyny kod w `src/` to `src/config/` z zadania 0.2.
- Specyfikacja jest w `docs/PLAN-IMPLEMENTACJI.md:374-423`: 16 kodów, tabela statusów, 8 reguł `toAppError` w ustalonej kolejności i przykładowe testy.
- API bibliotek sprawdzone w `.d.ts`:
  - `MiddlewareError` (`langchain`): prywatny konstruktor, `static wrap(error, middlewareName): Error`, `static isInstance(error): error is MiddlewareError` (`node_modules/langchain/dist/agents/errors.d.ts:47-66`).
  - `ToolCallLimitExceededError` (`langchain`) `extends Error` (`node_modules/langchain/dist/agents/middleware/toolCallLimit.d.ts:10`).
  - `GraphRecursionError` (`@langchain/langgraph`), konstruktor `(message?, fields?)` (`node_modules/@langchain/langgraph/dist/errors.d.ts:15`).
  - `APIConnectionError` i `APIConnectionTimeoutError` (`openai`) mają `status: undefined`, więc łapie je tylko warunek na nazwie z reguły 7 (`node_modules/openai/core/error.d.ts:24-30`).
- Granice architektury (`tests/support/import-graph.js`): `langchain` jest zabroniony tylko w `src/domain/**`, więc import w `src/errors/` jest dozwolony.

## Desired End State

`src/errors/app-error.ts` eksportuje `AppErrorCode`, `HTTP_STATUS`, `AppError` i `toAppError` zgodnie z interfejsem z planu, a do konstruktora dochodzi opcjonalne `{ cause }`. Każda reguła `toAppError` ma osobny test. Do klienta nie wychodzi żaden tekst z oryginalnego błędu: reguły 3–8 ustawiają stały komunikat przypisany do kodu. Bramka `typecheck`, `lint`, `test`, `build` przechodzi.

### Key Discoveries:

- `MiddlewareError.wrap` nie opakowuje `GraphBubbleUp` (np. `GraphInterrupt`) ani `ModelRefusalError`; zwraca je bez zmian (`errors.d.ts:50-58`). Reguła 2 dotyczy tylko prawdziwych opakowań.
- `APIConnectionTimeoutError` nie nazywa się `TimeoutError`, więc reguła 5 jej nie złapie i trafi do reguły 7 (`UPSTREAM_UNAVAILABLE`). To zgodne z intencją: timeout połączenia z dostawcą to niedostępny dostawca, nie timeout przebiegu.
- `loadEnv` buduje ścieżki przez `issue.path.map(String).join(".")` (`src/config/env.ts:128`). `details.paths` używa tego samego formatu.
- Zadanie 10.1 zmieni później regułę 3 (`ZodError` → `INTERNAL`), a 11.x doda `RATE_LIMITED` (429). Kody i komunikaty mają być w jednej tabeli, a reguły w jednej funkcji, żeby te zmiany były jednoliniowe.

## What We're NOT Doing

- Reguły i kody z późniejszych zadań: `ZodError` → `INTERNAL` (10.1), `RATE_LIMITED` (11.x), `"ModelCallLimitMiddlewareError"` w regule 4 (zadanie z `src/middleware/stack.ts`).
- Mapowanie `MiddlewareError` z `cause: ZodError` na `INVALID_DECISION` (zadanie 7.5, poziom endpointu).
- Filtr wyjątków NestJS, serializacja do body HTTP, logowanie.
- Stałe komunikaty dla kodów, których `toAppError` nie produkuje (`NOT_FOUND`, `THREAD_BUSY` itd.). Ich komunikat podaje wywołujący `new AppError(...)`.

## Implementation Approach

Jeden plik bez stanu. Kody są w literale `as const`, z którego pochodzi `AppErrorCode`. `HTTP_STATUS` to zamrożony obiekt. Reguły `toAppError` to kolejne `if` w kolejności z planu. Pola `name` i `status` odczytujemy defensywnie z dowolnego obiektu, bo błąd dostawcy nie musi być instancją znanej klasy. Testy powstają przed implementacją (TDD jak w planie zadania).

## Phase 1: AppError i toAppError (TDD)

### Overview

Testy dla każdej reguły i statusu, potem implementacja i bramka. Faza kończy się jednym commitem `feat(errors): add AppError with HTTP mapping` (nazwa z planu zadania).

### Changes Required:

#### 1. Testy

**File**: `tests/unit/errors/app-error.test.ts`

**Intent**: Test każdej reguły `toAppError` (po jednym przypadku na każdą z 8, w tym oba warianty reguły 4 i trzy warianty reguły 7) oraz testy kontraktu `AppError`. Najpierw muszą nie przechodzić, bo modułu jeszcze nie ma.

**Contract**: Testy obowiązkowe poza czterema przykładami z `docs/PLAN-IMPLEMENTACJI.md:414-417`:
- `AppError`: `httpStatus` pochodzi z `HTTP_STATUS[code]`, `name === "AppError"`, `instanceof Error`, `details` i `cause` są zachowane.
- `HTTP_STATUS` ma wpis dla każdego z 16 kodów, a wartości zgadzają się z tabelą (jeden test tablicowy).
- Reguła 1: ten sam obiekt (`toBe`).
- Reguła 2: `MiddlewareError.wrap(...)` jest rozpakowywany rekurencyjnie. Opakowanie bez `cause` trafia do kolejnych reguł i kończy jako `INTERNAL`.
- Reguła 3: `ZodError` z dwoma problemami daje `details.paths` z napisami z kropką i bez duplikatów.
- Reguła 7: `status: 429`, `status: 503`, `name: "APIConnectionError"` dają `UPSTREAM_UNAVAILABLE`. `status: 404` daje `INTERNAL`.
- Reguła 8: wejście inne niż `Error` (`"str"`, `null`) daje `INTERNAL`. Dla każdej reguły 3–8 `message` nie zawiera tekstu oryginału, a `cause` wskazuje na oryginał.

#### 2. Moduł błędów

**File**: `src/errors/app-error.ts`

**Intent**: Implementacja interfejsu z zadania 0.3. Rozszerzenie względem planu: opcjonalny czwarty argument konstruktora `{ cause }`, żeby logi widziały prawdziwą przyczynę, a body nie. Reguły 3–8 ustawiają stały komunikat dla kodu zamiast tekstu oryginału.

**Contract**:
- `AppErrorCode`: unia 16 kodów z tabeli zadania.
- `HTTP_STATUS: Readonly<Record<AppErrorCode, number>>`, zamrożony (`Object.freeze`).
- `class AppError extends Error { readonly code; readonly httpStatus; readonly details?; constructor(code: AppErrorCode, message: string, details?: Record<string, unknown>, options?: { cause?: unknown }) }`, `name = "AppError"`. `cause` przechodzi do `super(message, options)`.
- `toAppError(error: unknown): AppError`, reguły w kolejności:
  1. `instanceof AppError` → bez zmian.
  2. `MiddlewareError.isInstance(error) && error.cause !== undefined` → `toAppError(error.cause)`.
  3. `instanceof ZodError` (z `zod`) → `VALIDATION_FAILED`, `"Invalid input"`, `details: { paths }`, gdzie `paths` to unikalne `issue.path.map(String).join(".")` w kolejności problemów.
  4. `instanceof GraphRecursionError` albo `instanceof ToolCallLimitExceededError` → `RUN_LIMIT_EXCEEDED`, `"Run limit exceeded"`.
  5. `name === "TimeoutError"` → `RUN_TIMEOUT`, `"Run timed out"`.
  6. `name === "AbortError"` → `RUN_ABORTED`, `"Run aborted"`.
  7. `typeof status === "number" && (status === 429 || status >= 500)` albo `name.startsWith("APIConnection")` → `UPSTREAM_UNAVAILABLE`, `"Upstream service unavailable"`.
  8. Wszystko inne → `INTERNAL`, `"Internal error"`.
  Reguły 3–8 przekazują oryginał jako `cause`. `name` i `status` czytamy z dowolnego obiektu (nie tylko `Error`). Brak pola albo inny typ oznacza, że reguła nie pasuje.

### Success Criteria:

#### Automated Verification:

- Testy nie przechodzą przed implementacją: `npx vitest run tests/unit/errors` daje FAIL (brak modułu)
- Testy modułu przechodzą: `npx vitest run tests/unit/errors`
- Bramka repo przechodzi: `npm run typecheck && npm run lint && npm test`
- Build przechodzi: `npm run build`

---

## Testing Strategy

### Unit Tests:

- Jeden test na regułę, a przy regułach 4 i 7 na każdy wariant warunku.
- Kolejność reguł: `MiddlewareError` opakowujący `GraphRecursionError` daje `RUN_LIMIT_EXCEEDED`, nie `INTERNAL`.
- Granice reguły 7: 429 i 500 pasują, 404 i 499 nie.
- Brak wycieku: oryginalny komunikat z sekretem nie trafia do `message` przy żadnej regule 3–8.

## References

- Specyfikacja: `docs/PLAN-IMPLEMENTACJI.md:374-423`
- Późniejsze zmiany modułu: `docs/PLAN-IMPLEMENTACJI.md:1974-1999` (10.1), `:2149-2162` (`RATE_LIMITED`), `:2598-2630` (reguła 4)
- Wzorzec komunikatów bez wartości: `src/config/env.ts:83-134`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: AppError i toAppError (TDD)

#### Automated

- [x] 1.1 Testy nie przechodzą przed implementacją — afb8122
- [x] 1.2 Testy modułu przechodzą — afb8122
- [x] 1.3 Bramka repo przechodzi — afb8122
- [x] 1.4 Build przechodzi — afb8122
