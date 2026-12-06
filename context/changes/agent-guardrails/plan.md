# Odporność agenta na awarie modelu, ochrona PII i limit żądań — plan implementacji

## Overview

Pracownik obsługi dostaje odpowiedź mimo chwilowej awarii modelu. Główny model ma trzy próby, potem odpowiada model zapasowy (gdy ustawiono `FALLBACK_MODEL`). Wywołania `search_knowledge_base` i `get_ticket` są ponawiane. E-mail, numer karty, IBAN PL i telefon PL nie trafiają do modelu ani w wiadomości pracownika, ani w wynikach narzędzi. Zbyt częste żądania do endpointów, które uruchamiają model albo graf, dostają `429 RATE_LIMITED` z nagłówkiem `Retry-After`. Zagrożenia i zabezpieczenia opisuje `docs/THREAT-MODEL.md`.

Zakres z roadmapy S-10: zadanie 5.3 (PII, ponawianie, model zapasowy), zadanie 10.4 (limit żądań) i model zagrożeń. Praca na gałęzi `agent-guardrails`, do `main` przez PR.

## Current State Analysis

- **Stos middleware** (`src/middleware/stack.ts:86-124`): `RunLimitReset`, `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware`, opcjonalnie `ToolCallLimitMiddleware[request_refund]` i `HumanInTheLoopMiddleware`, potem `ToolErrorSanitizer`. `createSupportAgent` (`src/agents/support/support.agent.ts:36-50`) dokłada `danglingToolCallsMiddleware` na początku i `structuredAnswerRetryMiddleware` na końcu. Nie ma PII, ponawiania ani fallbacku.
- **Model zapasowy jest już budowany.** `createModels` (`src/composition.ts:190-215`) tworzy `fallback` z `FALLBACK_MODEL` albo `null`. `agent` i `fallback` mają `maxRetries: 0`, bo ponawiać ma middleware (komentarz `:59-60`). `utility` i `summary` mają `MODEL_MAX_RETRIES`. Agentów buduje `createCore` (`:372-386`), ale nie przekazuje im `fallback`.
- **Kolejność decyduje o działaniu** (ustalenia 1 i 2). W `wrapModelCall` pierwsze middleware w tablicy jest najbardziej zewnętrzne (`langchain/dist/agents/nodes/AgentNode.js:197-199`). Działa układ `[modelFallbackMiddleware, modelRetryMiddleware({ onFailure: "error" })]`: trzy próby głównego modelu, potem model zapasowy. Przy domyślnym `onFailure: "continue"` retry zwraca `AIMessage` „Model call failed…” i fallback się nie uruchamia. README, zasada 5 (`README.md:328-339`), ma retry przed fallbackiem, czyli źle.
- **API middleware** (`langchain` 1.6.10):
  - `modelFallbackMiddleware(...models)` przyjmuje modele pozycyjnie i przechodzi do następnego modelu przy każdym błędzie (`modelFallback.js:45`).
  - `modelRetryMiddleware` domyślnie robi 2 ponowienia, `initialDelayMs` 1000, `maxDelayMs` 60000 i jitter ±25%. Domyślne `retryOn` to `getRetryable(error) ?? true` (`constants.js:17`). `getRetryable` czyta znacznik `Symbol.for("langchain.errors.retryable")`, który ustawia tylko `AsyncCaller` dla statusów 400–407, 409 i 413 (`@langchain/core/dist/utils/async_caller.js:12-23,139`), także przy `maxRetries: 0`. Prawdziwy dostawca wołający `this.caller` dostaje więc znacznik, a 401 nie jest ponawiany. `fakeModel()` rzuca błąd bez callera (`fake_model_builder.js:150`), więc przy domyślnym `retryOn` błąd `{ status: 401 }` jest ponawiany 3 razy (próba z przeglądu planu). Stąd jawne `retryOn` w fazie 1.
  - `toolRetryMiddleware` ma opcje `tools`, `retryOn` i `onFailure` (`"error" | "continue" | "raise" | "return_message" | fn`, `toolRetry.d.ts:29-54`). Domyślna wartość nie rzuca błędu dalej.
  - `piiMiddleware(type, { strategy, detector, applyToInput, applyToToolResults, applyToOutput })` (`pii.d.ts:204`) ma typy wbudowane `email`, `credit_card`, `ip`, `mac_address` i `url`. Własny detektor podaje się jako string regex (kompilowany z flagą `g`). `RegExp` bez `g` zapętla się (`pii.js:151-156`).
  - `piiMiddleware` działa w `beforeModel` i `afterModel` i **przepisuje stan**: zwraca `{ messages }` z tymi samymi `id`. Wejście to tylko ostatnia `HumanMessage`, wyniki narzędzi to `ToolMessage` po ostatniej `AIMessage`. Treść skanuje przez `String(msg.content)`.
  - Nazwy w czasie działania: `PIIMiddleware[<typ>]`, `modelFallbackMiddleware`, `modelRetryMiddleware`, `toolRetryMiddleware` (ustalenie 21).
  - Konfiguracje PII i retry są typowane ze schematów `zod/v3`. Przy `exactOptionalPropertyTypes` zwijają się do `never` jak limity (ustalenie 55), więc `stack.ts` rzutuje sprawdzone obiekty.
- **Koszt kroków.** Każdy hook `beforeModel` i `afterModel` to osobny węzeł grafu. Przy `RECURSION_LIMIT` 25 bieg z narzędziami już dziś kończy się `GraphRecursionError` szybciej niż limit wywołań modelu (ustalenie 55). Cztery `piiMiddleware` dodają po 2 węzły każde.
- **Strumień SSE** wysyła tokeny na bieżąco (`src/api/conversations/stream-events.ts:18-38`). Kanał `custom` niesie dziś tylko `progress`. Jeśli model padnie w trakcie odpowiedzi, ponowienie albo fallback dopisze drugą odpowiedź do tokenów już wysłanych. `SseEvent` jest w `src/api/common/sse/sse-event.ts:18-26`.
- **Czasy.** `MODEL_TIMEOUT_MS` ma domyślnie 60000, `RUN_TIMEOUT_MS` 120000 (`src/config/env.ts:90,99`). Trzy próby po 60 s nie mieszczą się w biegu. `.env.example:32-33` opisuje to tylko komentarzem. Lokalny `.env` ma `MODEL_TIMEOUT_MS=60000`.
- **PII w trace'ach** już działa. `redactText` (`src/observability/redact.ts:18-45`) ma reguły e-mail, IBAN PL (przed kartą), karta i telefon PL, ale tylko dla LangSmith i logów.
- **Endpointy z modelem albo grafem:** `POST /v1/chat` (`src/api/chat/chat.controller.ts:23`), `POST /v1/conversations/:id/messages` (SSE, `conversations.controller.ts:51`), `POST …/approvals/:interruptId` (`:74`, z `IdempotencyInterceptor`), `POST /v1/tickets/:id/triage` (`triage.controller.ts:25`), `POST …/triage/resume` (`:37`).
- **Uwierzytelnianie** jest globalne: `APP_GUARD` z `ApiKeyIdentityGuard` (`src/api/app.module.ts:38`). Nigdzie nie ma `@UseGuards`.
- **Błędy.** `AppErrorCode` i `HTTP_STATUS` są w `src/errors/app-error.ts:5-46`. Nie ma `RATE_LIMITED` ani 429. `AppExceptionFilter` (`src/api/common/filters/app-exception.filter.ts`) nie ustawia nagłówków, a `details` nie trafiają do body (`:73-74`).
- **Porty:** `CorePorts` w `src/composition.ts:70-82`, `createPersistence` buduje porty w pamięci (`:240-245`) albo w Postgresie (`:284-289`). Fałszywki portów leżą w `src/adapters/in-memory-*.ts`. Kontrakty: `tests/support/contracts/*.contract.ts`, uruchamiane w `tests/unit/adapters/` i `tests/integration/`. `tests/fakes/fixed-clock.ts:11` ma już `set(now)`.
- **Migracje** (`src/memory/migrations.ts:117-123`): ostatnia to `005_audit_events`, następna `006`.
- **Testy API** używają `startTestApp({ env, core })` (`tests/support/http-app.ts:41`), `fetch` i `authHeaders` (`tests/support/auth-headers.ts`), w `tests/unit/api/`. `createTestCore` z zadania 10.4 nie istnieje.
- **Model zagrożeń** nie istnieje. Audyt `docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md:64,950` wskazuje lukę 9.36, a punkty 9.89 i 9.92 dotyczą AI Act i umowy powierzenia z OpenRouterem.

## Desired End State

- `createSupportMiddlewareStack` daje (z refund i fallbackiem) tę kolejność nazw: `RunLimitReset`, `PIIMiddleware[iban_pl]`, `PIIMiddleware[email]`, `PIIMiddleware[credit_card]`, `PIIMiddleware[phone_pl]`, `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware`, `ToolCallLimitMiddleware[request_refund]`, `HumanInTheLoopMiddleware`, `modelFallbackMiddleware`, `modelRetryMiddleware`, `ModelAttemptReset`, `ToolErrorSanitizer`, `toolRetryMiddleware`. Bez fallbacku nie ma `modelFallbackMiddleware`. Przypina to test.
- Główny model, który rzuca 503, dostaje 3 próby, potem odpowiada model zapasowy. Bez modelu zapasowego bieg kończy się błędem `UPSTREAM_UNAVAILABLE` (503), a nie odpowiedzią „Model call failed…”. Błąd 401 nie jest ponawiany (1 próba) i od razu idzie do fallbacku.
- Każda nieudana próba modelu w strumieniu daje zdarzenie SSE `retry`. Klient czyści po nim tekst z `token`.
- `get_ticket` i `search_knowledge_base` są ponawiane do 2 razy przy błędach innych niż `AppError` i błędne argumenty. `request_refund` nigdy nie jest ponawiany. Model po ostatniej porażce dalej widzi tylko `TOOL_ERROR`.
- `loadEnv` odrzuca konfigurację, w której najgorszy czas jednego wywołania modelu (3 próby głównego, 3 próby zapasowego, gdy ustawiony, i opóźnienia) przekracza `RUN_TIMEOUT_MS`. Domyślne `MODEL_TIMEOUT_MS` = 30000.
- Model nie widzi e-maila (`[REDACTED_EMAIL]`), pełnego numeru karty (maska `****-****-****-1234`), IBAN PL ani telefonu PL, ani w wiadomości pracownika, ani w wyniku narzędzia. Bieg z trzema wywołaniami `get_ticket` mieści się w domyślnym `RECURSION_LIMIT`.
- Żądanie numer `RATE_LIMIT_PER_MINUTE` + 1 od jednego użytkownika w tej samej minucie do jednego z pięciu endpointów dostaje `429 { error: { code: "RATE_LIMITED" } }` z `Retry-After` (1–60), a model nie jest wołany. Licznik jest wspólny dla pięciu endpointów, osobny dla każdego `${tenantId}:${userIdHash}`. Z Postgresem licznik jest wspólny dla instancji.
- `docs/THREAT-MODEL.md` ma zasoby, granice zaufania i tabelę zagrożeń. Każde zabezpieczenie wskazuje plik albo test. Luki do decyzji są punktami T w `docs/TO-BE-DISCUSSED.md`.

### Key Discoveries:

- Kolejność `[fallback, retry]` i `onFailure: "error"`: ustalenia 1 i 2 w `docs/plan-implementacji/ustalenia.md:9-10`.
- Wzorzec rzutowania konfiguracji `zod/v3`: `src/middleware/stack.ts:96-123` (ustalenie 55).
- Wzorzec kontraktu portu: `tests/support/contracts/audit-log.contract.ts`, `tests/unit/adapters/in-memory-audit-log.test.ts`, `tests/integration/pg-audit-log.test.ts:23-26`.
- Wzorzec guarda z `@Inject(CORE)`: `src/api/common/auth/api-key-identity.guard.ts:33`.
- Wzorzec zdarzenia `custom`: `progressSchema` w `src/api/conversations/stream-events.ts:8-12, 27-29`.

## What We're NOT Doing

- Bez `inputGuardrailMiddleware`, `summarizationMiddleware`, `dynamicSystemPromptMiddleware` i `trimMessagesMiddleware` z tabeli zadania 5.3: nie należą do S-10. ADR 0004 już istnieje.
- Bez redakcji PII w grafie triage (`src/graphs/ticket-triage/`): graf nie używa `createAgent`, więc tekst ticketu idzie do klasyfikatora bez redakcji. Luka trafia do modelu zagrożeń i do nowego punktu T.
- Bez `applyToOutput`: model nie dostaje PII, więc nie ma go czym powtórzyć. Przepisanie wyjścia gubi też `usage_metadata` (`pii.js:425-430`) i psułoby koszt.
- Bez PESEL i bez nazwisk czy adresów: reguły PII są te same co w `redactText`.
- Bez cofania redakcji w historii rozmowy. `piiMiddleware` przepisuje stan, więc `GET` rozmowy pokazuje wiadomość pracownika z `[REDACTED_EMAIL]`. To zamierzone: dane nie zostają też w checkpointcie.
- Bez limitu na `GET` i innych tanich endpointach.
- Bez wyłączenia limitu dla powtórzenia żądania z tym samym `Idempotency-Key`: guard działa przed interceptorem, więc powtórka też się liczy.
- Bez ADR dla limitu żądań i bez zmiany ADR 0004.
- Bez ponawiania `request_refund`.

## Implementation Approach

Faza 1 podłącza gotowe middleware LangChain w kolejności z ustaleń 1–2 i domyka dwa ciche błędy wokół niej: duplikaty tekstu w strumieniu (zdarzenie `retry`) i budżet czasu (walidacja w `loadEnv`). Faza 2 dokłada redakcję PII wbudowanym `piiMiddleware` z detektorami współdzielonymi z `redactText`, z testem kosztu kroków. Faza 3 to port z dwiema implementacjami i guard Nest, według zadania 10.4 poprawionego do stanu kodu. Faza 4 spisuje zagrożenia na końcu, gdy wszystkie zabezpieczenia mają już pliki i testy, do których można odesłać.

## Critical Implementation Details

- **Kolejność w `wrapModelCall`:** `modelFallbackMiddleware` → `modelRetryMiddleware` → `ModelAttemptReset` → (w agencie) `structuredAnswerRetryMiddleware`. Fallback jest zewnętrzny, więc model zapasowy też przechodzi przez retry (do 3 prób). `ModelAttemptReset` jest wewnątrz retry, więc widzi każdą nieudaną próbę. `StructuredAnswerRetry` jest najgłębiej i łapie błędy parsowania, zanim zobaczy je retry.
- **Kolejność w `wrapToolCall`:** HITL → `ToolErrorSanitizer` → `toolRetryMiddleware`. Retry widzi surowy błąd, a sanitizer dopiero ostateczny. `toolRetryMiddleware` musi rzucać błąd dalej (`onFailure` z wartością, która przekazuje błąd; sprawdź `"error"` i `"raise"` w `toolRetry.js`). Inaczej sanitizer go nie zobaczy, a `onToolError` nie zaloguje.
- **Kolejność PII:** `iban_pl` przed `credit_card`, bo cyfry IBAN mogłyby trafić w regułę karty (ten sam powód jest w `redact.ts:18`).
- **Detektory PII jako string, nie `RegExp`:** `RegExp` bez flagi `g` zapętla `piiMiddleware` (`pii.js:151-156`).
- **`runtime.writer` w `wrapModelCall`:** przed implementacją sprawdź w `node_modules/langchain/dist/agents/middleware/types.d.ts`, że `request.runtime` ma `writer`. Gdy brak `writer` (wywołanie bez strumienia), middleware nic nie wysyła.

## Phase 1: Odporność modelu

### Overview

Fallback, ponawianie modelu i narzędzi, zdarzenie SSE `retry` i walidacja budżetu czasu. Bez PII.

### Changes Required:

#### 1. Stałe ponawiania i budżet czasu

**File**: `src/config/model-retry.ts` (nowy), `src/config/env.ts`, `.env.example`

**Intent**: Jedno źródło parametrów ponawiania modelu dla stosu i dla walidacji konfiguracji. `loadEnv` odrzuca konfigurację, w której fallback nie zdąży przed `RUN_TIMEOUT_MS`.

**Contract**: `MODEL_RETRY = { maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000, backoffFactor: 2 } as const` i `worstCaseModelCallMs({ modelTimeoutMs, fallbackTimeoutMs | null }): number`. Funkcja liczy (maxRetries+1) × timeout dla każdego modelu oraz sumę opóźnień z jitterem +25%. Plik bez importów z `langchain`. W `loadEnv`: domyślne `MODEL_TIMEOUT_MS` = 30000. Gdy `worstCaseModelCallMs > RUN_TIMEOUT_MS`, rzuć błąd konfiguracji, który podaje obie liczby i nazwy `MODEL_TIMEOUT_MS`, `FALLBACK_TIMEOUT_MS` i `RUN_TIMEOUT_MS`. `.env.example:26`: `MODEL_TIMEOUT_MS=60000` wpisane na sztywno zmień na 30000, dopisz komentarz z regułą i przykład `FALLBACK_TIMEOUT_MS` dla włączonego fallbacku (np. 8000). Komentarz `:32-33` zastąp opisem nowej reguły.

#### 2. Middleware `ModelAttemptReset`

**File**: `src/middleware/model-attempt-reset.ts` (nowy)

**Intent**: Gdy próba modelu rzuca błąd, middleware wysyła do strumienia `custom` znacznik i rzuca błąd dalej. Klient wie wtedy, że tokeny tej próby są nieważne.

**Contract**: `modelAttemptResetMiddleware()` przez `createMiddleware`, `name: "ModelAttemptReset"`, `wrapModelCall`. W `catch` woła `request.runtime.writer?.({ type: "model_retry" })` i rzuca ten sam błąd. Nie zmienia wyniku udanej próby.

#### 3. Stos middleware

**File**: `src/middleware/stack.ts`

**Intent**: Dodaje fallback, retry modelu, `ModelAttemptReset` i retry narzędzi w kolejności z sekcji Critical Implementation Details. Aktualizuje komentarz JSDoc nad `createSupportMiddlewareStack` (tabela z zadania 5.3 jest już nieaktualna).

**Contract**: `createSupportMiddlewareStack(deps)` dostaje `fallbackModel?: BaseChatModel | null` i `retryDelays?: { initialDelayMs: number; maxDelayMs: number }` (domyślnie z `MODEL_RETRY`, testy podają 1/2 ms). `modelRetryMiddleware({ maxRetries, backoffFactor, ...retryDelays, onFailure: "error", retryOn: isRetryableModelError })`. `isRetryableModelError(e)` = `getRetryable(e) ?? !NO_RETRY_STATUS.has(e.status ?? e.statusCode)`, gdzie `NO_RETRY_STATUS` to 400–407, 409 i 413 (ta sama lista co `STATUS_NO_RETRY` w `async_caller.js:12-23`; `getRetryable` importuj z `@langchain/core/errors`, sprawdź eksport w typach). Działa także dla dostawcy, którego SDK nie idzie przez `AsyncCaller`. `toolRetryMiddleware({ maxRetries: 2, tools: [TOOL_NAMES.searchKnowledgeBase, TOOL_NAMES.getTicket], retryOn, onFailure: <rzuca dalej>, ...retryDelays })`, gdzie `retryOn` zwraca `false` dla `AppError` i dla błędnych argumentów (`ToolInvocationError` albo `ToolInputParsingException`, sprawdź klasę w typach). Konfiguracje rzutowane jak limity (ustalenie 55).

#### 4. Agent i rdzeń

**File**: `src/agents/support/support.agent.ts`, `src/composition.ts`

**Intent**: Oba agenty (`supportAgent` dla `/v1/chat` i `conversationAgent`) dostają model zapasowy z `models.fallback`.

**Contract**: `SupportAgentDeps += { fallbackModel?: BaseChatModel | null; retryDelays?: … }`, przekazane do `createSupportMiddlewareStack`. `createCore` (`:372-386`) przekazuje `models.fallback`. Komentarz `:59-60` zostaje prawdziwy.

#### 5. Zdarzenie SSE `retry`

**File**: `src/api/common/sse/sse-event.ts`, `src/api/conversations/stream-events.ts`, `README.md`

**Intent**: Znacznik `model_retry` z kanału `custom` staje się zdarzeniem SSE `retry`. Klient po nim czyści tekst złożony z `token`.

**Contract**: `SseEvent += { type: "retry"; data: Record<string, never> }`. `mapStreamChunk` mapuje `{ type: "model_retry" }` z trybu `custom` na `[{ type: "retry", data: {} }]`, a `progress` działa jak dotąd. README: opis zdarzenia `retry` przy liście zdarzeń strumienia. Zasada 4: fallback i retry są w stosie. Zasada 5: nowa kolejność z jednym zdaniem uzasadnienia (w `wrapModelCall` i `wrapToolCall` pierwsze middleware jest najbardziej zewnętrzne, retry przed fallbackiem dawałby jedną próbę głównego modelu).

#### 5a. Koszt tury według modelu, który odpowiedział

**File**: `src/observability/run-usage.ts`, `src/agents/support/ask.ts`, `src/agents/support/stream.ts`, `src/api/conversations/approvals.service.ts`, `tests/unit/observability/run-usage.test.ts`

**Intent**: Po podłączeniu fallbacku `RunUsageCollector` wycenia każde wywołanie spec głównego modelu (komentarz `run-usage.ts:37-40` przewiduje tę zmianę). Wywołanie modelu zapasowego ma być wycenione i logowane jego spec. Nieudana próba nadal ustawia `costUsd: null` dla tury (koszt nieudanej próby jest naprawdę nieznany), a `modelCalls` liczy każdą próbę.

**Contract**: `RunUsageCollectorDeps += { fallbackSpec?: string | null }`. `handleChatModelStart(..., runId, ..., metadata)` zapisuje dla `runId` spec: `fallbackSpec`, gdy `metadata.ls_model_name` równa się części modelu z `fallbackSpec` (po pierwszym `:`), a w przeciwnym razie `spec`. `handleLLMEnd` i `handleLLMError` używają spec z `runId` i usuwają wpis. Gdy główny i zapasowy model mają tę samą nazwę, wygrywa `spec` (koszt może być wtedy błędny tylko przy różnych cenach dostawców; opisz w komentarzu). Przed implementacją sprawdź w `@langchain/core/dist/callbacks/base.d.ts` sygnaturę `handleChatModelStart` i na próbie, jaki `ls_model_name` dają `ChatOpenAI`, `ChatAnthropic` i `ChatOpenRouter`. Wywołujący z agentem rozmowy i czatu (`ask.ts`, `stream.ts`, `approvals.service.ts`) przekazują `env.FALLBACK_MODEL ?? null`. `triage.service.ts` zostaje bez zmian (graf nie ma fallbacku). Testy: wywołanie z `ls_model_name` modelu zapasowego jest wycenione jego ceną; nieudana próba, a potem sukces daje `costUsd: null` i `modelCalls: 2`.

#### 6. Testy (najpierw FAIL)

**File**: `tests/unit/middleware/stack.test.ts`, `tests/unit/middleware/model-attempt-reset.test.ts` (nowy), `tests/graph/support-agent.test.ts`, `tests/unit/api/stream-events.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/config/` (test env, istniejący plik)

**Intent**: Test kolejności chroni przed cichym błędem, w którym fallback się nie uruchamia. Testy zachowania sprawdzają liczbę prób na `fakeModel()`.

**Contract**: przypadki:
- kolejność nazw z i bez `fallbackModel`, z i bez `refund`;
- 503 bez fallbacku: `invoke` odrzuca błąd, `primary.callCount === 3`, a `toAppError` daje `UPSTREAM_UNAVAILABLE`;
- 503 z fallbackiem: odpowiedź z modelu zapasowego, `[3, 1]` wywołań;
- `fakeModel().alwaysThrow(Object.assign(new Error("401"), { status: 401 }))` bez znacznika: `primary.callCount === 1`, odpowiada fallback (sprawdza `isRetryableModelError`, a nie znacznik `AsyncCaller`);
- błąd ze `statusCode: 429` (jak `OpenRouterError`) jest ponawiany;
- `get_ticket` z repozytorium, które rzuca raz zwykły `Error`, daje wynik bez `TOOL_ERROR`, a repozytorium jest wołane 2 razy;
- `get_ticket` z brakującym ticketem (`AppError`) jest wołany 1 raz;
- `request_refund`, który rzuca, jest wołany 1 raz;
- `ModelAttemptReset` z fałszywym `writer`: jedno wywołanie `writer` na nieudaną próbę, zero przy sukcesie, błąd rzucony dalej;
- `mapStreamChunk(["custom", { type: "model_retry" }])` daje `retry`;
- strumień rozmowy z modelem, który raz rzuca 503, a potem odpowiada, ma `retry` przed `final`;
- `loadEnv` odrzuca `MODEL_TIMEOUT_MS=60000` przy `RUN_TIMEOUT_MS=120000` i przyjmuje wartości domyślne;
- **Świadome zmiany istniejących testów** (wynikają z nowej walidacji, a nie ją osłabiają): `tests/unit/config/env.test.ts:279-289` (`MODEL_TIMEOUT_MS: "45000"`, 3×45000 > 120000) dostaje `RUN_TIMEOUT_MS` mieszczący budżet, np. `"150000"`; `env.test.ts:239-242` (`FALLBACK_MODEL` przy domyślnych czasach, 3×30000 + 3×30000 > 120000) dostaje `FALLBACK_TIMEOUT_MS: "8000"`. Asercje tych testów zostają bez zmian;
- z `FALLBACK_MODEL` i `FALLBACK_TIMEOUT_MS=30000` `loadEnv` rzuca błąd, a z `8000` przechodzi.

### Success Criteria:

#### Automated Verification:

- Testy fazy 1 najpierw FAIL, potem PASS: `npx vitest run tests/unit/middleware tests/graph/support-agent.test.ts tests/unit/api/stream-events.test.ts tests/unit/api/conversations.test.ts tests/unit/config tests/unit/observability/run-usage.test.ts`
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Zły klucz głównego modelu z poprawnym modelem zapasowym innego dostawcy: `POST /v1/chat` i `POST …/messages` zwracają odpowiedź modelu zapasowego, bez ponowień głównego. Bez `FALLBACK_MODEL`: czysty błąd JSON albo zdarzenie `error`, bez wiszącego żądania.

**Implementation Note**: Lokalny `.env` ma `MODEL_TIMEOUT_MS=60000`, więc po tej fazie aplikacja nie wystartuje. Przed sprawdzeniem ręcznym usuń tę linię albo ustaw 30000.

---

## Phase 2: Redakcja PII

### Overview

Wbudowane `piiMiddleware` dla czterech typów, na wejściu i w wynikach narzędzi, z detektorami wspólnymi z `redactText`.

### Changes Required:

#### 1. Wspólne wzorce PII

**File**: `src/observability/redact.ts`

**Intent**: Wzorce IBAN PL i telefonu PL mają jedno źródło dla trace'ów i dla modelu.

**Contract**: eksport `PII_PATTERNS = { ibanPl: string; phonePl: string }` (źródła regex jako string, bez flag). `PII_RULES` buduje z nich `RegExp` z flagą `g`. Zachowanie `redactText` się nie zmienia, co sprawdzają istniejące testy.

#### 2. PII w stosie

**File**: `src/middleware/stack.ts`

**Intent**: Dane osobowe są usuwane z ostatniej wiadomości pracownika i z nowych wyników narzędzi, zanim model je zobaczy. Middleware stoją po `RunLimitReset`, przed limitami.

**Contract**:
- `piiMiddleware("iban_pl", { detector: PII_PATTERNS.ibanPl, strategy: "redact", applyToInput: true, applyToToolResults: true })`;
- `piiMiddleware("email", { strategy: "redact", applyToInput: true, applyToToolResults: true })`;
- `piiMiddleware("credit_card", { strategy: "mask", applyToInput: true, applyToToolResults: true })`;
- `piiMiddleware("phone_pl", { detector: PII_PATTERNS.phonePl, strategy: "redact", applyToInput: true, applyToToolResults: true })`.

Konfiguracje rzutowane jak limity.

#### 3. Limit kroków

**File**: `src/config/env.ts`, `.env.example` (tylko gdy test kroków nie przechodzi)

**Intent**: Gdy bieg z trzema wywołaniami narzędzia i odpowiedzią nie mieści się w domyślnym `RECURSION_LIMIT` (25), podnieś domyślną wartość do najmniejszej, która przechodzi, z zapasem jednej dodatkowej pętli model–narzędzie. Zapisz pomiar jako nowe ustalenie w fazie 4.

**Contract**: `RECURSION_LIMIT` default i górna granica `int(5, 100)` bez zmian, chyba że pomiar wymaga więcej.

#### 4. Testy (najpierw FAIL)

**File**: `tests/unit/middleware/stack.test.ts`, `tests/graph/support-agent.test.ts`, `tests/unit/observability/redact.test.ts` (istniejący)

**Contract**: przypadki:
- kolejność nazw z czterema `PIIMiddleware[...]`;
- wiadomość „napisz do jan@example.com” daje w `model.calls[0]` tekst bez adresu, z `[REDACTED_EMAIL]`;
- numer karty spełniający Luhna jest zamaskowany do ostatnich 4 cyfr;
- IBAN PL i telefon `+48 600 700 800` nie trafiają do modelu;
- ticket z e-mailem klienta w `subject` z `get_ticket` w `model.calls[1]` jest bez adresu;
- identyfikatory ticketów (`T-1001`) i kwoty (`125,00`) przechodzą bez zmian;
- kwota „100 000 000 zł” w prośbie o zwrot trafia w regułę telefonu, a wynik jest bezpieczny: `request_refund` wymaga zatwierdzenia (przerwanie HITL), a nie wykonuje się automatycznie;
- e-mail klienta w wyniku `get_ticket` pochodzi z pola `subject`, bo `get_ticket` nie zwraca innych pól z PII (`src/tools/get-ticket.tool.ts:17-24`). Test używa ticketu z e-mailem w `subject`;
- bieg z pełnym stosem (refund, fallback), trzema wywołaniami `get_ticket` i odpowiedzią kończy się przy domyślnym `RECURSION_LIMIT` z `env` bez `RUN_LIMIT_EXCEEDED`;
- `PII_PATTERNS` daje te same wyniki co `redactText` dla IBAN i telefonu.

### Success Criteria:

#### Automated Verification:

- Testy fazy 2 najpierw FAIL, potem PASS: `npx vitest run tests/unit/middleware tests/graph/support-agent.test.ts tests/unit/observability`
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Wiadomość z e-mailem i telefonem do prawdziwego modelu: odpowiedź i `GET` rozmowy nie zawierają tych danych (w historii jest `[REDACTED_EMAIL]`), a trace w LangSmith (gdy włączony) pokazuje zredagowane wejście modelu.

---

## Phase 3: Limit żądań

### Overview

Zadanie 10.4 dostosowane do kodu: fałszywka w `src/adapters/`, migracja `006`, testy przez `startTestApp`, piąty endpoint `/v1/chat`.

### Changes Required:

#### 1. Port i adaptery

**File**: `src/ports/rate-limiter.ts`, `src/adapters/in-memory-rate-limiter.ts`, `src/adapters/pg-rate-limiter.ts`, `src/memory/migrations.ts`

**Intent**: Stałe okno jednej minuty na klucz. Postgres daje licznik wspólny dla instancji, pamięć działa w trybie bez bazy.

**Contract**:
- `type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number }`;
- `interface RateLimiter { hit(key: string, limitPerMinute: number): Promise<RateLimitDecision> }`;
- `InMemoryRateLimiter(clock: Clock)` z `readonly size` trzyma tylko okna bieżącej minuty;
- `PgRateLimiter(pool)` używa SQL `INSERT … ON CONFLICT … RETURNING hits, retry_after` i sprzątania okien starszych niż 10 minut przy `hits === 1`, dosłownie z zadania 10.4;
- migracja `006_rate_limits` (tabela i indeks z zadania 10.4) w `MIGRATIONS`.

#### 2. Konfiguracja, błąd i filtr

**File**: `src/config/env.ts`, `.env.example`, `src/errors/app-error.ts`, `src/api/common/filters/app-exception.filter.ts`

**Contract**:
- `RATE_LIMIT_PER_MINUTE: int(1, 10000).default(20)`;
- `AppErrorCode += "RATE_LIMITED"` → 429;
- przy `RATE_LIMITED` filtr ustawia `Retry-After` z `details.retryAfterSeconds`, a body zostaje `{ error: { code, message, requestId } }`.

#### 3. Rdzeń

**File**: `src/composition.ts`

**Contract**: `CorePorts += { rateLimiter: RateLimiter }` i `CoreOverrides += rateLimiter?`. Gałąź pamięciowa używa `InMemoryRateLimiter(clock)`, gałąź Postgres `PgRateLimiter(pool)`.

#### 4. Guard

**File**: `src/api/common/rate-limit/rate-limit.guard.ts`, kontrolery `chat.controller.ts`, `conversations.controller.ts` (messages, approvals), `triage.controller.ts` (triage, resume)

**Intent**: Limit na użytkownika przed uruchomieniem modelu. Globalny `ApiKeyIdentityGuard` działa przed guardem kontrolera, więc `request.identity` jest już ustawione.

**Contract**: `RateLimitGuard implements CanActivate` z `@Inject(CORE)`. Klucz `${tenantId}:${userIdHash}`, limit `env.RATE_LIMIT_PER_MINUTE`. Odmowa rzuca `AppError("RATE_LIMITED", "Too many requests", { retryAfterSeconds })`. `@UseGuards(RateLimitGuard)` na pięciu handlerach. Dla SSE guard działa przed otwarciem strumienia, więc 429 idzie jako JSON.

#### 5. Testy (najpierw FAIL)

**File**: `tests/support/contracts/rate-limiter.contract.ts`, `tests/unit/adapters/in-memory-rate-limiter.test.ts`, `tests/integration/pg-rate-limiter.test.ts`, `tests/unit/api/rate-limit.test.ts`, `tests/unit/api/exception-filter.test.ts`, test env

**Contract**: przypadki:
- kontrakt na obu implementacjach: przy limicie 2 trzecie `hit` daje `allowed: false` z `retryAfterSeconds` 1–60, a inny klucz ma osobny licznik;
- fałszywka po `clock.set` +61 s daje znów `allowed: true`, a `size` obejmuje tylko bieżącą minutę;
- `RATE_LIMIT_PER_MINUTE: "0"` daje błąd w `loadEnv`;
- API z `RATE_LIMIT_PER_MINUTE=1`: drugi `POST /v1/chat` daje 429 `RATE_LIMITED` z `Retry-After`, a model jest wołany raz;
- drugi `POST …/messages` daje 429 jako JSON;
- `/v1/chat`, a potem triage tego samego użytkownika daje 429 (wspólny licznik);
- inny `x-user-id` dostaje 200;
- `GET` rozmowy nie jest limitowany;
- filtr nie ustawia `Retry-After` dla innych kodów.

### Success Criteria:

#### Automated Verification:

- Testy fazy 3 najpierw FAIL, potem PASS: `npx vitest run tests/unit/adapters tests/unit/api tests/unit/config`
- Bramka: `npm run typecheck && npm run lint && npm test`
- Integracja z Postgresem: `npm run test:integration`

#### Manual Verification:

- Aplikacja z Postgresem i `RATE_LIMIT_PER_MINUTE=2`: trzeci `curl -i` na `POST /v1/chat` w tej samej minucie daje `429`, nagłówek `Retry-After` i body bez `details`. Po upływie `Retry-After` znowu 200.

---

## Phase 4: Model zagrożeń i dokumenty

### Overview

Spisanie zagrożeń z odsyłaczami do zabezpieczeń z faz 1–3 i aktualizacja planu.

### Changes Required:

#### 1. Model zagrożeń

**File**: `docs/THREAT-MODEL.md` (nowy)

**Intent**: Sprawdzalny model zagrożeń: każde zabezpieczenie wskazuje plik albo test, każda luka wskazuje punkt T.

**Contract**: sekcje:
- **Zasoby:** dane klientów w ticketach, rozmowy i checkpointy, zwroty, klucze API, budżet modelu.
- **Granice zaufania:** pracownik i klient API, treść ticketu, dokumenty bazy wiedzy, narzędzia MCP (zadanie 11.15, `untrustedToolNames`), dostawca modelu, LangSmith, Postgres.
- **Tabela zagrożeń** z kolumnami: zagrożenie, granica, skutek, zabezpieczenie (plik lub test), luka (`T<n>` albo „—”). Wiersze co najmniej dla: prompt injection z dokumentu i z ticketu, nieuprawniony albo podwójny zwrot, wyciek PII do modelu, wyciek PII do trace'ów i logów, wyciek rozmowy innego użytkownika, nadużycie kosztu (limit żądań i limity wywołań), awaria dostawcy, zły klucz, wyciek surowego błędu narzędzia.
- **Ryzyka szczątkowe:** PII w triage, regex telefonu trafiający w duże kwoty i długie id ticketów (bezpiecznie: zwrot wymaga zatwierdzenia), redakcja w historii, nazwiska i adresy bez detektora, tokeny sprzed `retry` w kliencie, który zdarzenia nie obsługuje.

Dodaj odnośnik do dokumentu w README. `docs/ZRODLA.md` zostaje bez zmian, bo dokument jest wynikiem pracy, a nie źródłem.

#### 2. Do decyzji

**File**: `docs/TO-BE-DISCUSSED.md`

**Intent**: Luki, które wymagają decyzji, trafiają do punktów T w formacie pliku: pytanie, kontekst, opcje, rekomendacja z częściami **Wybór**, **Dlaczego**, **Zmiana w planie** i **Wrócić, gdy**, oraz wiersze w obu tabelach.

**Contract**: `T28` dotyczy redakcji PII w grafie triage. `T29` dotyczy klasy ryzyka AI Act i umowy powierzenia z dostawcą modelu (OpenRouter) z punktów audytu 9.89 i 9.92. Przegląd planu sprawdził, że `TO-BE-DISCUSSED.md` ich jeszcze nie ma.

#### 3. Plan i ustalenia

**File**: `docs/plan-implementacji/etap-05-agent.md`, `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md`, `docs/plan-implementacji/ustalenia.md`, `docs/plan-implementacji/mapa-plikow.md`

**Intent**: Plan zgadza się z kodem.

**Contract**:
- **Zadanie 5.3:** notatka o realizacji w S-10 z faktyczną kolejnością stosu, typami PII (`iban_pl`, `phone_pl`), `ModelAttemptReset`, zdarzeniem `retry` i walidacją czasu.
- **Zadanie 10.4:** odstępstwa: piąty endpoint `/v1/chat`, `@UseGuards(RateLimitGuard)` przy globalnym `ApiKeyIdentityGuard`, fałszywka w `src/adapters/`, migracja `006`, testy przez `startTestApp`.
- **`ustalenia.md`:** nowe numery dla `piiMiddleware`, który przepisuje stan, ma koszt kroków (wynik pomiaru z fazy 2) i zapętla się na `RegExp` bez `g`. Także dla znacznika `getRetryable`, który ustawia tylko `AsyncCaller` (stąd `isRetryableModelError`), dla `onFailure` w `toolRetryMiddleware` i dla wyceny według `ls_model_name`.
- **`mapa-plikow.md`:** nowe pliki.

### Success Criteria:

#### Automated Verification:

- Każda ścieżka pliku w `docs/THREAT-MODEL.md` istnieje: ``grep -oE '`(src|tests|docs)/[^`: ]+' docs/THREAT-MODEL.md | tr -d '`' | sort -u | while read -r f; do test -e "$f" || echo "MISSING $f"; done`` nic nie wypisuje
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Przegląd `docs/THREAT-MODEL.md` względem kodu: każde zabezpieczenie robi to, co opisuje tabela, a każda luka ma punkt T.

---

## Testing Strategy

### Unit Tests:

- Kolejność stosu w czterech wariantach: z fallbackiem albo bez, z refund albo bez.
- Liczba prób na `fakeModel().alwaysThrow(...)` i `respond(error)`: 503 (3 próby), 401 (1 próba), fallback (3 + 1).
- Ponawianie narzędzi: zwykły błąd jest ponawiany, a `AppError`, błędne argumenty i `request_refund` nie.
- Redakcja każdego z czterech typów na wejściu i w wyniku narzędzia, bez fałszywych trafień w identyfikatory ticketów i kwoty.
- Budżet kroków pełnego stosu przy domyślnym `RECURSION_LIMIT`.
- Walidacja czasu i `RATE_LIMIT_PER_MINUTE` w `loadEnv`.
- Kontrakt `RateLimiter` na fałszywce, guard i filtr przez `startTestApp`.

### Integration Tests:

- `tests/integration/pg-rate-limiter.test.ts`: kontrakt na Postgresie po migracji `006` (Docker).

### Manual Testing Steps:

Wyniki z poleceniami i odpowiedziami zapisz w `context/changes/agent-guardrails/reviews/manual-checks.md` (wzór: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`).

1. Popraw lokalny `.env`: usuń `MODEL_TIMEOUT_MS=60000` albo ustaw 30000. Zbuduj i uruchom aplikację.
2. **Zły klucz z fallbackiem:** ustaw zły klucz dostawcy `MODEL`. `FALLBACK_MODEL` wskazuje innego dostawcę z poprawnym kluczem, a `FALLBACK_TIMEOUT_MS` mieści się w budżecie. `curl` na `POST /v1/chat` i na `POST …/messages` (SSE). Oczekiwane: odpowiedź, w strumieniu zdarzenie `retry` przed `final`, w logu jedna próba głównego modelu. Gdy brak klucza drugiego dostawcy, zapytaj użytkownika.
3. **Zły klucz bez fallbacku:** `FALLBACK_MODEL=` pusty. Oczekiwane: JSON z kodem błędu dostawcy albo zdarzenie `error` i `done`, odpowiedź szybko (bez ponowień 401), bez wiszącego żądania.
4. **PII:** poprawne klucze, wiadomość z e-mailem i telefonem. Oczekiwane: odpowiedź i `GET` rozmowy bez tych danych.
5. **Limit:** Postgres, `RATE_LIMIT_PER_MINUTE=2`, trzy `curl -i` na `POST /v1/chat`. Oczekiwane: trzecie daje `429`, `Retry-After` i body bez `details`.
6. Przywróć poprawny `.env`.

## Performance Considerations

- `PgRateLimiter` dodaje jedno zapytanie `INSERT … ON CONFLICT` na każde drogie żądanie. Sprzątanie działa tylko przy pierwszym trafieniu okna.
- Cztery `piiMiddleware` dodają węzły grafu i regex na każdą pętlę model–narzędzie. Koszt kroków mierzy test fazy 2.
- Ponowienia wydłużają najgorszy czas odpowiedzi do budżetu, którego pilnuje `loadEnv`.
- Tura z nieudaną próbą raportuje `costUsd: null` (koszt nieznany), a `modelCalls` liczy każdą próbę. Tura obsłużona przez model zapasowy jest wyceniona jego ceną (faza 1, zmiana 5a).

## Migration Notes

- Migracja `006_rate_limits` jest addytywna (`CREATE TABLE IF NOT EXISTS`) i uruchamia się przy starcie jak poprzednie.
- Zmiana domyślnego `MODEL_TIMEOUT_MS` z 60000 na 30000. Instalacja z jawnym `MODEL_TIMEOUT_MS=60000` i domyślnym `RUN_TIMEOUT_MS` nie wystartuje. Komunikat błędu mówi, co zmienić.
- Klienci SSE powinni obsłużyć `retry`. Klient, który go nie zna, po awarii w trakcie odpowiedzi pokaże sklejony tekst, ale `final` dalej niesie poprawną odpowiedź.

## References

- Roadmapa: `context/foundation/roadmap.md` (S-10)
- Zadania: `docs/plan-implementacji/etap-05-agent.md` (5.3), `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md` (10.4)
- Ustalenia 1, 2, 21, 55, 56: `docs/plan-implementacji/ustalenia.md`
- Stos: `src/middleware/stack.ts:86`; agent: `src/agents/support/support.agent.ts:33`; modele: `src/composition.ts:190`
- Reguły PII: `src/observability/redact.ts:18-45`
- Audyt (model zagrożeń): `docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md:64,950`
- Wzór sprawdzeń ręcznych: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Odporność modelu

#### Automated

- [x] 1.1 Testy fazy 1 najpierw FAIL, potem PASS — 35cebee
- [x] 1.2 Bramka typecheck, lint i test — 35cebee

#### Manual

- [x] 1.3 Zły klucz z fallbackiem i bez: odpowiedź zapasowa albo czysty błąd — reviews/manual-checks.md

### Phase 2: Redakcja PII

#### Automated

- [x] 2.1 Testy fazy 2 najpierw FAIL, potem PASS — 952d1cb
- [x] 2.2 Bramka typecheck, lint i test — 952d1cb

#### Manual

- [x] 2.3 Prawdziwy model nie widzi e-maila ani telefonu — reviews/manual-checks.md

### Phase 3: Limit żądań

#### Automated

- [x] 3.1 Testy fazy 3 najpierw FAIL, potem PASS — 4c5a6c6
- [x] 3.2 Bramka typecheck, lint i test — 4c5a6c6
- [x] 3.3 Integracja z Postgresem — 4c5a6c6

#### Manual

- [x] 3.4 curl: 429 z Retry-After na Postgresie — reviews/manual-checks.md

### Phase 4: Model zagrożeń i dokumenty

#### Automated

- [x] 4.1 Ścieżki zabezpieczeń w THREAT-MODEL istnieją — 715607e
- [x] 4.2 Bramka typecheck, lint i test — 715607e

#### Manual

- [x] 4.3 Przegląd THREAT-MODEL względem kodu — reviews/manual-checks.md
