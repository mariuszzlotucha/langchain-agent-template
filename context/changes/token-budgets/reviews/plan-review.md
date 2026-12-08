<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Budżety tokenów na bieg i na tenanta na dzień

- **Plan**: context/changes/token-budgets/plan.md
- **Mode**: Deep
- **Date**: 2026-12-08
- **Verdict**: REVISE → SOUND po poprawkach z triage (2026-12-08)
- **Findings**: 1 critical, 5 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | FAIL |
| Plan Completeness | WARNING |

## Grounding

Grounding: 11/11 paths ✓, 5/5 symbols ✓, brief↔plan ✓, Progress↔Phase ✓ (17/17 wierszy)

Potwierdzone w kodzie i próbą (`fakeModel`, `createAgent`): asynchroniczny `handleLLMEnd` z `_awaitHandler: true` jest awaitowany na `invoke` i `stream`, także dla modelu w narzędziu; `usage_metadata` zostaje w stanie po HITL `edit` i `reject` oraz po nieudanej odpowiedzi strukturalnej; `TenantBudgetGuard` nie wymaga rejestracji w `providers`; 429 z guarda nie trafi do idempotencji; importy z planu nie łamią testu architektury i nie tworzą cyklu.

## Findings

### F1 — Długa rozmowa staje się trwale martwa

- **Severity**: ❌ CRITICAL
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Blind Spots
- **Location**: Desired End State; Faza 1, zmiana 1; Open Risks
- **Detail**: Budżet sumuje `total_tokens` każdego wywołania modelu w turze, a każde wywołanie wysyła całą historię wątku. Stos nie przycina historii (`src/middleware/stack.ts:273-297`, ustalenie 100). Gdy historia dojdzie do ok. 59 tys. tokenów, każda tura z narzędziem kończy się tak samo: pierwsze wywołanie przechodzi i kosztuje co najmniej 60 tys., drugie blokuje budżet. Historia nie maleje, więc rozmowa nie wraca, a każda próba kosztuje pełne wywołanie. To przeczy zdaniu planu „kolejny bieg w tym samym wątku działa normalnie”. Zmierzony przyrost bez bazy wiedzy to 253 tokeny na turę (ok. 110 tur; `context/archive/2026-12-07-metrics-and-usage/reviews/manual-checks.md:32-38, 86-93`). Z kontekstem bazy wiedzy szacunek (nie pomiar) to ok. 10. tura przy 4 wywołaniach na turę i ok. 30. przy 2. W nowym wątku budżet nie zadziała przed `modelRunLimit`: 8 wywołań to ok. 50 tys. Przy wartościach domyślnych realny skutek budżetu to ta ściana, nie zatrzymanie pętli. Tekst „limit jednej odpowiedzi” jest wtedy mylący.
- **Fix A ⭐ Recommended**: Zostaw sumę, nazwij ścianę i obsłuż ją osobno: gdy już pierwsze wywołanie tury samo przekracza budżet, drugi tekst („rozmowa jest za długa, zacznij nową”), `modelCalls` w `onExceeded` i w logu, test ściany, poprawione zdanie w Desired End State, ryzyko w README i Open Risks.
  - Strength: Długa historia to prawdziwy koszt (60 tys. na wywołanie), więc budżet słusznie ją zatrzymuje; pracownik i log dostają prawdziwą przyczynę.
  - Tradeoff: Rozmowa nadal jest martwa, a każda próba kosztuje jedno wywołanie. Naprawa (podsumowywanie historii) to osobny wycinek.
  - Confidence: HIGH — nie zmienia znaczenia 60 000 z T16.
  - Blind spot: Tempo wzrostu historii z bazą wiedzy jest szacunkiem.
- **Fix B**: Licz tylko przyrost ponad wejście pierwszego wywołania tury (historia poza budżetem).
  - Strength: Długi wątek nigdy nie umiera przez budżet; budżet mierzy pracę pętli.
  - Tradeoff: Koszt historii ogranicza wtedy tylko budżet dzienny (domyślnie wyłączony); próg 60 000 z T16 zmienia znaczenie.
  - Confidence: MEDIUM — wymaga nowej próby na `fakeModel`.
  - Blind spot: Zachowanie przy modelu zapasowym o innym liczeniu tokenów.
- **Decision**: FIXED (Fix A)

### F2 — Po zatwierdzonym zwrocie pracownik nie dowie się, że zwrot wykonano

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details; Faza 1, zmiana 3
- **Detail**: Plan uznaje za oczekiwane: budżet wyczerpany przed decyzją, po zatwierdzeniu zwrot się wykonuje, odpowiedź to „Przekażę ją konsultantowi”. Tekst nie mówi o wykonanym zwrocie. Pracownik może zlecić go drugi raz albo konsultant powtórzy pracę.
- **Fix**: W finalizacji, gdy tura kończy się wiadomością budżetu i ma wynik `REFUND_EXECUTED`, użyj wariantu tekstu z informacją o wykonanym zwrocie. Dodaj test.
  - Strength: Deterministyczny kod, ten sam wzorzec co `REFUND_EXECUTED_LINE` w `src/agents/support/finalize.ts`.
  - Tradeoff: Trzeci stały tekst i jedna gałąź więcej.
  - Confidence: HIGH — finalizacja ma już wiadomości tury.
  - Blind spot: None significant.
- **Decision**: FIXED

### F3 — Plan zapowiada zdarzenie SSE `token`, którego nie będzie

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Critical Implementation Details, „Zachowanie widoczne dla klienta”
- **Detail**: `mapMessage` przepuszcza tylko `AIMessageChunk` (`src/api/conversations/stream-events.ts:40`), a wiadomość budżetu przychodzi jako `AIMessage`. Próba: `mapStreamChunk` zwraca `[]`. Tekst budżetu jest tylko w `final`.
- **Fix**: Popraw zdanie i dodaj test w `tests/unit/api/stream-events.test.ts`, że wiadomość budżetu nie daje `token`.
- **Decision**: FIXED

### F4 — Kolejność w handleLLMEnd i koszt zapisu przy chorej bazie

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2, zmiana 5; Performance Considerations
- **Detail**: Plan pisze „po `usage.record` … czeka na wynik”. Jeśli `await` stanie przed synchroniczną aktualizacją sum (`src/observability/run-usage.ts:155-162`), `close()` w trakcie zapisu oznaczy wywołanie jako late, a ok. 35 synchronicznych asercji w testach przestanie widzieć sumy. „Milisekundy” dotyczą zdrowej bazy: przy zawieszonej to do 5 s (`connectionTimeoutMillis`) albo 15 s (`DB_STATEMENT_TIMEOUT_MS`) na każde wywołanie modelu, czego `worstCaseModelCallMs` nie liczy.
- **Fix**: Zapisz w kontrakcie: najpierw sumy i metryka, `await` na końcu. W Performance podaj prawdziwą górną granicę.
- **Decision**: FIXED

### F5 — Zaniżone sumy i dwie definicje tokenów

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 1, zmiana 1; Faza 2, zmiana 5; What We're NOT Doing
- **Detail**: Budżet biegu liczy `total_tokens`, ledger `inputTokens + outputTokens`. Nieudane próby (ponowienia, model główny przed zapasowym) nie zostawiają wiadomości AI i nie trafiają do ledgera, choć dostawca może je naliczyć (`carriesUsage`, `src/observability/run-usage.ts:292-299`). Odpowiedź bez `usage_metadata` liczy się jako 0, więc budżet po cichu nie działa; jedyny sygnał to `llm_usage_missing_total`.
- **Fix**: Jedna definicja (`input_tokens + output_tokens`) w obu miejscach. Trzy ograniczenia dopisz do „What We're NOT Doing” i README.
- **Decision**: FIXED

### F6 — Brakujące pliki i asercje na pełnych listach

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Fazy 1–4, listy plików
- **Detail**: Ta sama klasa błędu co F2 i F3 w przeglądzie planu `metrics-and-usage`. Brakuje: `METRIC_NAMES` (`src/adapters/prometheus-metrics.ts:10-24`) i asercji pełnej listy nazw (`tests/unit/adapters/prometheus-metrics.test.ts:27-45`); `toHaveLength(19)` w `tests/unit/errors/app-error.test.ts:72`; `tests/unit/agents/support-agent.test.ts:16-27` (pełna lista nazw stosu, brak testu przekazania `runTokenBudget`); `switch` w adapterze Prometheus nie ma `default`, więc brak `case` to ciche pominięcie zdarzenia; kolejność stosu w README jest w zasadzie 5 (linie 379-395), nie 4; `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:1617` ma wyrażenie testu nazw metryk bez prefiksu `budget_`; krok ręczny 3 używa `current_date` (strefa sesji bazy), nie UTC; brak testu `src/agents/support/transcript.ts` (tekst budżetu w `GET` rozmowy).
- **Fix**: Dopisz te pozycje do list plików i kontraktów testów.
- **Decision**: FIXED

### F7 — Guard budżetu odpowiada przed sprawdzeniem roli i body

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Faza 3, zmiany 3–4
- **Detail**: Użytkownik bez roli albo ze złym body dostaje 429 `BUDGET_EXCEEDED` zamiast 403/400, a `RateLimitGuard` zalicza żądanie przed odmową. Tak samo działa dziś `RATE_LIMITED`.
- **Fix**: Dopisz jedno zdanie do README i do opisu guarda.
- **Decision**: FIXED

### F8 — Zatrzymanie budżetem zwiększa licznik wywołań modelu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Faza 1, zmiana 2
- **Detail**: Zwrócona wiadomość przechodzi przez `afterModel` limitu (`node_modules/langchain/dist/agents/middleware/modelCallLimit.js:149-152`) i liczy się jako wywołanie w biegu i w wątku (`modelThreadLimit: 200`). Po 8 prawdziwych wywołaniach dziewiąte kończy `RUN_LIMIT_EXCEEDED`, zanim budżet zostanie zapytany.
- **Fix**: Dopisz to do komentarza stosu i do ustaleń.
- **Decision**: FIXED
