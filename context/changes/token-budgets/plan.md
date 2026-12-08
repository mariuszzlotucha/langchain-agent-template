# Budżety tokenów na bieg i na tenanta na dzień — plan implementacji

## Overview

Agent obsługi dostaje dwa ograniczenia kosztu (S-12, zadanie 11.11):

- **Budżet biegu.** Gdy odpowiedzi modelu w jednej turze zużyją `RUN_TOKEN_BUDGET` tokenów (domyślnie 60 000), agent nie woła już modelu. Pracownik dostaje stały tekst o przekazaniu sprawy konsultantowi z `needsHuman: true`.
- **Dzienny budżet tenanta.** Każde wywołanie modelu w biegach uruchamianych przez API dopisuje tokeny do tabeli `usage_daily`. Gdy tenant osiągnie `TENANT_DAILY_TOKEN_BUDGET` w danym dniu UTC, żądania zaczynające nową pracę dostają 429 `BUDGET_EXCEEDED` z nagłówkiem `Retry-After`.

Specyfikacja 11.11 powstała przed implementacją etapów 5–11 i w kilku miejscach opisuje kod, którego nie ma. Ten plan idzie za kodem i wymienia każde odstępstwo.

## Current State Analysis

- Stos agenta (`src/middleware/stack.ts:274-296`) ma limit wywołań modelu z `exitBehavior: "error"` (`RUN_LIMIT_EXCEEDED`, 422) i limity narzędzi. Nie ma ograniczenia tokenów.
- Zużycie każdego wywołania modelu liczy `RunUsageCollector` (`src/observability/run-usage.ts:95`), tworzony raz na turę w 4 miejscach: `src/agents/support/ask.ts:69`, `src/agents/support/stream.ts:56`, `src/api/conversations/approvals.service.ts:197`, `src/api/tickets/triage.service.ts:160`. Kolektor nie zna tenanta i nie zapisuje nic do bazy.
- Evale (`evals/target.ts:65`) i Studio nie używają kolektora.
- `RateLimitGuard` (`src/api/common/rate-limit/rate-limit.guard.ts`) stoi na 5 trasach: `POST /v1/chat`, `POST /v1/conversations/:id/messages`, `POST /v1/conversations/:id/approvals/:interruptId`, `POST /v1/tickets/:id/triage`, `POST /v1/tickets/:id/triage/resume`. Działa przed otwarciem strumienia SSE, więc odmowa jest odpowiedzią JSON.
- `AppExceptionFilter` ustawia `Retry-After` tylko dla `RATE_LIMITED` (`src/api/common/filters/app-exception.filter.ts:40-45`).
- Ostatnia migracja to `006_rate_limits` (`src/memory/migrations.ts:119`). Migracje stosuje `npm run db:setup`, nie start aplikacji.
- Port metryk (`src/ports/metrics.ts:18-50`) nie ma zdarzenia budżetu. Zmiana `metrics-and-usage` odłożyła je do tej zmiany.
- Rzeczy ze specyfikacji 11.11, których w kodzie nie ma: `GUARDRAIL_TEXTS`, `GUARD_MESSAGE_NAMES`, `createTracing(env, extraHandlers)`, `createTestCore`, fałszywki portów w `tests/fakes/` (są w `src/adapters/`).

## Desired End State

- Bieg agenta obsługi, w którym odpowiedzi modelu zużyły co najmniej `RUN_TOKEN_BUDGET` tokenów, kończy się bez kolejnego wywołania modelu. Odpowiedź (`POST /v1/chat`, SSE `final`, odpowiedź decyzji) ma stały tekst budżetu, `needsHuman: true` i ostrzeżenia `NO_STRUCTURED_RESPONSE` oraz `RUN_TOKEN_BUDGET`. Kolejny bieg w tym samym wątku działa normalnie, dopóki sama historia wątku mieści się w budżecie. Gdy już pierwsze wywołanie tury przekracza budżet (historia jest za długa), tura kończy się osobnym tekstem o zbyt długiej rozmowie; tura, której wystarcza jedno wywołanie modelu, nadal dostaje odpowiedź.
- Każde wywołanie modelu w 4 ścieżkach API (także model zapasowy i multi-query w narzędziu) dopisuje `inputTokens + outputTokens` do `usage_daily` dla tenanta i dnia UTC.
- Przy `TENANT_DAILY_TOKEN_BUDGET > 0` tenant, który ma w `usage_daily` co najmniej tyle tokenów w bieżącym dniu UTC, dostaje 429 `BUDGET_EXCEEDED` z `Retry-After` (sekundy do północy UTC) na `POST /v1/chat`, `POST …/messages` i `POST …/triage`. Decyzje (`…/approvals/:interruptId`, `…/triage/resume`) przechodzą.
- `/metrics` ma licznik `budget_exceeded_total{scope="run"|"tenant_day"}`. Log `warn` podaje `tenantId` przy każdym zadziałaniu budżetu.

Weryfikacja: testy jednostkowe middleware, finalizacji, kolektora, guarda i filtra; testy kontraktowe `UsageLedger` na obu adapterach; testy API przez `startTestApp`; test integracyjny na Postgresie; sprawdzenie ręczne z prawdziwym modelem i bazą.

### Key Discoveries:

- `wrapModelCall`, które zwraca `AIMessage` bez wywołań narzędzi i nie woła `handler`, kończy bieg zwykłą drogą także przy `toolStrategy(schema, { handleError: false })`: `structuredResponse` zostaje puste, `afterAgent` limitów się wykonuje, a wiadomość przychodzi w aktualizacji `model_request`. Próba z `fakeModel` i `MemorySaver`: bieg zatrzymany po 2 wywołaniach modelu, drugi bieg w tym samym wątku odpowiada normalnie.
- `wrapModelCall` nie dodaje węzła grafu (ustalenie 87). Wariant `beforeModel` + `jumpTo: "end"` z ustalenia 42 kosztuje +1 krok `recursionLimit` na wywołanie modelu (pomiar: 9 zamiast 6 kroków dla trzech wywołań), a przy `RECURSION_LIMIT=80` pełny stos mieści 4 pętle narzędzi na styk.
- Agent nadpisuje `name` zwróconej wiadomości nazwą agenta (`support`), więc znacznik `name: "run_token_budget"` z 11.11 nie przetrwa. `additional_kwargs.lc_source` przetrwa (próba). Tę samą konwencję ma `isEmployeeMessage` dla `summarization` (`src/agents/support/refund-approval.ts:8-12`).
- Suma tokenów tury da się policzyć z samych wiadomości: `usage_metadata.input_tokens + output_tokens` wiadomości AI po ostatniej wiadomości pracownika (ta sama definicja co w `createUsageRecorder`, `src/observability/model-usage.ts:44-46`). Wiadomość AI z `usage_metadata` zostaje w stanie po decyzji HITL `edit` i `reject` oraz po nieudanej odpowiedzi strukturalnej (próba z przeglądu planu). `PiiRedaction` nie przepisuje odpowiedzi modelu, więc `usage_metadata` zostaje (`src/middleware/pii-redaction.ts:82`). Nie trzeba licznika w stanie ani zerowania w `beforeAgent`.
- Każde wywołanie modelu wysyła całą historię wątku, a stos jej nie przycina ani nie podsumowuje (`src/middleware/stack.ts:273-297`, ustalenie 100). Suma tury rośnie więc z długością rozmowy: gdy historia dojdzie do budżetu, pierwsze wywołanie tury samo go przekracza. Pomiar bez bazy wiedzy: 253 tokeny przyrostu na turę (`context/archive/2026-12-07-metrics-and-usage/reviews/manual-checks.md:32-38, 86-93`), czyli ok. 110 tur; z kontekstem bazy wiedzy szacunek to 10–30 tur. W nowym wątku 8 wywołań z `modelRunLimit` to ok. 50 tys. tokenów, więc budżet nie zadziała tam przed limitem wywołań.
- Wiadomość zwrócona przez budżet przechodzi przez `afterModel` limitu wywołań modelu i liczy się jako wywołanie w biegu i w wątku (`node_modules/langchain/dist/agents/middleware/modelCallLimit.js:149-152`). Gdy bieg ma już 8 wywołań, dziewiąte kończy `RUN_LIMIT_EXCEEDED` w `beforeModel`, zanim budżet zostanie zapytany.
- `mapMessage` przepuszcza do SSE tylko `AIMessageChunk` (`src/api/conversations/stream-events.ts:40`). Wiadomość budżetu jest `AIMessage`, więc nie daje zdarzenia `token`.
- W `wrapModelCall` pierwsze middleware na liście jest najbardziej zewnętrzne (ustalenie 1). Budżet musi stać przed `modelFallbackMiddleware`, inaczej zatrzymanie byłoby ponawiane albo liczone przez obwód.
- `handleLLMEnd` dostaje tylko `runId`, bez metadanych biegu (ustalenie 60), więc tenant musi trafić do kolektora przez konstruktor.
- Drugi handler czytający `usage_metadata` liczyłby to samo drugi raz (ustalenie 98). Zapis do `usage_daily` idzie przez `RunUsageCollector`, nie przez osobny `UsageRecorderCallbackHandler` z 11.11.
- `pg` zwraca kolumnę `bigint` jako tekst. `PgUsageLedger.get` musi oddać liczbę.
- Testy API ze wspólnym `startTestApp` na cały `describe` przenoszą stan rdzenia między testami (przegląd planu `model-circuit-breaker`, F2). Licznik tenanta ma ten sam problem: testy budżetu dostają własną aplikację albo własnego tenanta.
- `buildStartupSummary` iteruje po kluczach schematu env, więc nowe zmienne trafiają do logu startu bez zmian w tym pliku.

## What We're NOT Doing

- Błąd zamiast odpowiedzi po budżecie biegu. Bieg kończy się tekstem i `needsHuman: true`, bez nowego kodu błędu (decyzja z planowania; roadmapa pisała „czytelnym błędem”).
- Tokeny multi-query i innych modeli wołanych w narzędziach w budżecie biegu. Budżet biegu liczy tylko odpowiedzi modelu agenta (głównego i zapasowego). Do `usage_daily` te tokeny wchodzą.
- Budżet biegu dla grafu triage. Graf ma stałą liczbę wywołań modelu.
- Przycinanie albo podsumowywanie historii rozmowy. Rozmowa, której historia przekroczyła budżet biegu, nie wraca do działania dla tur z narzędziami; pracownik dostaje tekst o zbyt długiej rozmowie i zaczyna nową. Naprawa to osobny wycinek (`SummarizationMiddleware`, pozycja 4 listy stosu w etapie 11).
- Tokeny nieudanych prób modelu (ponowienia, model główny przed zapasowym, przerwany strumień). Nie zostawiają wiadomości AI i nie trafiają ani do budżetu biegu, ani do `usage_daily`, choć dostawca może je naliczyć.
- Odpowiedzi bez `usage_metadata`. Liczą się jako 0 w obu sumach; sygnałem jest istniejący licznik `llm_usage_missing_total`.
- Blokada decyzji. `…/approvals/:interruptId` i `…/triage/resume` nie mają `TenantBudgetGuard`, żeby zwrot zaczęty przed limitem dało się dokończyć przed upływem TTL.
- Zapis zużycia evali i Studio do `usage_daily`. Odstępstwo od 11.11: koszt evali zostaje w LangSmith.
- Twardy limit dzienny. Budżet jest sprawdzany na wejściu żądania; bieg w toku i żądania równoległe mogą go przekroczyć.
- Osobne budżety na tenanta, użytkownika albo plan. Jest jedna wartość z env dla wszystkich tenantów.
- Budżet w dolarach, dzień w strefie tenanta, okno kroczące 24 h. Dzień to data UTC.
- Endpoint z bieżącym zużyciem tenanta. Zużycie czyta się zapytaniem SQL do `usage_daily`.
- Czyszczenie starych wierszy `usage_daily` (jeden wiersz na tenanta i dzień; retencja to zadanie 11.17).
- `docs/RUNBOOK.md`, dashboard i alerty na nowym liczniku: zadanie 11.20 (S-24).
- Nowa wartość `StructuredOutputOutcome`. Tura zatrzymana budżetem liczy się jako `missing`, tak jak tura zakończona limitem narzędzia.
- Zmiana `RECURSION_LIMIT`.

## Implementation Approach

Cztery fazy, każda z własnym commitem i zieloną bramką:

1. Budżet biegu: middleware `wrapModelCall`, które liczy tokeny tury z wiadomości i zwraca oznaczoną wiadomość AI; finalizacja rozpoznaje znacznik; metryka i log przez wywołanie zwrotne z rdzenia (wzorzec `onToolError`).
2. Licznik dzienny: port `UsageLedger` z adapterem Postgres i adapterem w pamięci, migracja, zapis z `RunUsageCollector` po każdym wywołaniu modelu.
3. Odmowa: nowy kod błędu, `Retry-After` w filtrze, `TenantBudgetGuard` na trzech trasach.
4. Dokumenty i sprawdzenia ręczne.

Fazy 1 i 2 są od siebie niezależne. Faza 3 potrzebuje portu z fazy 2 i zdarzenia metryki z fazy 1.

## Critical Implementation Details

### Kolejność i cykl życia

- `RunTokenBudget` jest pierwszym middleware z `wrapModelCall` na liście: po HITL, przed `modelFallbackMiddleware`. Zatrzymanie nie może przejść przez ponawianie, model zapasowy ani obwód.
- Tura obejmuje część po decyzji o zatwierdzeniu: wiadomości sprzed przerwania są w wątku, więc suma je widzi. Skutek: gdy budżet jest wyczerpany przed decyzją, po zatwierdzeniu zwrot się wykona, a model nie zostanie już zawołany. Odpowiedzią jest wtedy wariant tekstu budżetu z informacją o wykonanym zwrocie i `needsHuman: true`. Ma to własny test.
- `agentDeps` w `createCore` powstaje przed `createPersistence` (`src/composition.ts:379-401`), a metryki są w `ports`. Wywołanie zwrotne budżetu musi czytać metryki dopiero w chwili wywołania.
- `handleLLMEnd` kolektora czeka na zapis do ledgera (kolektor ma `_awaitHandler: true`). Dzięki temu suma w ledgerze jest kompletna, gdy `invoke` wraca, a testy nie mają wyścigu. Zapis idzie także dla wywołania zakończonego po `close()`: to prawdziwy koszt.

### Zachowanie widoczne dla klienta

- Tekst budżetu nie przychodzi jako zdarzenie `token`: `mapMessage` przepuszcza tylko `AIMessageChunk`, a wiadomość budżetu jest `AIMessage`. Klient dostaje go wyłącznie w `final` (i w `GET` rozmowy jako wiadomość asystenta).
- Długa rozmowa: gdy historia wątku przekroczy budżet, każda tura wymagająca drugiego wywołania modelu kończy się tekstem o zbyt długiej rozmowie, a każda taka próba kosztuje jedno pełne wywołanie modelu.
- Tekst zostaje w historii rozmowy jako wiadomość AI. Znacznik `lc_source` jest sprawdzany tylko w wiadomościach bieżącej tury, więc nie wpływa na kolejne tury.

## Phase 1: Budżet biegu

### Overview

Agent obsługi przestaje wołać model po zużyciu `RUN_TOKEN_BUDGET` tokenów w turze i kończy ją stałym tekstem z `needsHuman: true`. Zadziałanie budżetu widać w metryce i w logu.

### Changes Required:

#### 1. Middleware budżetu biegu

**File**: `src/middleware/run-token-budget.ts` (nowy)

**Intent**: Zatrzymać turę przed kolejnym wywołaniem modelu, gdy odpowiedzi modelu w tej turze zużyły budżet. Bez węzła grafu i bez licznika w stanie.

**Contract**: `runTokenBudgetMiddleware(options: { maxTokens: number; onExceeded?: OnRunBudgetExceeded })`, nazwa `"RunTokenBudget"`, tylko `wrapModelCall`.

- Zużycie tury: suma `usage_metadata.input_tokens + output_tokens` wiadomości AI po ostatniej wiadomości pracownika (`isEmployeeMessage`); wiadomość bez `usage_metadata` liczy się jako 0.
- Zużycie `< maxTokens`: wywołuje `handler(request)` bez zmian.
- Zużycie `>= maxTokens`: nie woła `handler`. Ustala powód: `"thread"`, gdy tura ma dokładnie jedną wiadomość AI (już pierwsze wywołanie przekroczyło budżet, czyli historia jest za długa), w przeciwnym razie `"turn"`. Wywołuje `onExceeded({ requestId, tenantId, usedTokens, maxTokens, modelCalls, reason })` z kontekstu biegu (`request.runtime.context`); `modelCalls` to liczba wiadomości AI tury. Zwraca `AIMessage` z `additional_kwargs: { lc_source: RUN_TOKEN_BUDGET_SOURCE, budget_reason: reason }` i treścią `RUN_BUDGET_ANSWER_TEXT` dla `"turn"` albo `THREAD_TOO_LONG_ANSWER_TEXT` dla `"thread"`. Wyjątek z `onExceeded` nie przerywa biegu.
- Eksporty: `RUN_BUDGET_ANSWER_TEXT` („Ta sprawa wymaga więcej pracy, niż pozwala limit jednej odpowiedzi. Przekażę ją konsultantowi.”), `THREAD_TOO_LONG_ANSWER_TEXT` („Ta rozmowa jest za długa, żeby ją kontynuować. Zacznij nową rozmowę albo przekaż sprawę konsultantowi.”), `RUN_TOKEN_BUDGET_SOURCE = "run_token_budget"`, `runBudgetReason(message): "turn" | "thread" | undefined`, typ `OnRunBudgetExceeded`.

#### 2. Stos i agent

**File**: `src/middleware/stack.ts`, `src/agents/support/support.agent.ts`

**Intent**: Wstawić budżet do stosu jako najbardziej zewnętrzne opakowanie wywołania modelu i przekazać go z zależności agenta.

**Contract**: `createSupportMiddlewareStack` dostaje opcjonalne `runTokenBudget?: { maxTokens: number; onExceeded?: OnRunBudgetExceeded }`; bez niego stos się nie zmienia. `"RunTokenBudget"` stoi po `HumanInTheLoopMiddleware` (albo po `ToolCallLimitMiddleware`, gdy nie ma `refund`) i bezpośrednio przed `modelFallbackMiddleware` (albo przed `CircuitBreaker` / `modelRetryMiddleware`, gdy ich nie ma). `SupportAgentDeps` dostaje to samo pole. Komentarz z kolejnością stosu opisuje nowe miejsce i powód oraz to, że wiadomość budżetu liczy się w `afterModel` limitu jako wywołanie modelu biegu i wątku.

#### 3. Finalizacja odpowiedzi

**File**: `src/agents/support/finalize.ts`

**Intent**: Tura zakończona wiadomością budżetu ma dawać stały tekst, `needsHuman: true` i własne ostrzeżenie. Bez tej zmiany ścieżka bez `support_answer` oddałaby tekst z `needsHuman: false`.

**Contract**: `AnswerWarning` dostaje `"RUN_TOKEN_BUDGET"`. Gdy nie ma `structuredResponse`, a ostatnia wiadomość AI bieżącej tury ma `runBudgetReason`, wynik to `{ answer, citations: [], needsHuman: true, warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"] }`. Tekst `answer`, w tej kolejności: `RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT` („Zwrot został wykonany. Dalszą część sprawy przekażę konsultantowi.”), gdy tura ma wynik `request_refund` z linią `REFUND_EXECUTED` (`REFUND_EXECUTED_LINE`); `THREAD_TOO_LONG_ANSWER_TEXT` dla powodu `"thread"`; `RUN_BUDGET_ANSWER_TEXT` dla `"turn"`. Sprawdzenie stoi przed regułą błędu narzędzia. Sprawdzenia tury (`withTurnChecks`) działają dalej; wariant po zwrocie nie może dostać `UNBACKED_REFUND_CLAIM`.

#### 4. Zdarzenie metryki

**File**: `src/ports/metrics.ts`, `src/adapters/prometheus-metrics.ts`

**Intent**: Dać zespołowi licznik zadziałań obu budżetów. Faza 3 używa drugiej wartości `scope`.

**Contract**: `MetricEvent` dostaje `{ type: "budget_exceeded"; scope: "run" | "tenant_day" }`. Adapter Prometheus dostaje licznik `budget_exceeded_total` z etykietą `scope`, bez etykiety tenanta: nazwa trafia do `METRIC_NAMES` (`src/adapters/prometheus-metrics.ts:10-24`), a `switch` w `record` dostaje nowy `case` (nie ma `default`, więc bez niego zdarzenie zniknęłoby bez błędu kompilacji).

#### 5. Env i rdzeń

**File**: `src/config/env.ts`, `.env.example`, `src/composition.ts`

**Intent**: Włączyć budżet w obu agentach rdzenia z wartością z env i podłączyć metrykę oraz log.

**Contract**: `RUN_TOKEN_BUDGET`: liczba całkowita 1000–1 000 000, domyślnie 60 000, z opisem w `.env.example` (co liczy, co dostaje pracownik, że multi-query nie wchodzi). `createCore` przekazuje obu agentom `runTokenBudget` z `onExceeded`, które zapisuje `budget_exceeded` ze `scope: "run"` i loguje `warn` „run token budget exceeded” z `requestId`, `tenantId`, `usedTokens`, `maxTokens`, `modelCalls` i `reason`. Błąd zapisu metryki nie przerywa biegu.

#### 6. Testy

**File**: `tests/unit/middleware/run-token-budget.test.ts` (nowy), `tests/unit/middleware/stack.test.ts`, `tests/unit/agents/finalize.test.ts`, `tests/graph/support-agent.test.ts`, `tests/unit/api/run-budget.test.ts` (nowy), `tests/unit/api/approvals.test.ts`, `tests/unit/api/stream-events.test.ts`, `tests/unit/agents/support-agent.test.ts`, `tests/unit/agents/transcript.test.ts`, `tests/unit/adapters/prometheus-metrics.test.ts`, `tests/unit/config/env.test.ts`, `tests/unit/composition.test.ts`

**Intent**: Najpierw testy, które nie przechodzą, potem kod.

**Contract**:

- Middleware (`fakeModel`, narzędzie `ping`, `maxTokens: 1000`, odpowiedzi po 600 tokenów):
  - bieg kończy się tekstem budżetu po 2 wywołaniach modelu, a ostatnia wiadomość ma znacznik `lc_source`;
  - drugi bieg w tym samym wątku (`MemorySaver`) dostaje zwykłą odpowiedź: tokeny wcześniejszej tury się nie liczą;
  - granica: 999 zużytych tokenów przepuszcza wywołanie, 1000 zatrzymuje;
  - odpowiedź bez `usage_metadata` liczy się jako 0;
  - `onExceeded` wywołane raz z `requestId`, `tenantId`, `usedTokens`, `modelCalls: 2` i `reason: "turn"`; rzucające `onExceeded` nie przerywa biegu;
  - ściana długiej rozmowy: gdy pierwsze wywołanie tury zgłasza co najmniej `maxTokens`, tura kończy się po jednym wywołaniu tekstem `THREAD_TOO_LONG_ANSWER_TEXT`, z `reason: "thread"` i `modelCalls: 1`, a kolejna tura w tym wątku kończy się tak samo;
  - w tym samym wątku tura, w której model odpowiada od razu (jedno wywołanie), dostaje zwykłą odpowiedź.
- Stos: `"RunTokenBudget"` bezpośrednio przed `"modelFallbackMiddleware"` w pełnym stosie i bezpośrednio przed `"modelRetryMiddleware"` bez modelu zapasowego i obwodu; brak pola → brak middleware. `createSupportAgent` z `runTokenBudget` ma `"RunTokenBudget"` na liście nazw (`tests/unit/agents/support-agent.test.ts:16-27` porównuje pełną listę).
- Finalizacja: wiadomość budżetu → tekst, `needsHuman: true`, oba ostrzeżenia; powód `"thread"` → tekst o zbyt długiej rozmowie; tura z wynikiem `REFUND_EXECUTED` → tekst o wykonanym zwrocie, bez `UNBACKED_REFUND_CLAIM`; wiadomość budżetu z wcześniejszej tury nie zmienia wyniku bieżącej.
- Strumień: `mapStreamChunk` dla wiadomości budżetu w trybie `messages` i `updates` nie daje zdarzenia `token`.
- Transkrypt: `toTranscript` pokazuje tekst budżetu jako wiadomość asystenta.
- Pełny stos (`refund`, model zapasowy, obwód, checkpointer): po zatrzymaniu model zapasowy ma 0 wywołań, obwód zostaje zamknięty, a istniejący test `RECURSION_LIMIT` przechodzi bez zmian.
- API na własnej aplikacji z `RUN_TOKEN_BUDGET=1000`:
  - `POST /v1/chat` → 200 z tekstem budżetu, `needsHuman: true`, `warnings` z `RUN_TOKEN_BUDGET`;
  - rozmowa SSE kończy się `usage`, `final`, `done`, a `final` ma tekst budżetu; kolejna wiadomość w tej rozmowie dostaje zwykłą odpowiedź;
  - zapisane jedno zdarzenie `budget_exceeded` ze `scope: "run"`.
- Decyzja: pierwsze wywołanie modelu zużywa ponad budżet i prosi o zwrot; po zatwierdzeniu zwrot jest wykonany, odpowiedź ma `status: "completed"`, tekst `RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT` i `needsHuman: true`.
- Prometheus: `budget_exceeded_total{scope="run"}` rośnie po zdarzeniu, a asercja pełnej listy nazw metryk (`tests/unit/adapters/prometheus-metrics.test.ts:27-45`) ma nową nazwę. Env: wartość domyślna i granice.

### Success Criteria:

#### Automated Verification:

- Nowe i zmienione testy fazy przechodzą: `npm test`
- Typy są poprawne: `npm run typecheck`
- Lint przechodzi: `npm run lint`

**Implementation Note**: Po zielonej bramce commit `feat(budget): add per-run token budget to the support agent` i przejście do fazy 2. Sprawdzenia ręczne są w fazie 4.

---

## Phase 2: Dzienne zużycie tenanta

### Overview

Każde wywołanie modelu w biegach uruchamianych przez API dopisuje tokeny do licznika tenanta na dzień UTC. Licznik jest w Postgresie (wspólny dla instancji) albo w pamięci procesu.

### Changes Required:

#### 1. Dzień UTC

**File**: `src/domain/usage-day.ts` (nowy)

**Intent**: Jedno miejsce, które zamienia chwilę na klucz dnia i liczy czas do końca dnia. Używa go kolektor (faza 2) i guard (faza 3).

**Contract**: `utcDay(date: Date): string` zwraca `YYYY-MM-DD` w UTC. `secondsUntilNextUtcDay(date: Date): number` zwraca dodatnią liczbę całkowitą sekund do następnej północy UTC, zaokrągloną w górę.

#### 2. Port i adaptery

**File**: `src/ports/usage-ledger.ts` (nowy), `src/adapters/in-memory-usage-ledger.ts` (nowy), `src/adapters/pg-usage-ledger.ts` (nowy)

**Intent**: Licznik tokenów na tenanta i dzień za portem, z dwiema implementacjami jak `RateLimiter`.

**Contract**: `interface UsageLedger { add(tenantId: string, day: string, tokens: number): Promise<void>; get(tenantId: string, day: string): Promise<number> }`. `get` dla braku wpisu zwraca 0. `PgUsageLedger.add` to jedno `INSERT … ON CONFLICT (tenant_id, day) DO UPDATE SET tokens = usage_daily.tokens + EXCLUDED.tokens`, więc równoległe zapisy się sumują. `PgUsageLedger.get` zwraca liczbę, nie tekst (`bigint` z `pg`).

#### 3. Migracja

**File**: `src/memory/migrations.ts`

**Intent**: Tabela licznika.

**Contract**: `007_usage_daily` po `006_rate_limits`:

```sql
CREATE TABLE IF NOT EXISTS usage_daily (
  tenant_id text NOT NULL, day date NOT NULL, tokens bigint NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day));
```

#### 4. Rdzeń

**File**: `src/composition.ts`

**Intent**: Udostępnić licznik API i kolektorowi.

**Contract**: `CorePorts` dostaje `usageLedger: UsageLedger`, `CoreOverrides` dostaje `usageLedger?`. Z pulą Postgresa rdzeń tworzy `PgUsageLedger(pool)`, bez niej `InMemoryUsageLedger`.

#### 5. Zapis z kolektora

**File**: `src/observability/run-usage.ts`

**Intent**: Dopisać tokeny do licznika w tym samym miejscu, które liczy zużycie i koszt, żeby liczby w logach, metrykach i w bazie miały jedno źródło.

**Contract**: `RunUsageCollectorDeps` dostaje wymagane `ledger: UsageLedger`, `tenantId: string`, `clock: Clock`. `handleLLMEnd`, gdy zużycie jest znane i większe od 0, wykonuje `ledger.add(tenantId, utcDay(clock.now()), inputTokens + outputTokens)` i czeka na wynik. Kolejność jest wymagana: najpierw wszystko, co metoda robi dziś synchronicznie (`usage.record`, metryka, sumy kolektora albo log `late model usage`), a `await ledger.add` jako ostatni krok. Inaczej `close()` wywołane w trakcie zapisu potraktuje wywołanie jako spóźnione, a synchroniczne asercje w `tests/unit/observability/run-usage.test.ts` i `tests/unit/agents/turn-usage.test.ts` przestaną widzieć sumy. Zapis idzie także dla wywołania po `close()`. Błąd zapisu trafia do `logger.warn` „usage ledger write failed” (z `requestId` i `tenantId`, bez stosu) i nie zmienia sum kolektora ani wyniku wywołania modelu. Nieudane wywołanie modelu nic nie zapisuje.

#### 6. Cztery ścieżki API

**File**: `src/agents/support/ask.ts`, `src/agents/support/stream.ts`, `src/api/chat/chat.service.ts`, `src/api/conversations/conversations.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/tickets/triage.service.ts`

**Intent**: Każdy kolektor dostaje licznik, zegar i tenanta biegu.

**Contract**: `AskSupportAgentDeps` dostaje wymagane `usageLedger` i `clock`; tenant pochodzi z `opts.context.tenantId`. Serwisy przekazują `ports.usageLedger` i `ports.clock`, a `approvals.service.ts` i `triage.service.ts` także `identity.tenantId`.

#### 7. Testy

**File**: `tests/unit/domain/usage-day.test.ts` (nowy), `tests/support/contracts/usage-ledger.contract.ts` (nowy), `tests/unit/adapters/in-memory-usage-ledger.test.ts` (nowy), `tests/integration/pg-usage-ledger.test.ts` (nowy), `tests/unit/observability/run-usage.test.ts`, `tests/unit/api/usage-ledger.test.ts` (nowy), `tests/integration/migrations.test.ts`, `tests/unit/memory/postgres.test.ts`, `tests/integration/core-persistence.test.ts`

Pliki, które tworzą kolektor albo zależności `askSupportAgent`/`streamSupportAgent` i wymagają tylko uzupełnienia nowych pól: `tests/unit/agents/turn-usage.test.ts`, `tests/unit/agents/ask.test.ts`, `tests/unit/agents/support-stream.test.ts`, `tests/unit/models/provider-timeouts.test.ts`, `tests/graph/support-agent.test.ts`, `tests/integration/refund-approval-postgres.test.ts`.

**Intent**: Najpierw testy, które nie przechodzą, potem kod.

**Contract**:

- `utcDay(new Date("2026-01-01T23:59:59Z"))` → `"2026-01-01"`; `secondsUntilNextUtcDay(new Date("2026-01-01T10:00:00Z"))` → `50400`; pół sekundy przed północą → `1`.
- Kontrakt `UsageLedger` na obu adapterach:
  - kolejne `add` się sumują; brak wpisu → 0;
  - dni i tenanci są rozdzieleni;
  - 50 równoległych `add` po 10 tokenów daje 500 (wyścig);
  - suma ponad zakres `int32` (np. 3 000 000 000) wraca jako ta sama liczba.
- Kolektor (`FixedClock`):
  - odpowiedź z 100 tokenami wejścia i 20 wyjścia → `get("t1", "2026-01-01") === 120`;
  - odpowiedź bez `usage_metadata` i nieudane wywołanie → brak zapisu;
  - ledger rzuca → jeden `warn`, sumy i wynik wywołania bez zmian;
  - wywołanie zakończone po `close()` → zapis jest.
- API na własnej aplikacji, z odczytem `core.ports.usageLedger`: po turze `POST /v1/chat`, rozmowy SSE, decyzji i triage licznik tenanta równa się sumie tokenów wejścia i wyjścia wywołań modelu tej tury; tura drugiego tenanta nie zmienia licznika pierwszego.
- Migracje: lista identyfikatorów kończy się na `007_usage_daily`. Integracja: tura na rdzeniu z Postgresem zostawia wiersz w `usage_daily`.

### Success Criteria:

#### Automated Verification:

- Nowe i zmienione testy jednostkowe przechodzą: `npm test`
- Testy na Postgresie przechodzą, w tym kontrakt `PgUsageLedger` i migracja `007_usage_daily`: `npm run test:integration`
- Typy są poprawne: `npm run typecheck`
- Lint przechodzi: `npm run lint`

**Implementation Note**: Po zielonej bramce commit `feat(budget): record daily token usage per tenant` i przejście do fazy 3.

---

## Phase 3: Odmowa po przekroczeniu dziennego budżetu

### Overview

Tenant, który osiągnął dzienny budżet, dostaje 429 z `Retry-After` na trasach zaczynających nową pracę. Decyzje przechodzą. Budżet `0` wyłącza sprawdzanie.

### Changes Required:

#### 1. Kod błędu i nagłówek

**File**: `src/errors/app-error.ts`, `src/api/common/filters/app-exception.filter.ts`

**Intent**: Osobny kod odmowy budżetu, żeby klient odróżnił go od limitu żądań, z tą samą wskazówką, kiedy ponowić.

**Contract**: `AppErrorCode` dostaje `"BUDGET_EXCEEDED"` ze statusem 429. Filtr ustawia `Retry-After` z `details.retryAfterSeconds` dla `RATE_LIMITED` i `BUDGET_EXCEEDED`, na tych samych warunkach (dodatnia liczba całkowita). `details` nadal nie trafiają do ciała odpowiedzi.

#### 2. Env

**File**: `src/config/env.ts`, `.env.example`

**Intent**: Próg dzienny, domyślnie wyłączony (T16).

**Contract**: `TENANT_DAILY_TOKEN_BUDGET`: liczba całkowita ≥ 0, domyślnie `0` (wyłączony). Opis w `.env.example`: dzień UTC, limit miękki, które trasy blokuje, że z `PERSISTENCE=memory` licznik jest na proces.

#### 3. Guard

**File**: `src/api/common/budget/tenant-budget.guard.ts` (nowy)

**Intent**: Odmówić przed uruchomieniem modelu i przed otwarciem strumienia SSE.

**Contract**: `TenantBudgetGuard implements CanActivate`, z `@Inject(CORE)`.

- Budżet `0`: przepuszcza bez czytania licznika.
- W przeciwnym razie czyta `ports.usageLedger.get(tenantId, utcDay(now))` z `ports.clock`. Zużycie `>= budżet`: zapisuje `budget_exceeded` ze `scope: "tenant_day"`, loguje `warn` „tenant daily token budget exceeded” z `tenantId`, zużyciem i budżetem, i rzuca `AppError("BUDGET_EXCEEDED", "Daily token budget exceeded", { retryAfterSeconds: secondsUntilNextUtcDay(now) })`.
- Błąd odczytu licznika idzie dalej jako błąd żądania, tak jak błąd `RateLimitGuard`. Błąd zapisu metryki nie zmienia decyzji.
- Brak `request.identity` to błąd okablowania (`Error`), jak w `RateLimitGuard`.
- Guard działa przed sprawdzeniem roli i przed walidacją body, tak jak `RateLimitGuard`: przy przekroczonym budżecie użytkownik bez roli albo ze złym body dostaje 429, nie 403 ani 400. Żądanie odrzucone budżetem liczy się do limitu żądań, bo `RateLimitGuard` stoi pierwszy.

#### 4. Trasy

**File**: `src/api/chat/chat.controller.ts`, `src/api/conversations/conversations.controller.ts`, `src/api/tickets/triage.controller.ts`

**Intent**: Blokować tylko nową pracę.

**Contract**: `@UseGuards(RateLimitGuard, TenantBudgetGuard)` na `POST /v1/chat`, `POST /v1/conversations/:conversationId/messages` i `POST /v1/tickets/:ticketId/triage`. Trasy `…/approvals/:interruptId` i `…/triage/resume` zostają z samym `RateLimitGuard`.

#### 5. Testy

**File**: `tests/unit/api/tenant-budget.test.ts` (nowy), `tests/unit/api/exception-filter.test.ts`, `tests/unit/errors/app-error.test.ts`, `tests/unit/config/env.test.ts`

**Intent**: Najpierw testy, które nie przechodzą, potem kod.

**Contract** (własna aplikacja, `FixedClock` na `2026-01-01T10:00:00Z`, `TENANT_DAILY_TOKEN_BUDGET=100`, licznik w pamięci podany przez `core.usageLedger`):

- tenant `t1` ma 100 tokenów dzisiaj:
  - `POST /v1/chat` → 429, `error.code === "BUDGET_EXCEEDED"`, `Retry-After: 50400`, ciało bez `retryAfterSeconds`, model ma 0 wywołań;
  - `POST …/messages` → 429 jako `application/json`, bez strumienia;
  - `POST …/triage` → 429;
  - zapisane zdarzenie `budget_exceeded` ze `scope: "tenant_day"`.
- tenant `t1` ma 99 tokenów: żądanie przechodzi, a po nim kolejne dostaje 429 (limit miękki).
- tenant `t2` bez zużycia przechodzi, gdy `t1` jest zablokowany.
- decyzje przy przekroczonym budżecie: zatwierdzenie czekającego zwrotu → 200, `…/triage/resume` → 200.
- zegar przestawiony na `2026-01-02T00:00:00Z` → żądanie `t1` przechodzi.
- budżet `0` i zużycie 1 000 000 000 → żądanie przechodzi, a `get` licznika nie jest wołane.
- filtr: `BUDGET_EXCEEDED` z `retryAfterSeconds` dostaje nagłówek; inne kody nadal go nie dostają.
- `HTTP_STATUS.BUDGET_EXCEEDED === 429`, a liczba kodów w `tests/unit/errors/app-error.test.ts:72` rośnie z 19 do 20; env: wartość domyślna `0` i odrzucenie wartości ujemnej.

### Success Criteria:

#### Automated Verification:

- Nowe i zmienione testy jednostkowe przechodzą: `npm test`
- Testy na Postgresie nadal przechodzą: `npm run test:integration`
- Typy są poprawne: `npm run typecheck`
- Lint przechodzi: `npm run lint`

**Implementation Note**: Po zielonej bramce commit `feat(budget): reject new work after the daily tenant token budget` i przejście do fazy 4.

---

## Phase 4: Dokumenty i sprawdzenia ręczne

### Overview

Dokumenty opisują to, co jest w kodzie, a zachowanie jest sprawdzone na prawdziwym modelu i Postgresie.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Operator i autor klienta API mają wiedzieć, co robią oba budżety.

**Contract**: Opis obu zmiennych przy uruchomieniu (sekcja 1.1) i krótki opis zachowania: tekst i ostrzeżenie `RUN_TOKEN_BUDGET` po budżecie biegu; 429 `BUDGET_EXCEEDED` z `Retry-After` po budżecie dziennym, na których trasach, że limit jest miękki, dzień jest w UTC, a z `PERSISTENCE=memory` licznik jest na proces; licznik `budget_exceeded_total`; zapytanie SQL o dzisiejsze zużycie tenanta. Osobno ograniczenia: rozmowa, której historia przekroczyła budżet biegu, kończy tury z narzędziami tekstem o zbyt długiej rozmowie i trzeba zacząć nową (stos nie podsumowuje historii); nieudane próby modelu i odpowiedzi bez `usage_metadata` nie wchodzą do żadnej sumy; 429 budżetu przychodzi przed sprawdzeniem roli i body. Listy kolejności stosu w zasadzie 5 sekcji 2 (`README.md:379-395`) dostają `RunTokenBudget`.

#### 2. Plan implementacji

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`, `docs/plan-implementacji/etap-05-agent.md`

**Intent**: Kolejne wycinki (S-24, 11.13) mają czytać stan faktyczny.

**Contract**: W etapie 11: lista kolejności stosu z `RunTokenBudget` w miejscu z kodu; pod zadaniem 11.11 akapit „Stan po S-12” z odstępstwami (`wrapModelCall` zamiast `beforeModel`/`afterModel`, znacznik `lc_source` zamiast `name`, zapis w `RunUsageCollector` zamiast osobnego handlera, bez evali, guard na 3 trasach, adapter w `src/adapters/`, licznik `budget_exceeded_total`); wiersz ustalenia 42 z dopiskiem, że kod używa innego hooka; wyrażenie nazw metryk w przyszłym teście zadania 11.20 (`etap-11-uzupelnienia-ogloszenia.md:1617`) dostaje prefiks `budget_`. W etapie 5: lista nazw „Stan po S-10” uzupełniona o `RunTokenBudget`.

#### 3. Ustalenia

**File**: `docs/plan-implementacji/ustalenia.md`

**Intent**: Zapisać to, co sprawdziła próba, żeby kolejne middleware nie powtarzały pomiaru.

**Contract**: Nowe ustalenia od numeru 115: (a) `wrapModelCall` zwracające `AIMessage` bez wywołań narzędzi kończy bieg przy `toolStrategy` z `handleError: false`, bez dodatkowego kroku `recursionLimit` (pomiar 6 kroków wobec 9 dla `beforeModel`); (b) agent nadpisuje `name` zwróconej wiadomości, `additional_kwargs.lc_source` zostaje; (c) wiadomość zwrócona z `wrapModelCall` liczy się w `afterModel` limitu wywołań modelu jako wywołanie biegu i wątku; (d) suma tokenów tury z wiadomości rośnie z historią wątku, bo stos jej nie przycina, a wiadomość AI z `usage_metadata` zostaje po HITL `edit`/`reject` i po nieudanej odpowiedzi strukturalnej. Każde z dowodem (test) i miejscem użycia.

#### 4. Model zagrożeń, decyzje, evale

**File**: `docs/THREAT-MODEL.md`, `docs/TO-BE-DISCUSSED.md`, `evals/README.md`

**Intent**: Budżety są nowym zabezpieczeniem przed nadużyciem kosztu, a ich ograniczenia mają być zapisane.

**Contract**: W modelu zagrożeń wiersze „Nadużycie kosztu” wymieniają oba budżety, a lista ograniczeń dostaje punkt o limicie miękkim, wyłączonym domyślnie budżecie dziennym i liczniku na proces w trybie `memory`. W T16 dopisek: próg `RUN_TOKEN_BUDGET` liczyć z biegów LLM agenta (bez multi-query), próg dzienny z `usage_daily`; próg biegu jest zarazem górną granicą historii rozmowy, dopóki stos jej nie podsumowuje. W `evals/README.md` zdanie: budżet biegu działa także w evalach, a evale nie zapisują do `usage_daily`.

### Success Criteria:

#### Automated Verification:

- Pełna bramka przechodzi po zmianach w dokumentach: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Migracja `007_usage_daily` stosuje się przez `npm run db:setup` na bazie z docker-compose i tabela istnieje
- Z `RUN_TOKEN_BUDGET=1000` i prawdziwym modelem pytanie do bazy wiedzy kończy się tekstem budżetu, `needsHuman: true`, ostrzeżeniem `RUN_TOKEN_BUDGET`, logiem i licznikiem `budget_exceeded_total{scope="run"}`
- Po zwykłej turze wiersz `usage_daily` tenanta ma tyle tokenów, ile podaje log `chat reply`
- Z `TENANT_DAILY_TOKEN_BUDGET` poniżej bieżącego zużycia `POST /v1/chat` i `POST …/messages` dają 429 z `Retry-After`, a decyzja o czekającym zwrocie przechodzi
- README, etap 5, etap 11 i ustalenia zgadzają się z kodem

**Implementation Note**: Sprawdzenia ręczne wykonuje Claude na gałęzi zmiany po fazach automatycznych, z wynikami w `context/changes/token-budgets/reviews/manual-checks.md`, przed `/10x-impl-review` i przed PR (`context/foundation/lessons.md`). Commit dokumentów: `docs(budget): describe token budgets and their limits`.

---

## Testing Strategy

### Unit Tests:

- Middleware budżetu na `fakeModel` z `usage_metadata` dokładanym ręcznie (`fakeModel` go nie ustawia): zatrzymanie, granica `>=`, kolejna tura, ściana długiej rozmowy, brak `usage_metadata`, wywołanie zwrotne.
- Finalizacja: znacznik w bieżącej turze i we wcześniejszej, trzy warianty tekstu.
- Kolektor: zapis, brak zapisu, błąd ledgera, wywołanie po `close()`.
- Guard, filtr, kod błędu, env.
- Testy API przez `startTestApp` z własną aplikacją na plik budżetu, `FixedClock` i licznikiem podanym w `core`.

### Integration Tests:

- Kontrakt `UsageLedger` na `PgUsageLedger`, w tym 50 równoległych zapisów.
- Migracja `007_usage_daily` na liście i w bazie.
- Tura na rdzeniu z Postgresem zostawia wiersz w `usage_daily`.

### Manual Testing Steps:

1. `docker compose up -d`, `npm run db:setup`; sprawdź `\d usage_daily`.
2. Zbuduj i uruchom aplikację z `RUN_TOKEN_BUDGET=1000`. Wyślij `POST /v1/chat` z pytaniem wymagającym wyszukiwania w bazie wiedzy. Oczekiwane: 200, tekst budżetu, `needsHuman: true`, `warnings` z `RUN_TOKEN_BUDGET`. Sprawdź log „run token budget exceeded” i `GET /metrics`.
3. Uruchom z domyślnym `RUN_TOKEN_BUDGET`. Wyślij jedną turę, porównaj `SELECT tokens FROM usage_daily WHERE tenant_id = … AND day = (now() AT TIME ZONE 'utc')::date` z `usage` w logu `chat reply` (`current_date` zależy od strefy sesji bazy).
4. W rozmowie doprowadź do czekającego zwrotu. Uruchom ponownie z `TENANT_DAILY_TOKEN_BUDGET=1`. Oczekiwane: `POST /v1/chat` i `POST …/messages` → 429 `BUDGET_EXCEEDED` z `Retry-After`; decyzja o zwrocie → 200; log z `tenantId`; licznik `budget_exceeded_total{scope="tenant_day"}`.
5. Porównaj README, etap 5, etap 11 i ustalenia z kodem.

Kroki 2–4 wymagają klucza dostawcy modelu i Dockera. Wyścigi sprawdza tylko test kontraktowy, nie `curl`.

## Performance Considerations

- Budżet biegu: jedno przejście po wiadomościach tury na wywołanie modelu, bez węzła grafu i bez zapisu stanu.
- Licznik dzienny: jeden `INSERT … ON CONFLICT` na wywołanie modelu, w ścieżce wywołania (kolektor czeka na zapis). Przy zdrowej bazie to milisekundy wobec sekund wywołania modelu. Przy zawieszonej bazie każde wywołanie modelu czeka do 5 s na połączenie z puli (`connectionTimeoutMillis`, `src/memory/postgres.ts:27-33`) albo do `DB_STATEMENT_TIMEOUT_MS` (domyślnie 15 s) na zapytanie, a `worstCaseModelCallMs` tego czasu nie liczy. Z `PERSISTENCE=postgres` zawieszona baza zatrzymuje wcześniej `RateLimitGuard` i checkpointer, więc nie jest to nowa klasa awarii.
- Guard: jeden `SELECT` po kluczu głównym na żądanie, tylko gdy budżet dzienny jest włączony.

## Migration Notes

- `007_usage_daily` jest addytywna. Wdrożenie: najpierw `npm run db:setup`, potem nowa wersja aplikacji; bez tabeli zapis zużycia kończy się ostrzeżeniem w logu przy każdym wywołaniu modelu, a przy włączonym budżecie dziennym żądania kończą się błędem 500.
- Wycofanie: starsza wersja aplikacji nie czyta tabeli; można ją zostawić.
- `RUN_TOKEN_BUDGET` działa od pierwszego wdrożenia z wartością 60 000. `TENANT_DAILY_TOKEN_BUDGET` jest domyślnie wyłączony do czasu pomiaru z T16.

## References

- Zadanie 11.11: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:964-1040`
- T16 (progi): `docs/TO-BE-DISCUSSED.md:363-378`
- Roadmapa, S-12: `context/foundation/roadmap.md:175-186`
- Ustalenia 1, 30, 42, 60, 87, 98: `docs/plan-implementacji/ustalenia.md`
- Wzorzec limitu żądań: `src/ports/rate-limiter.ts`, `src/adapters/pg-rate-limiter.ts`, `src/api/common/rate-limit/rate-limit.guard.ts`, `tests/unit/api/rate-limit.test.ts`
- Wzorzec middleware `wrapModelCall` z wywołaniem zwrotnym z rdzenia: `src/middleware/circuit-breaker.ts`, `src/middleware/tool-error-sanitizer.ts`
- Wzorzec stałej odpowiedzi z ostrzeżeniem: `src/agents/support/finalize.ts:207-220`
- Poprzednie plany: `context/archive/2026-12-07-metrics-and-usage/plan.md`, `context/archive/2026-12-08-model-circuit-breaker/plan.md`, `context/archive/2026-12-06-agent-guardrails/plan.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Budżet biegu

#### Automated

- [x] 1.1 Nowe i zmienione testy fazy przechodzą: `npm test` — 37e1710
- [x] 1.2 Typy są poprawne: `npm run typecheck` — 37e1710
- [x] 1.3 Lint przechodzi: `npm run lint` — 37e1710

### Phase 2: Dzienne zużycie tenanta

#### Automated

- [x] 2.1 Nowe i zmienione testy jednostkowe przechodzą: `npm test` — 486be07
- [x] 2.2 Testy na Postgresie przechodzą, w tym kontrakt `PgUsageLedger` i migracja `007_usage_daily`: `npm run test:integration` — 486be07
- [x] 2.3 Typy są poprawne: `npm run typecheck` — 486be07
- [x] 2.4 Lint przechodzi: `npm run lint` — 486be07

### Phase 3: Odmowa po przekroczeniu dziennego budżetu

#### Automated

- [x] 3.1 Nowe i zmienione testy jednostkowe przechodzą: `npm test` — 608c8ac
- [x] 3.2 Testy na Postgresie nadal przechodzą: `npm run test:integration` — 608c8ac
- [x] 3.3 Typy są poprawne: `npm run typecheck` — 608c8ac
- [x] 3.4 Lint przechodzi: `npm run lint` — 608c8ac

### Phase 4: Dokumenty i sprawdzenia ręczne

#### Automated

- [x] 4.1 Pełna bramka przechodzi po zmianach w dokumentach: `npm run typecheck && npm run lint && npm test` — db93fd1

#### Manual

- [x] 4.2 Migracja `007_usage_daily` stosuje się przez `npm run db:setup` na bazie z docker-compose i tabela istnieje — [manual-checks.md](reviews/manual-checks.md)
- [x] 4.3 Z `RUN_TOKEN_BUDGET=1000` i prawdziwym modelem pytanie do bazy wiedzy kończy się tekstem budżetu, `needsHuman: true`, ostrzeżeniem `RUN_TOKEN_BUDGET`, logiem i licznikiem `budget_exceeded_total{scope="run"}` — [manual-checks.md](reviews/manual-checks.md)
- [x] 4.4 Po zwykłej turze wiersz `usage_daily` tenanta ma tyle tokenów, ile podaje log `chat reply` — [manual-checks.md](reviews/manual-checks.md)
- [x] 4.5 Z `TENANT_DAILY_TOKEN_BUDGET` poniżej bieżącego zużycia `POST /v1/chat` i `POST …/messages` dają 429 z `Retry-After`, a decyzja o czekającym zwrocie przechodzi — [manual-checks.md](reviews/manual-checks.md)
- [x] 4.6 README, etap 5, etap 11 i ustalenia zgadzają się z kodem — [manual-checks.md](reviews/manual-checks.md)
