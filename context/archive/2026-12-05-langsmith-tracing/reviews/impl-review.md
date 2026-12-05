<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Śledzenie biegów agenta w LangSmith (S-08)

- **Plan**: context/changes/langsmith-tracing/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated: wszystkie polecenia z kryteriów faz 1–5 przechodzą (98 testów fazowych, `npm test` 312, typecheck, lint). Manual 5.2–5.5: oczekujące.

## Findings

### F1 — Anonymizer maskuje identyfikatory w metadanych biegu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/langsmith.ts:13, src/agents/support/run-config.ts:31
- **Detail**: `Client` stosuje anonymizer także do metadanych (`hideMetadata = config.hideMetadata ?? config.anonymizer`, `node_modules/langsmith/lib/client.js:956-957`). `redactText("1234567890123")` daje `[CARD]`, `redactText("123456789")` daje `[PHONE]`. Grupa cyfr w ok. 0,1% `randomUUID()` też się zmienia. Bieg nie da się wtedy znaleźć po `metadata.requestId`, a to główny cel wycinka.
- **Fix**: anonymizer pomija ścieżki `requestId`, `tenantId`, `userIdHash` w metadanych (argument `path` w `createAnonymizer` albo osobny `hideMetadata`, który zostawia te klucze i redaguje resztę) plus test z cyfrowym `x-request-id`.
  - Strength: przywraca wyszukiwanie po `requestId`; te pola to identyfikatory bez PII (`userIdHash` to HMAC).
  - Tradeoff: lista wyjątków w anonymizerze do utrzymania.
  - Confidence: HIGH — zachowanie potwierdzone na kodzie klienta i próbie `redactText`.
  - Blind spot: format `path` dla metadanych w `createAnonymizer` do sprawdzenia w `anonymizer/index.d.ts`.
- **Decision**: FIXED — hideMetadata z anonymizeTraceMetadata zostawia requestId, tenantId, userIdHash

### F2 — Kwadratowy regex e-mail blokuje pętlę zdarzeń

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/redact.ts:19
- **Detail**: `redactText("a".repeat(50000))` trwa ok. 2 s (zmierzone). Część `DEFAULT_SECRET_RULES` (reguły nazw i URL z poświadczeniami) też jest kwadratowa na tekście z kropkami. `redactText` działa synchronicznie w kliencie LangSmith dla każdego biegu i w `describeErrorForLog` na ścieżce narzędzia. Długi dokument albo blob base64 w wyniku narzędzia zatrzymuje serwer.
- **Fix A ⭐ Recommended**: limit długości w `redactText` (np. powyżej 20 000 znaków tekst ucięty z `[TRUNCATED]`) plus test czasu na 50k znaków.
  - Strength: chroni też przed kwadratowymi regułami z `langsmith`, których nie kontrolujemy.
  - Tradeoff: długie pola w trace'ach są ucięte.
  - Confidence: HIGH — jedna funkcja, jedno miejsce.
  - Blind spot: czy ktoś potrzebuje pełnych długich wyjść w LangSmith.
- **Fix B**: przepisz regex e-mail z ograniczeniami (`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@...{1,253}`).
  - Strength: nie ucina danych.
  - Tradeoff: reguły sekretów z `langsmith` dalej kwadratowe.
  - Confidence: MED — wymaga pomiaru dla każdej reguły.
  - Blind spot: reguły upstream.
- **Decision**: FIXED via Fix A — MAX_REDACT_CHARS 20 000 z [TRUNCATED]; dodatkowo lokalna część e-mail {1,64} (Fix B), bo sam limit dawał ~300 ms

### F3 — Domyślny tracer bez anonymizera przez aliasy zmiennych

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/config/env.ts (LANGSMITH_TRACING), vitest.config.ts
- **Detail**: `@langchain/core` dokłada domyślny `LangChainTracer` bez anonymizera, gdy `true` ma którakolwiek z: `LANGSMITH_TRACING_V2`, `LANGCHAIN_TRACING_V2`, `LANGSMITH_TRACING`, `LANGCHAIN_TRACING` (`@langchain/core/dist/utils/callbacks.js:6-7`). `Env` czyta tylko `LANGSMITH_TRACING`. Przy `LANGCHAIN_TRACING_V2=true` aplikacja ma `tracing.callbacks=[]`, a surowe dane idą do LangSmith. To samo w testach jednostkowych, gdy powłoka dewelopera albo CI eksportuje którąś z tych zmiennych: sieć i dane testowe w LangSmith.
- **Fix**: `vitest.config.ts` ustawia `test.env` z czterema zmiennymi na `"false"`; `loadEnv` odrzuca start, gdy alias jest `true`, a `LANGSMITH_TRACING` nie.
  - Strength: zamyka obie ścieżki obejścia anonymizera małą zmianą.
  - Tradeoff: twardszy start przy starych zmiennych.
  - Confidence: HIGH — lista aliasów w kodzie core.
  - Blind spot: skrypty bez callbacków (`scripts/model-check.ts`) zostają ograniczeniem z `zasady.md`.
- **Decision**: FIXED — test.env w vitest.config.ts; superRefine w env.ts odrzuca alias bez LANGSMITH_TRACING

### F4 — `close()` czeka na flush bez limitu czasu

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/composition.ts:130
- **Detail**: `awaitPendingTraceBatches()` nie ma limitu; przy niedostępnym LangSmith wysyłka ponawia się (timeout 90 s, do 4 prób). Zamknięcie może przekroczyć okno SIGTERM. Odrzucenie flush przerywa `close()` przed `core closed` i przed przyszłym zamykaniem puli z etapu 4.
- **Fix**: `Promise.race` z limitem (np. 5 s), błąd flush logowany na `warn`, reszta zamykania zawsze się wykonuje; test na odrzucony flush.
- **Decision**: FIXED — flush z limitem TRACING_FLUSH_TIMEOUT_MS 5 000, błąd na warn, core closed zawsze

### F5 — Koszt zagnieżdżonych wywołań liczony ceną modelu agenta

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/observability/run-usage.ts:48
- **Detail**: Callbacki są dziedziczone. Model wywołany wewnątrz narzędzia albo przez przyszłe middleware fallback dostanie cenę `deps.spec` i zwiększy `modelCalls`. Dziś takich wywołań nie ma.
- **Fix**: zapisać w docstringu „tylko model agenta”; prawdziwy model z `ls_model_name` w `handleChatModelStart`, gdy pojawi się drugi model w biegu.
- **Decision**: FIXED — docstring RunUsageCollector

### F6 — Spóźnione wywołanie przechodzi przez `usage.record`

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/observability/run-usage.ts:50-51
- **Detail**: Plan: po `close()` „zamiast” `record` log `late model usage`. Kod woła `record` (log `model usage` i liczniki) i dodatkowo loguje `late model usage`. Rozsądne, bo `record` liczy koszt do logu, ale odbiega od słów planu.
- **Fix**: dopisać zdanie w planie albo w docstringu `RunUsageCollector`.
- **Decision**: FIXED — docstring RunUsageCollector

### F7 — Wyjątek loggera w `catch` zastępuje błąd biegu

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/ask.ts:69-82
- **Detail**: Gdy `deps.logger.warn` rzuci, klient dostaje błąd loggera zamiast `RUN_TIMEOUT`/`RUN_LIMIT_EXCEEDED`. Hak w sanitizerze jest owinięty w `try`.
- **Fix**: owinąć log `chat run failed` w `try {} catch {}` jak w `tool-error-sanitizer.ts:43`.
- **Decision**: FIXED — try/catch wokół logu chat run failed, test z rzucającym loggerem

### F8 — Dwa testy w `ask.test.ts` są słabe po zmianie liczenia

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: tests/unit/agents/ask.test.ts:394-404, ~402 (RUN_TIMEOUT)
- **Detail**: „gives null usage and cost and zero model calls when no model reply is in the state” dalej używa agenta-atrapy bez callbacków, więc sprawdza tylko pusty kolektor; nazwa nie opisuje już testu. „logs cost of the calls made before RUN_TIMEOUT” oczekuje `modelCalls: 2` i `costUsd: null`, co zależy od kolejności `handleLLMError` względem odrzucenia `invoke` w LangGraph.
- **Fix**: zmienić nazwę pierwszego testu na „no model calls in the run”; w drugim sprawdzać tylko niezmienniki (użycie pierwszego wywołania, `code: RUN_TIMEOUT`).
- **Decision**: FIXED — nowa nazwa testu; test RUN_TIMEOUT sprawdza tylko niezmienniki

### F9 — Ograniczenia anonymizera niezapisane

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/run-config.ts:30, src/observability/langsmith.ts:13, src/composition.ts:107-113
- **Detail**: Tagi (`tenant:<id>`) nie przechodzą przez anonymizer. Za `maxDepth` stringi zostają niezamaskowane (fail-open); liczby nie są maskowane. `message` `ToolInvocationError` może nieść PII spoza wzorców (imiona, adresy z argumentów).
- **Fix**: zapisać te ograniczenia w `ustalenia.md`/docstringach; dla `invalidArguments: true` logować `name` i ścieżki błędów Zod zamiast `message`.
- **Decision**: FIXED — ustalenie 65, docstringi; describeInvalidArgumentsForLog bez message i bez stack dla błędnych argumentów

### F10 — Zmiana reguły globalnej etapu 11 i nieścisły komentarz

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:85, src/observability/langsmith.ts:3
- **Detail**: Faza 5 zmieniła globalną regułę etapu 11 („komunikaty błędów dostawcy nie trafiają do logu”) na „po `redactText`, do 500 znaków, stack na `debug`”. Plan tego nie wymieniał; to zmiana zasady. Komentarz w `langsmith.ts:3` twierdzi, że `langsmith/client` to klasa REST; tak jest tylko dla `langsmith/client.js` (ustalenie 63).
- **Fix**: potwierdzić nową regułę albo ją cofnąć; poprawić komentarz zgodnie z ustaleniem 63.
- **Decision**: FIXED — reguła etap-11 l.85 potwierdzona; komentarz langsmith.ts poprawiony wg ustalenia 63
