<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Pierwsza odpowiedź modelu (S-01)

- **Plan**: context/changes/first-model-reply/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success Criteria: `npm run typecheck && npm run lint && npm test` zielone (17 plików, 205 testów). Wiersze Manual 1.3 i 3.4 czekają na sprawdzenie.

## Findings

### F1 — Timeout biegu u OpenAI daje 499 RUN_ABORTED zamiast 504 RUN_TIMEOUT

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/chat/chat.service.ts:17, src/errors/app-error.ts:124
- **Detail**: `@langchain/openai` zamienia `APIUserAbortError` na `Error{name:"AbortError"}` (`node_modules/@langchain/openai/dist/utils/client.js:17-20`). Gdy `AbortSignal.timeout(RUN_TIMEOUT_MS)` przerwie wywołanie, reguła 6 daje `RUN_ABORTED` (499). Filtr loguje to na poziomie info jako „request rejected”. Recenzent potwierdził skryptem: ChatOpenAI + sygnał 300 ms → `AbortError`, ChatAnthropic → `TimeoutError`. Przy domyślnych wartościach (60 s × 3 próby wobec 120 s biegu) to zwykła ścieżka. Test HTTP sprawdza tylko `APIConnectionTimeoutError`.
- **Fix**: W rdzeniu (helper wokół wywołania albo w `replyOnce`) przy błędzie sprawdzić `signal.aborted && signal.reason?.name === "TimeoutError"` i rzucić `AppError("RUN_TIMEOUT", …, cause)`. Dodać test: model rzuca `AbortError` po upływie sygnału → 504.
  - Strength: Jeden kod 504 dla timeoutu u każdego dostawcy, zgodnie z Desired End State planu.
  - Tradeoff: Logika mapowania w dwóch miejscach (`toAppError` i helper). SSE w etapie 7 musi użyć tego samego helpera.
  - Confidence: HIGH — zachowanie potwierdzone w kodzie pakietu i skryptem.
  - Blind spot: Nie sprawdzono, czy `AbortSignal.any` z sygnałem klienta (SSE) zachowa `reason` timeoutu.
- **Decision**: FIXED — runTimeoutError w src/errors/app-error.ts, użyty w replyOnce; 2 testy w tests/unit/agents/chat-reply.test.ts

### F2 — `_streamChatModelEvents` w OpenRouterze omija timeout podklasy

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/models/timed-chat-openrouter.ts:32-45
- **Detail**: `ChatOpenRouter` 0.4.27 ma trzecią ścieżkę `_streamChatModelEvents` (`node_modules/@langchain/openrouter/dist/chat_models/index.js:297-307`) z własnym `fetch(..., { signal: options.signal })`. Rdzeń używa jej przy `streamEvents()` i gdy handler ustawia `lc_prefer_chat_model_stream_events` (`@langchain/core/dist/language_models/chat_models.js:235-238`, messages-v2 w LangGraph). W S-01 nieużywana (`invoke`), ale S-03 (strumień) poszedłby bez timeoutu.
- **Fix**: Nadpisać też `_streamChatModelEvents` przez `withTimeout` i dodać test `streamEvents()` na milczącym serwerze.
- **Decision**: FIXED — nadpisanie _streamChatModelEvents w TimedChatOpenRouter; test streamEvents() na milczącym serwerze

### F3 — Nieaktualne ustalenie 53 i komentarz w `model-check.ts`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:49, scripts/model-check.ts:40
- **Detail**: Ustalenie 53 nadal mówi, że `createChatModel` nie ustawia timeoutu OpenRoutera. `model-check.ts:40` mówi „ChatOpenRouter has no timeout of its own”. Oba przeczą ustaleniu 23 w `ustalenia.md`.
- **Fix**: Dopisać w ustaleniu 53 odnośnik „rozwiązane w first-model-reply, ustalenie 23” i poprawić komentarz w `model-check.ts`.
- **Decision**: FIXED — aktualizacja w ustaleniu 53 z odnośnikiem do ustalenia 23; poprawiony komentarz w scripts/model-check.ts

### F4 — Domyślny `RUN_TIMEOUT_MS` krótszy niż suma prób modelu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/config/env.ts:53,61-62, .env.example
- **Detail**: `MODEL_TIMEOUT_MS` 60 s × (`MODEL_MAX_RETRIES` 2 + 1) = 180 s, a `RUN_TIMEOUT_MS` = 120 s. Nie jest to błąd, ale przez to F1 jest typową ścieżką.
- **Fix**: Dopisać w `.env.example` komentarz o relacji obu limitów.
- **Decision**: FIXED — komentarz przy RUN_TIMEOUT_MS w .env.example

### F5 — Koszt nie uwzględnia zapisu do cache Anthropic i nie ma zabezpieczenia przed ujemnym wejściem

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/observability/model-prices.ts:57-62
- **Detail**: `@langchain/anthropic` wlicza `cache_creation_input_tokens` do `input_tokens`, a Anthropic bierze za nie 1,25× albo 2×. Po włączeniu prompt cachingu koszt będzie zaniżony. `uncachedInput` nie jest przycięte do 0 (dziś nie bywa ujemne u żadnego z 3 dostawców).
- **Fix**: Dodać `Math.max(0, …)` teraz. Cenę `cache_creation` dopisać razem z prompt cachingiem.
- **Decision**: FIXED — Math.max(0, …) w estimateCostUsd z testem; cena cache_creation odłożona do follow-ups/review-fixes.md

### F6 — Brak testu pól logu `chat reply` i składania ról w `createCore`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: src/api/chat/chat.service.ts:21, src/composition.ts
- **Detail**: Kontrakt testów planu tego nie wymagał. Pola `requestId`, `model`, `usage`, `costUsd`, `durationMs` sprawdzi dopiero ręczny krok 3.4. Mapowanie ról w `createModels` i `missingUsageTotal` w `core closed` też nie mają testu.
- **Fix**: Dodać test HTTP z loggerem pino w pamięci, który sprawdza wpis `chat reply`.
- **Decision**: FIXED — test wpisu `chat reply` w tests/unit/api/chat.test.ts (break-check: czerwony bez costUsd); mapowanie ról w createCore nadal bez testu

### F7 — Brak przerwania przy rozłączeniu klienta i brak limitu żądań

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/chat/chat.service.ts:17
- **Detail**: Sygnał to sam `AbortSignal.timeout`. Rozłączony klient nadal płaci za całe wywołanie (ustalenie 13 i zadanie 7.4 obejmują to dla SSE). Endpoint bez klucza (S-09) nie ma też limitu żądań.
- **Fix**: Odnotować w S-09 limit żądań obok klucza API, a w planie brak przerwania przy rozłączeniu dla `/v1/chat`.
- **Decision**: FIXED — dwa punkty w „What We're NOT Doing” planu; limit żądań już jest w S-10 roadmapy, więc S-09 bez zmian
