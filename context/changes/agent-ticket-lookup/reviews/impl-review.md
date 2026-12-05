<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Agent odpowiada z narzędzia (S-02)

- **Plan**: context/changes/agent-ticket-lookup/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION → po triage wszystkie ustalenia FIXED
- **Findings**: 1 critical, 3 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | FAIL → FIXED |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success Criteria: `npm run typecheck`, `npm run lint`, `npm test` (24 files, 250 tests) PASS. Manual 3.4 and 3.5 are pending (`- [ ]`).

## Findings

### F1 — Błędy narzędzia trafiają do modelu ze stack trace

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/tools/get-ticket.tool.ts:14
- **Detail**: Domyślne `handleToolErrors` w langchain (`node_modules/langchain/dist/agents/nodes/ToolNode.js:31-46`) zamienia każdy błąd narzędzia na `ToolMessage`. Dla złych argumentów `ToolInvocationError` wkleja argumenty i `error.stack` (`errors.js:46`), więc ścieżki plików serwera idą do dostawcy modelu i mogą trafić do `reply`. Inne błędy (np. `ZodError` ze złego `runtime.context`, w przyszłości błąd Postgresa) idą jako `${error}`. Błędna konfiguracja kontekstu daje 200 zamiast błędu serwera.
- **Fix A ⭐ Recommended**: Middleware `wrapToolCall` w stosie, które zamienia treść błędu narzędzia na stały kod (np. `TOOL_ERROR: invalid arguments`), loguje szczegóły z `requestId`, a błąd kontekstu przepuszcza jako wyjątek.
  - Strength: Obejmuje wszystkie narzędzia, także walidację argumentów, która dzieje się przed funkcją narzędzia.
  - Tradeoff: Nowe middleware w stosie i test kolejności; model dostaje mniej szczegółów do poprawy argumentów.
  - Confidence: MED — `wrapToolCall` jest w typach `createMiddleware`, ale kolejność z `toolCallLimitMiddleware` trzeba sprawdzić testem.
  - Blind spot: Nie sprawdzono, czy `createAgent` ma opcję `handleToolErrors` prościej rozwiązującą to samo.
- **Fix B**: `try/catch` w `get_ticket` wokół kontekstu i repozytorium, zwrot `TICKET_LOOKUP_FAILED`.
  - Strength: Mała zmiana w jednym pliku.
  - Tradeoff: Nie obejmuje błędu walidacji argumentów (`ToolInvocationError` ze stack trace zostaje).
  - Confidence: HIGH — prosty kod.
  - Blind spot: Każde nowe narzędzie musi powtarzać ten wzorzec.
- **Decision**: FIXED (Fix A) — middleware `ToolErrorSanitizer` (`src/middleware/tool-error-sanitizer.ts`), ostatni w stosie; zły kontekst → INTERNAL/500; logowanie pominięte (brak loggera w rdzeniu).

### F2 — Koszt nieudanych biegów nie jest liczony ani logowany

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/ask.ts:43-49, src/api/chat/chat.service.ts:16-37
- **Detail**: Użycie liczone jest tylko z `state.messages` po udanym `invoke`. Bieg zakończony `RUN_LIMIT_EXCEEDED` albo `RUN_TIMEOUT` (przy domyślnych limitach do 5 płatnych wywołań, `support-agent.test.ts:94-96`) nie zostawia śladu kosztu. Najdroższe biegi są niewidoczne.
- **Fix A**: Middleware `wrapModelCall`/`afterModel` rejestrujące użycie per wywołanie w `UsageRecorder` z `requestId`; log błędu dostaje `modelCalls` i częściowe użycie.
  - Strength: Pełna widoczność kosztu teraz.
  - Tradeoff: Przenosi liczenie z `ask.ts` do middleware, przepisuje testy sumy.
  - Confidence: MED — `requestId` musi trafić do kontekstu biegu.
  - Blind spot: Interakcja z callbackami LangSmith z S-08.
- **Fix B ⭐ Recommended**: Zostawić do S-08 i zapisać to jawnie w planie S-08 (koszt nieudanych biegów przez callbacki).
  - Strength: S-08 i tak dodaje callbacki biegu; brak podwójnej pracy.
  - Tradeoff: Do S-08 koszt nieudanych biegów jest nieznany.
  - Confidence: HIGH — plan już przenosi callbacki do S-08.
  - Blind spot: S-08 jest w roadmapie po S-02, ale bez daty.
- **Decision**: FIXED (Fix B) — dopisane do zakresu S-08 w `context/foundation/roadmap.md`.

### F3 — Nieaktualny komentarz i brak testu gałęzi `runTimeoutError`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/errors/app-error.ts:140-145, tests/unit/agents/ask.test.ts:200-258
- **Detail**: Komentarz mówi, że błąd dostawcy (np. 429) w chwili upływu limitu zachowuje znaczenie; przez LangGraph to już nie zachodzi (`ask.test.ts:244-258` przypina RUN_TIMEOUT). Gałąź „tylko `AbortError` jest zamieniany” nie ma testu. Test `:200-213` przeszedłby bez `runTimeoutError` (LangGraph rzuca `TimeoutError`, reguła 5). Brak też testów: `DEMO_TENANT_ID` (domyślne `t1`, odrzucenie złej wartości) i `costUsd: null` przy 0 odpowiedziach (`ask.ts:66`).
- **Fix**: Przepisać komentarz; dodać test stub-agenta (sygnał po czasie, agent odrzuca 429 → ten sam błąd), test env dla `DEMO_TENANT_ID` i test 0 odpowiedzi.
- **Decision**: FIXED — komentarz `runTimeoutError` poprawiony; testy: 429 po czasie (`toBe`), `DEMO_TENANT_ID`, 0 odpowiedzi.

### F4 — `modelReplies()` pomija złą wiadomość po zablokowanym `support_answer`

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/ask.ts:76-87
- **Detail**: `toolCallLimitMiddleware` liczy też `support_answer`; przy `"continue"` dodaje zablokowany `ToolMessage` z `name: "support_answer"`, więc następna prawdziwa odpowiedź modelu zostałaby pominięta w koszcie. Przy domyślnych limitach nieosiągalne. Brak testu ponowionego nieprawidłowego `support_answer`.
- **Fix**: Pomijać tylko ostatnią `AIMessage` i tylko gdy `state.structuredResponse !== undefined`; dodać test ponowienia (`modelCalls: 2`, suma użycia).
- **Decision**: FIXED — pomijana tylko ostatnia `AIMessage` przy `structuredResponse`. Uwaga: ścieżka z ustalenia nie zachodzi (`toolCallLimitMiddleware` nie liczy `support_answer`); testy na stanie zbudowanym ręcznie, bo prawdziwy agent wpada w F8.

### F5 — Limity modelu i narzędzi nieosiągalne przy domyślnym `RECURSION_LIMIT`

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/middleware/stack.ts:10-14
- **Detail**: Ustalenie 55: `recursionLimit: 25` kończy bieg po 5 wywołaniach modelu, więc `modelRunLimit: 8` i `toolRunLimit: 12` przy domyślnych wartościach nie działają; ścieżka `"continue"` limitu narzędzi nie ma testu. Zaczynają działać dopiero przy `RECURSION_LIMIT` podniesionym (max 100).
- **Fix**: Test z `recursionLimit: 100` i domyślnymi `SUPPORT_LIMITS`, który oczekuje `ModelCallLimitMiddlewareError` → 422.
- **Decision**: FIXED — test: `recursionLimit: 100` → `ModelCallLimitMiddlewareError` po 8 wywołaniach, 422.

### F6 — Tekst zapasowy bez limitu 4000 i `findLast` po całym wątku

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/finalize.ts:25-28
- **Detail**: Bez `support_answer` ostatni tekst modelu idzie do klienta bez limitu `max(4000)` schematu. Po dodaniu checkpointera (S-04) `findLast` po wszystkich wiadomościach może zwrócić odpowiedź z poprzedniej tury.
- **Fix**: Przyciąć do 4000 znaków i szukać tylko po ostatniej `HumanMessage`.
- **Decision**: FIXED — `SUPPORT_ANSWER_MAX_CHARS`, przycięcie i szukanie po ostatniej `HumanMessage`.

### F7 — Repozytorium w pamięci zwraca współdzielony obiekt

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/adapters/in-memory-ticket-repository.ts:11-13
- **Detail**: `findById` zwraca zapisany obiekt `Ticket`; wywołujący może zmienić dane seed dla kolejnych żądań i testów. Ważne od `recordRefund` (S-06).
- **Fix**: Zwracać `structuredClone(ticket)`.
- **Decision**: FIXED — `structuredClone` w `findById`.

### F8 — Nieprawidłowy `support_answer` kończy bieg błędem 500

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/support.agent.ts, src/middleware/stack.ts
- **Detail**: Znalezione podczas poprawek F4. Gdy model wywoła `support_answer` z argumentami niezgodnymi ze schematem (np. pusty `answer` albo > 4000 znaków), `toolStrategy` zwraca `Command(goto: model_request)`, a jednocześnie działa statyczna krawędź do `afterModel` limitów (`langchain/dist/agents/ReactAgent.js:219`). Dwie gałęzie w jednym kroku dają `InvalidUpdateError: Invalid update for channel "jumpTo" with values [null,null]` (`INVALID_CONCURRENT_GRAPH_UPDATE`), więc zamiast ponowienia klient dostaje 500 INTERNAL. Potwierdzone sondą na prawdziwym agencie (`fakeModel`: pusty `answer`, potem poprawny).
- **Fix**: Test na prawdziwym agencie (nieprawidłowy, potem poprawny `support_answer` → odpowiedź), potem obejście: `toolStrategy(SupportAnswerSchema, { handleError: ... })` albo inna konfiguracja stosu, sprawdzone w typach; ustalenie w `ustalenia.md`.
- **Decision**: FIXED — `toolStrategy(SupportAnswerSchema, { handleError: false })` i middleware `structuredAnswerRetry` (`src/middleware/structured-answer-retry.ts`): błąd parsowania odpowiedzi daje pusty `Command`, a wywołanie `support_answer` dostaje `ToolMessage` z `TOOL_ERROR`, więc model ponawia przez zwykłą pętlę z limitami. 4 testy w `tests/graph/support-agent.test.ts`, ustalenie 56. Obejście zależy od wnętrza langchain 1.6.10: po podbiciu wersji uruchomić te testy.

