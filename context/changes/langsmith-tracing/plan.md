# Śledzenie biegów agenta w LangSmith (S-08) — plan implementacji

## Overview

Każdy bieg agenta obsługi (`askSupportAgent`) trafia do LangSmith przez własny `Client` z anonymizerem, który maskuje PII i sekrety w wejściach, wyjściach, metadanych i błędach. Metadane biegu niosą `requestId`, `tenantId` i `userIdHash`, więc bieg w LangSmith łączy się z logiem żądania. Handler callbacków tworzony na każde żądanie liczy koszt każdego wywołania modelu. Koszt trafia do logu także wtedy, gdy bieg kończy się `RUN_LIMIT_EXCEEDED` albo `RUN_TIMEOUT`. `ToolErrorSanitizer` nadal pokazuje modelowi stały tekst, ale loguje oryginalny błąd po redakcji, z `requestId`.

To wycinek S-08 `langsmith-tracing` z `context/foundation/roadmap.md:161-172`. Bierze zadanie 1.2 (z poprawką), część `requestId` z zadania 10.7, poprawkę F2 z przeglądu S-02 (koszt nieudanych biegów) i F1 (logowanie oryginalnych błędów narzędzi). Badanie: `context/changes/langsmith-tracing/research.md`.

## Current State Analysis

- `askSupportAgent` woła `agent.invoke(..., { signal, recursionLimit, context })` bez `callbacks`, `metadata`, `runName` i `tags` (`src/agents/support/ask.ts:41-48`). `requestId` służy tylko do logów `UsageRecorder`.
- Koszt liczy się z `state.messages` po udanym `invoke` (`ask.ts:50-67`, `modelReplies` w `ask.ts:76-86`). Bieg, który rzuca, nie zostawia kosztu w logu. `ChatService` loguje `chat reply` tylko po sukcesie (`src/api/chat/chat.service.ts:25-36`).
- `ToolErrorSanitizer` łapie błąd i zwraca stały `ToolMessage`, bez logowania (`src/middleware/tool-error-sanitizer.ts:24-37`). Middleware nie ma dostępu do loggera.
- `Core` nie ma `tracing`; `close()` ma tylko komentarz o `tracing.flush()` (`src/composition.ts:32-43,112-113`). Logger rdzenia istnieje (`composition.ts:90`).
- Zmienne `LANGSMITH_*` i `REDACTION_HMAC_SECRET` są w env i walidowane (`src/config/env.ts:72-77,125-130`), ale nic w `src/` ich nie czyta.
- `ToolContextSchema` ma `tenantId` i `userIdHash` (`src/tools/tool-context.ts:4-7`). `ChatService` podaje `demoToolContext(env.DEMO_TENANT_ID)` (`chat.service.ts:21`). Test używa `TEST_CONTEXT` z `tests/support/test-identity.ts`.
- `src/observability/` ma `logger.ts`, `model-prices.ts`, `model-usage.ts`. Nie ma `redact.ts` ani `langsmith.ts`.

## Desired End State

- `LANGSMITH_TRACING=true` z kluczem: `POST /v1/chat` tworzy w projekcie `LANGSMITH_PROJECT` bieg `support-agent` z tagiem `agent:support` i metadanymi `{ requestId, tenantId, userIdHash }`. `requestId` jest ten sam co w nagłówku `x-request-id` i w logu `chat reply`. E-mail i klucz API z wiadomości są w trace'u zamaskowane (`[EMAIL]`, `[SECRET_DETECTED]`).
- `LANGSMITH_TRACING=false`: `core.tracing.callbacks` jest puste, żaden trace nie wychodzi, zachowanie API bez zmian.
- Bieg zakończony `RUN_LIMIT_EXCEEDED` albo `RUN_TIMEOUT` zostawia log `chat run failed` z `requestId`, `code`, `usage`, `costUsd` i `modelCalls` z wywołań modelu, które skończyły się przed przerwaniem.
- Wywołanie modelu, które skończy się po odrzuceniu `invoke`, zostawia log `late model usage` z `requestId`, `usage` i `costUsd`.
- Błąd narzędzia (wykonania albo argumentów) zostawia log `tool error` na `warn` z `requestId`, `toolName`, `name`, `code?` i zredagowanym `message` (do 500 znaków); stack tylko na `debug`. Model nadal widzi `TOOL_ERROR: ...`.
- `close()` czeka na wysłanie trace'ów (`client.awaitPendingTraceBatches()`).
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona.

### Key Discoveries:

- **Jawne `hideInputs: false` wyłącza anonymizer.** `Client` liczy `config.hideInputs ?? config.anonymizer ?? env` (`node_modules/langsmith/lib/client.js:952-957`), a `processInputs` przy `false` zwraca dane bez zmian (`client.js:1296-1299`). Plan zadania 1.2 przekazuje `hideInputs: env.LANGSMITH_HIDE_INPUTS` (domyślnie `false`), więc wysyłałby wejścia i wyjścia bez maskowania. Poprawka: `true`, gdy flaga jest włączona, w przeciwnym razie pole pominięte.
- **Błąd biegu przechodzi tylko przez `anonymizer`** (`processError`, `client.js:1344-1349`), nie przez `hideInputs`/`hideOutputs`.
- **`handleToolError` odpala przed `catch` middleware** (`node_modules/@langchain/core/dist/tools/index.js:144-146`, `langchain/dist/agents/nodes/ToolNode.js:209-262,282-288`). Surowy tekst błędu narzędzia trafia więc do trace'u; maskuje go tylko anonymizer.
- **Błędne argumenty nie mają `handleToolStart` ani `handleToolError`** (`tools/index.js:104-121`). Widzi je tylko `catch` w `wrapToolCall` jako `ToolInvocationError`.
- **Metadane mają tylko hooki startowe** (`handleChatModelStart`, `handleToolStart`, `handleChainStart`). Hooki końca i błędu dostają `runId` bez metadanych (`@langchain/core/dist/callbacks/base.d.ts:45-125`).
- **Przerwanie sygnałem:** `invoke` odrzuca od razu; model, który ignoruje sygnał, odpala `handleLLMEnd` z pełnym użyciem po odrzuceniu (próba z badania).
- **Domyślny tracer:** przy `LANGSMITH_TRACING=true` core dokłada `LangChainTracer` z klientem-singletonem bez anonymizera do każdego wywołania, które nie ma handlera o nazwie `langchain_tracer` (`@langchain/core/dist/callbacks/manager.js:534-538`).
- **`createAnonymizer` ma domyślne `maxDepth: 10`** (`langsmith/lib/anonymizer/index.js:7`). `DEFAULT_SECRET_RULES` i `createAnonymizer` są publiczne w `langsmith/anonymizer` (`anonymizer/index.d.ts:13-39`).
- **`Client` importuj z `"langsmith"`**, nie z `"langsmith/client"`: ta ścieżka w 0.12.0 to wygenerowana klasa REST (`node_modules/langsmith/client.js:670`).
- **`Client.processInputs` jest `private` w `.d.ts`** (`langsmith/lib/client.d.ts:689`). Test logiki ukrywania idzie przez czystą funkcję opcji klienta, nie przez klienta.
- **`awaitAllCallbacks()` czeka tylko na klienta-singleton** (`@langchain/core/dist/singletons/callbacks.js:44-47`). Własny klient wymaga `client.awaitPendingTraceBatches()`.

## What We're NOT Doing

- `conversationId`, `thread_id` i checkpointer w konfiguracji biegu: S-03 i S-04. `buildSupportRunConfig` dostaje je, gdy powstanie rozmowa.
- Tożsamość z klucza API i prawdziwy `userIdHash` z `hmacId`: S-09. Do tego czasu metadane niosą `DEMO_USER_ID_HASH`. `hmacId` powstaje teraz (zadanie 1.2), ale nikt go jeszcze nie woła.
- Konfiguracja biegu triage i ewaluacji z zadania 10.7: grafy i ewaluacje jeszcze nie istnieją. Unikalne nazwy narzędzi z 10.7: poza zakresem.
- Prometheus i `MetricsCallbackHandler` (11.3), dzienne zużycie w bazie (11.11), feedback i retencja trace'ów (11.16, 11.17, T7).
- Zmiana nazwy `LANGSMITH_TRACING` albo wyłączanie domyślnego tracera przez `process.env`. Zostaje reguła i test (decyzja planu).
- Ukrywanie wszystkich błędów biegów w trace'ach. Anonymizer nie zna typu biegu, więc zastąpiłby też błędy modelu.
- Ochrona skryptów (`scripts/model-check.ts`) przed domyślnym tracerem: tylko wpis w `zasady.md`.
- Liczenie kosztu po stronie LangSmith (`*_cost` w `usage_metadata`). LangSmith liczy go z `ls_model_name` na serwerze.

## Implementation Approach

Od dołu do góry, każda faza z testami Vitest pisanymi najpierw jako FAIL (`docs/plan-implementacji/zasady.md`). Najpierw czyste funkcje redakcji i opcje klienta LangSmith, potem `Core.tracing`. Potem konfiguracja biegu z `requestId`, sprawdzona handlerem nagrywającym na `fakeModel()`. Potem handler kosztu, który zastępuje liczenie z wiadomości. Na końcu hak błędów narzędzi i dokumentacja. Kod zostaje w rdzeniu (`src/observability/`, `src/agents/`, `src/middleware/`); `src/api/` tylko przekazuje `requestId` i loguje. Testy jednostkowe nie łączą się z LangSmith.

## Critical Implementation Details

- **Kolejność opcji `Client`.** `hideInputs` i `hideOutputs` przekazuj tylko jako `true`. Każda inna wartość (`false`) wyłącza anonymizer dla tego pola. Test fazy 1 pilnuje tego na czystej funkcji `traceClientOptions`.
- **Handler kosztu czeka na siebie.** `RunUsageCollector` woła `super({ _awaitHandler: true })`. Bez tego callbacki idą do kolejki w tle (`@langchain/core/dist/callbacks/base.js:65`) i suma po `invoke` może być niepełna.
- **Zamknięcie tury.** Po zwróceniu albo odrzuceniu `invoke` `askSupportAgent` woła `collector.close()`. Każde `handleLLMEnd` po `close()` loguje `late model usage` i nie zmienia już zwróconej sumy.

## Faza 1: Redakcja i klient LangSmith

### Overview

Czyste funkcje redakcji, opcje klienta LangSmith z poprawką `hideInputs`, `createTracing` i `Core.tracing` z `flush` w `close()`.

### Changes Required:

#### 1. Redakcja

**File**: `src/observability/redact.ts`

**Intent**: Jedno miejsce maskowania tekstu dla trace'ów i logów: PII z zadania 1.2 plus reguły sekretów z `langsmith/anonymizer`. Dodatkowo `hmacId` z zadania 1.2 i opis błędu do logu.

**Contract**:
- `redactText(text: string): string`: najpierw `DEFAULT_SECRET_RULES` (`[SECRET_DETECTED]`), potem w kolejności z zadania 1.2: e-mail `[EMAIL]`, IBAN PL `[IBAN]`, karta `[CARD]`, telefon `[PHONE]` (regexy z `etap-01-modele-obserwowalnosc-kompozycja.md:46-49`).
- `hmacId(value: string, secret: string): string` zwraca `"h_" + HMAC-SHA256(value).hex.slice(0, 32)`.
- `describeErrorForLog(error: unknown): { name: string; code?: string; status?: number; message: string; stack?: string }`, gdzie `message` to `redactText` z treści błędu, ucięte do 500 znaków; `stack` zredagowany (logowany tylko na `debug`).

#### 2. Klient LangSmith i `createTracing`

**File**: `src/observability/langsmith.ts`

**Intent**: Budowa klienta i tracera z env, z anonymizerem na każdym polu.

**Contract**:
- `anonymizeTraceValues = createAnonymizer((value) => redactText(value), { maxDepth: 24 })`.
- `traceClientOptions(env): ClientConfig`: `{ apiKey, anonymizer: anonymizeTraceValues }` plus `hideInputs: true` tylko przy `LANGSMITH_HIDE_INPUTS`, `hideOutputs: true` tylko przy `LANGSMITH_HIDE_OUTPUTS`. Przy fladze `false` pola nie ma.
- `interface Tracing { client: Client | null; callbacks: BaseCallbackHandler[]; flush(): Promise<void> }`.
- `createTracing(env: Pick<Env, "LANGSMITH_TRACING" | "LANGSMITH_API_KEY" | "LANGSMITH_PROJECT" | "LANGSMITH_HIDE_INPUTS" | "LANGSMITH_HIDE_OUTPUTS">): Tracing`. Wyłączone: `{ client: null, callbacks: [], flush: async () => {} }`. Włączone: `new Client(traceClientOptions(env))` (import z `"langsmith"`), `callbacks: [new LangChainTracer({ client, projectName })]`, `flush` = `client.awaitPendingTraceBatches()`.

#### 3. Rdzeń

**File**: `src/composition.ts`

**Intent**: `Core` niesie `tracing`; `close()` najpierw czeka na trace'y.

**Contract**: `Core.tracing: Tracing`; `CoreOverrides.tracing?: Tracing` (testy podstawiają tracer nagrywający). `createCore` buduje `tracing` po modelach i embeddingach (komentarz `composition.ts:91-92`). `close()` woła `await tracing.flush()` przed logiem `core closed`; idempotentność bez zmian.

#### 4. Testy

**File**: `tests/unit/observability/redact.test.ts`, `tests/unit/observability/langsmith.test.ts`, `tests/unit/composition.test.ts` (nowy albo istniejący test rdzenia)

**Intent**: Testy z zadania 1.2 (PII, IBAN przed kartą, `hmacId`, zagnieżdżone wartości, brak callbacków przy wyłączonym tracingu) plus nowe przypadki.

**Contract**: przypadki:
- „redacts an API key in text” (`sk-...` albo `lsv2_...` daje `[SECRET_DETECTED]`);
- „anonymizes strings nested deeper than 10 levels” (ładunek `messages[0].kwargs.content[0].text` zagnieżdżony głębiej niż 10);
- „does not set hideInputs or hideOutputs when the flags are false” (`traceClientOptions` nie ma tych kluczy, ma `anonymizer`);
- „sets hideInputs and hideOutputs to true when the flags are true”;
- „builds a LangChainTracer named langchain_tracer when tracing is on”;
- „describeErrorForLog keeps name and code, redacts and truncates the message”;
- „close flushes tracing once”.

### Success Criteria:

#### Automated Verification:

- Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/observability tests/unit/composition.test.ts`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 2: Konfiguracja biegu z `requestId`

### Overview

Bieg agenta dostaje `runName`, `tags`, `metadata` z `requestId` i `callbacks` rdzenia. `requestId` trafia też do kontekstu narzędzi, żeby middleware mogło go zalogować w fazie 4.

### Changes Required:

#### 1. Kontekst narzędzi

**File**: `src/tools/tool-context.ts`, `tests/support/test-identity.ts`

**Intent**: Kontekst biegu niesie `requestId`.

**Contract**: `ToolContextSchema` dostaje `requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)`. To ten sam wzorzec co `REQUEST_ID_PATTERN` (`src/api/common/request-id.ts:4`); `randomUUID()` mu odpowiada. Przenieś wzorzec do rdzenia (np. `src/observability/request-id.ts`) i użyj go w obu miejscach. `demoToolContext(tenantId: string, requestId: string)`. `TEST_CONTEXT` dostaje stały `requestId`.

#### 2. Konfiguracja biegu

**File**: `src/agents/support/run-config.ts`

**Intent**: Jedno miejsce składania konfiguracji biegu agenta obsługi, wg `etap-05-agent.md:281-283` i zadania 10.7, bez `thread_id` i `conversationId`.

**Contract**: `buildSupportRunConfig(input: { context: ToolContext; signal: AbortSignal; recursionLimit: number; callbacks: BaseCallbackHandler[] })` zwraca `{ context, signal, recursionLimit, callbacks, runName: "support-agent", tags: ["agent:support", \`tenant:${tenantId}\`], metadata: { requestId, tenantId, userIdHash } }`. `requestId`, `tenantId` i `userIdHash` pochodzą z `context`. W metadanych nie ma kluczy `ls_*`, `langgraph_*` ani `usage_metadata`.

#### 3. Podpięcie

**File**: `src/agents/support/ask.ts`, `src/api/chat/chat.service.ts`

**Intent**: `askSupportAgent` woła `invoke` z `buildSupportRunConfig`. Callbacki to `deps.callbacks` (z `core.tracing.callbacks`), a w fazie 3 także handler kosztu. `ChatService` podaje `demoToolContext(env.DEMO_TENANT_ID, requestId)` i `tracing.callbacks`.

**Contract**: `AskSupportAgentDeps` dostaje `callbacks: BaseCallbackHandler[]`. `AskSupportAgentOptions.requestId` znika: `requestId` pochodzi z `context`.

#### 4. Testy

**File**: `tests/unit/agents/run-config.test.ts`, `tests/unit/agents/ask.test.ts`, `tests/unit/api/chat.test.ts`, `tests/unit/tools/get-ticket.test.ts`

**Intent**: Konfiguracja ma poprawne pola; metadane naprawdę dochodzą do callbacków modelu i narzędzia; trasa HTTP przekazuje `req.id`.

**Contract**: przypadki:
- „puts requestId, tenantId and userIdHash into support run metadata”;
- „always includes the given callbacks” (reguła zamiast wyłączania domyślnego tracera);
- „passes requestId to the model and tool callbacks” (handler nagrywający `handleChatModelStart` i `handleToolStart`, `fakeModel()` z wywołaniem `get_ticket`);
- „rejects a context without requestId” (sanitizer daje `INTERNAL`);
- w `chat.test.ts`: „passes the x-request-id of the request into the run metadata” (rdzeń z `overrides.tracing` z handlerem nagrywającym).

### Success Criteria:

#### Automated Verification:

- Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/agents tests/unit/api/chat.test.ts tests/unit/tools`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 3: Koszt każdego wywołania modelu

### Overview

Handler na żądanie liczy użycie i koszt z `handleLLMEnd`. Zastępuje `modelReplies` i działa także w biegach, które rzucają.

### Changes Required:

#### 1. Handler kosztu

**File**: `src/observability/run-usage.ts`

**Intent**: Suma użycia i kosztu jednej tury z callbacków, także przy przerwanym biegu; spóźnione wywołania logowane osobno.

**Contract**:
- `class RunUsageCollector extends BaseCallbackHandler`, `name = "run_usage_collector"`, `super({ _awaitHandler: true })`.
- Konstruktor: `{ usage: UsageRecorder; spec: string; requestId: string; logger: Logger }`.
- `handleLLMEnd(output, runId)`: bierze `output.generations[0][0].message` (typ `ModelReply` z `model-usage.ts:11`), woła `usage.record(spec, message, requestId)` i dodaje do sumy. Po `close()` zamiast tego loguje `late model usage` z `{ requestId, model: spec, usage, costUsd }`.
- `handleLLMError`: liczy wywołanie bez użycia (`modelCalls` +1, `costUsd` staje się `null`), tylko przed `close()`.
- `close(): RunTotals`, gdzie `RunTotals = { usage: ModelUsage | null; costUsd: number | null; modelCalls: number }`. Zasady sumy jak dziś (`ask.ts:52-66`): `usage` `null`, gdy żadne wywołanie go nie podało; `costUsd` `null`, gdy któreś nie ma kosztu albo nie było wywołań.

#### 2. Tura agenta

**File**: `src/agents/support/ask.ts`

**Intent**: Tura tworzy `RunUsageCollector`, dokłada go do callbacków i bierze sumę z niego. Przy błędzie loguje koszt przed rzuceniem.

**Contract**:
- `AskSupportAgentDeps` dostaje `logger: Logger`.
- `modelReplies` i `addUsage` znikają (`addUsage` przenosi się do `run-usage.ts`).
- Przy odrzuceniu: `collector.close()`, log `chat run failed` na `warn` z `{ requestId, model, code, usage, costUsd, modelCalls }`, gdzie `code` pochodzi z `toAppError(runTimeoutError(...))`. Potem rzuca ten sam błąd co dziś.
- `SupportTurn` bez zmian kształtu.

#### 3. Rdzeń i serwis

**File**: `src/api/chat/chat.service.ts`

**Intent**: Serwis podaje `logger` do `askSupportAgent`; log `chat reply` bez zmian pól.

**Contract**: bez zmian w `ChatResponse` ani w polach logu `chat reply`.

#### 4. Testy

**File**: `tests/unit/observability/run-usage.test.ts`, `tests/unit/agents/ask.test.ts`

**Intent**: Istniejące testy kosztu z `ask.test.ts` przechodzą bez zmian oczekiwań (ta sama suma z callbacków co z wiadomości, z ustaleniem 56). Nowe przypadki pokrywają biegi przerwane.

**Contract**: przypadki:
- „does not count the toolStrategy closing message” (istniejący test `support_answer` daje tę samą liczbę `modelCalls`);
- „logs cost of the calls made before RUN_LIMIT_EXCEEDED” (`recursionLimit` mały, `fakeModel` z `usage_metadata`, log `chat run failed` z sumą);
- „logs cost of the calls made before RUN_TIMEOUT” (model wolny, który respektuje sygnał, na drugim wywołaniu);
- „logs late model usage when a model call ends after the run timed out” (model ignoruje sygnał: najpierw `RUN_TIMEOUT`, potem log `late model usage`; test czeka na `handleLLMEnd` przez obietnicę w modelu);
- „counts a model error as a call without cost”.

### Success Criteria:

#### Automated Verification:

- Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/observability/run-usage.test.ts tests/unit/agents/ask.test.ts`
- Istniejące testy kosztu w `tests/unit/agents/ask.test.ts` i `tests/unit/api/chat.test.ts` przechodzą bez zmiany oczekiwanych sum: `npx vitest run tests/unit/agents/ask.test.ts tests/unit/api/chat.test.ts`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 4: Oryginalne błędy narzędzi

### Overview

`ToolErrorSanitizer` dostaje hak, który loguje oryginalny błąd po redakcji. Model nadal widzi stały tekst.

### Changes Required:

#### 1. Hak w sanitizerze

**File**: `src/middleware/tool-error-sanitizer.ts`, `src/middleware/stack.ts`

**Intent**: Każdy błąd narzędzia złapany w `catch` (wykonania i `ToolInvocationError`) trafia do haka z `requestId` z kontekstu.

**Contract**:
- `toolErrorSanitizerMiddleware(deps?: { onToolError?: (error: unknown, info: { toolName: string; requestId: string; invalidArguments: boolean }) => void })`.
- Hak woła się tylko w gałęzi, która zwraca `TOOL_ERROR`; nie dla błędów sterowania LangGraph ani po przerwaniu biegu (`tool-error-sanitizer.ts:27`).
- Wyjątek z haka nie zmienia odpowiedzi dla modelu (łapany i pomijany).
- `createSupportMiddlewareStack` przyjmuje `onToolError` i przekazuje go dalej.

#### 2. Logger z rdzenia

**File**: `src/agents/support/support.agent.ts`, `src/composition.ts`, `src/observability/redact.ts`

**Intent**: Rdzeń wstrzykuje hak, który loguje błąd.

**Contract**:
- `SupportAgentDeps.onToolError?` przechodzi do stosu.
- `createCore` podaje hak, który loguje `tool error` na `warn` z `{ requestId, toolName, invalidArguments, ...describeErrorForLog(error) bez stack }`, a `stack` osobnym logiem na `debug`.

#### 3. Testy

**File**: `tests/unit/middleware/tool-error-sanitizer.test.ts`, `tests/unit/agents/ask.test.ts` albo `tests/unit/api/chat.test.ts`

**Intent**: Hak dostaje oba rodzaje błędów z `requestId`; log nie ma sekretów; model widzi stały tekst.

**Contract**: przypadki:
- „reports an error thrown inside the tool with requestId”;
- „reports invalid arguments with invalidArguments true”;
- „does not report LangGraph control-flow errors or errors after abort”;
- „keeps the fixed text for the model when the hook throws”;
- „logs tool error with a redacted message and without the stack at warn” (narzędzie rzuca `Error("db password=... at /srv/app")` z kluczem; log nie zawiera klucza; `[SECRET_DETECTED]` jest w treści).

### Success Criteria:

#### Automated Verification:

- Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/middleware tests/unit/agents tests/unit/api/chat.test.ts`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 5: Dokumentacja i sprawdzenie na żywo

### Overview

Ustalenia z badania trafiają do dokumentów planu; ręczny bieg z prawdziwym LangSmith potwierdza maskowanie i powiązanie z logiem.

### Changes Required:

#### 1. Ustalenia

**File**: `docs/plan-implementacji/ustalenia.md`

**Intent**: Nowe ustalenia (numery od 57), każde z kotwicą w `node_modules`.

**Contract**: osobne wpisy:
- jawne `hideInputs: false` wyłącza anonymizer;
- `processError` przechodzi tylko przez anonymizer;
- `handleToolError` odpala przed `wrapToolCall`; błędne argumenty bez biegu narzędzia;
- metadane tylko w hookach startowych;
- spóźnione `handleLLMEnd` po przerwaniu;
- `maxDepth: 10` w `createAnonymizer`;
- `langsmith/client` to klasa REST w 0.12.0;
- `awaitAllCallbacks` czeka tylko na singleton.

#### 2. Plan i zasady

**File**: `docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md`, `docs/plan-implementacji/zasady.md`, `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`

**Intent**: Zadanie 1.2 opisuje stan po S-08; reguła o domyślnym tracerze jest zapisana.

**Contract**:
- Zadanie 1.2: `traceClientOptions` zamiast `hideInputs: env.*`, `maxDepth: 24`, reguły sekretów, odnośnik do nowych ustaleń.
- `zasady.md` (konfiguracja wywołań, l.13-21): wywołanie modelu albo agenta bez `core.tracing.callbacks` przy `LANGSMITH_TRACING=true` wysyła trace przez domyślny tracer bez anonymizera; skrypty to ograniczenie.
- Zadanie 11.27: `describeErrorForLog` istnieje od S-08 i loguje zredagowany `message`.

#### 3. Env i README

**File**: `.env.example`

**Intent**: Komentarz przy `LANGSMITH_HIDE_*` mówi, że anonymizer działa zawsze, a flagi ukrywają całe pola.

**Contract**: tylko komentarze.

### Success Criteria:

#### Automated Verification:

- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Z `LANGSMITH_TRACING=true` i kluczem: `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -H 'x-request-id: req_manual_0001' -d '{"message":"Status T-1001? Pisz na jan@example.com"}'` daje w LangSmith bieg `support-agent` z `metadata.requestId = req_manual_0001`, a e-mail w trace'u to `[EMAIL]`. Wynik w tym planie.
- Ten sam `requestId` jest w logu `chat reply`.
- Z `LANGSMITH_HIDE_INPUTS=true` wejścia biegu w LangSmith są puste.
- Po zatrzymaniu aplikacji (SIGTERM) ostatni bieg jest w LangSmith (flush w `close()`).

---

## Testing Strategy

### Unit Tests:

- Redakcja: PII, sekrety, kolejność IBAN przed kartą, głębokie zagnieżdżenie, ucinanie do 500 znaków.
- Opcje klienta: `hideInputs`/`hideOutputs` tylko jako `true`; anonymizer zawsze.
- Konfiguracja biegu i przepływ metadanych do callbacków na `fakeModel()`.
- Koszt: równość z dotychczasową sumą w udanym biegu; biegi przerwane limitem i czasem; spóźnione wywołanie.
- Błędy narzędzi: oba rodzaje, wyjątki sterowania, wyjątek z haka, brak sekretów w logu.

### Integration Tests:

- Brak: zmiana nie dotyka Postgresa. Wywołanie HTTP pokrywa `tests/unit/api/chat.test.ts`.

### Manual Testing Steps:

1. Uruchom aplikację z `LANGSMITH_TRACING=true`, wyślij żądanie z `x-request-id` i e-mailem w treści.
2. Znajdź bieg w LangSmith po `metadata.requestId`; sprawdź maskowanie i tagi.
3. Powtórz z `LANGSMITH_HIDE_INPUTS=true`.
4. Zatrzymaj aplikację zaraz po żądaniu i sprawdź, że bieg dotarł.

## Performance Considerations

Anonymizer klonuje każdy ładunek przez JSON i przechodzi regexami po stringach. Działa w tle wysyłki trace'ów, nie na ścieżce odpowiedzi. `RunUsageCollector` z `_awaitHandler: true` dodaje synchroniczną pracę na koniec wywołania modelu: jedno `record` i dodawanie.

## Migration Notes

`demoToolContext` i `ToolContextSchema` zmieniają sygnaturę; jedynymi wywołującymi są `ChatService` i testy. `LANGSMITH_TRACING=false` (domyślnie) nie zmienia zachowania API.

## References

- Badanie: `context/changes/langsmith-tracing/research.md`
- Roadmapa: `context/foundation/roadmap.md:161-172`
- Zadanie 1.2 i 1.3: `docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md:37-108`
- Zadanie 10.7: `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md:370-419`
- Konfiguracja wywołań: `docs/plan-implementacji/zasady.md:13-21`
- F1 i F2: `context/archive/2026-12-05-agent-ticket-lookup/reviews/impl-review.md:43-62`
- Ustalenie 16: `docs/plan-implementacji/ustalenia.md:24`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Redakcja i klient LangSmith

#### Automated

- [x] 1.1 Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/observability tests/unit/composition.test.ts` — eda102f
- [x] 1.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — eda102f

### Phase 2: Konfiguracja biegu z requestId

#### Automated

- [x] 2.1 Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/agents tests/unit/api/chat.test.ts tests/unit/tools` — 87331db
- [x] 2.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 87331db

### Phase 3: Koszt każdego wywołania modelu

#### Automated

- [x] 3.1 Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/observability/run-usage.test.ts tests/unit/agents/ask.test.ts` — 6c46bbe
- [x] 3.2 Istniejące testy kosztu w `tests/unit/agents/ask.test.ts` i `tests/unit/api/chat.test.ts` przechodzą bez zmiany oczekiwanych sum — 6c46bbe
- [x] 3.3 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 6c46bbe

### Phase 4: Oryginalne błędy narzędzi

#### Automated

- [x] 4.1 Nowe testy fazy najpierw nie przechodzą, potem przechodzą: `npx vitest run tests/unit/middleware tests/unit/agents tests/unit/api/chat.test.ts` — 01e3010
- [x] 4.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 01e3010

### Phase 5: Dokumentacja i sprawdzenie na żywo

#### Automated

- [x] 5.1 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — e8ea7e6

#### Manual

- [ ] 5.2 Bieg `support-agent` w LangSmith ma `metadata.requestId` z nagłówka i zamaskowany e-mail
- [ ] 5.3 Ten sam `requestId` jest w logu `chat reply`
- [ ] 5.4 Z `LANGSMITH_HIDE_INPUTS=true` wejścia biegu w LangSmith są puste
- [ ] 5.5 Po zatrzymaniu aplikacji ostatni bieg jest w LangSmith
