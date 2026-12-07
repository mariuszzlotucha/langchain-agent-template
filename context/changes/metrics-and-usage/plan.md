# Metryki modelu w `/metrics` i zdarzenie `usage` w strumieniu rozmowy — plan implementacji

## Overview

Wycinek S-22 roadmapy (zadania 11.3 i 11.12). Zespół czyta `GET /metrics` w formacie Prometheus: opóźnienie, tokeny, koszt i błędy wywołań modelu z etykietami `provider` i `model`, czas i wynik tur agenta, retrieval, poprawność structured output i odsetek odpowiedzi bez eskalacji. Pracownik dostaje zużycie tokenów tury: zdarzenie SSE `usage` w rozmowie oraz pole `usage` w odpowiedzi JSON zatwierdzenia i `/v1/chat`. Narzędzie wyszukiwania dostaje limit kontekstu RAG w tokenach. Metryki nie mają etykiet z danymi tenanta.

## Current State Analysis

Specyfikacja zadań 11.3 i 11.12 (`docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:290-418`, `:994-1051`) powstała 2026-11-27. Kod od tego czasu się zmienił:

- **Koszt i zużycie już są liczone.** `src/observability/model-prices.ts` ma `ModelPriceTable` z kluczami w postaci pełnego specu `<provider>:<model>` i `estimateCostUsd`. `createUsageRecorder` (`src/observability/model-usage.ts`) wycenia jedną odpowiedź. `RunUsageCollector` (`src/observability/run-usage.ts:53`) jest tworzony raz na turę w czterech miejscach: `src/agents/support/ask.ts:55`, `src/agents/support/stream.ts:55`, `src/api/conversations/approvals.service.ts:179` i `src/api/tickets/triage.service.ts:155`. Rozpoznaje model zapasowy po `ls_model_name` (ustalenie 91) i liczy nieudane wywołania (ustalenie 93).
- **Brak metryk.** Nie ma `prom-client`, portu `Metrics`, trasy `/metrics` ani middleware HTTP. `configureApp` (`src/api/configure-app.ts:6-11`) ustawia `setGlobalPrefix("v1")` bez `exclude`.
- **Uwierzytelnianie.** `ApiKeyIdentityGuard` (`src/api/common/auth/api-key-identity.guard.ts:22,56-61`) porównuje SHA-256 klucza przez `timingSafeEqual`. `@Public()` pomija guard.
- **Rozbieżności ze specyfikacją:**
  - nie ma `createTestCore` ani `tests/support/test-core.ts`; testy API używają `startTestApp({ env, core: CoreOverrides })` (`tests/support/http-app.ts:23`), a testy API leżą w `tests/unit/api/`;
  - nie ma `src/middleware/guardrails.ts` ani guardu wejścia, więc `GUARD_MESSAGE_NAMES` odpada;
  - nie ma `SUPPORT_LIMITS.trimMaxTokens` ani middleware trim/summarization (`src/middleware/stack.ts:34-40`), więc budżet kontekstu dla `contextUsedPercent` nie ma źródła;
  - ponowienie structured output robi `structuredAnswerRetryMiddleware`: nieudana próba to `ToolMessage` z `name: "support_answer"` i `status: "error"` (`src/middleware/structured-answer-retry.ts:41-47`), a nie kształt z ustalenia 33.
- **SSE.** Unia `SseEvent` jest w `src/api/common/sse/sse-event.ts:20-29`. `mapStreamChunk` (`src/api/conversations/stream-events.ts:26`) daje `token`, `retry`, `progress`, `tool_call`, `tool_result` i `approval_required`; `final`, `error` i `done` wysyła `ConversationsService.streamMessage` (`src/api/conversations/conversations.service.ts:118-135`). `approval_required` idzie w trakcie strumienia, z aktualizacji `__interrupt__`.
- **Narzędzie wyszukiwania** (`src/tools/search-knowledge-base.tool.ts:33`) ma tylko `deps.retriever`, numeruje źródła z `sourceIdOffset` i formatuje przez `formatDocumentsForModel` (`src/tools/format-documents.ts:28`).
- **`fakeModel` nie ustawia `usage_metadata`.** Testy zużycia dokładają je ręcznie (`tests/unit/api/chat.test.ts:22-27`).

## Desired End State

- `GET /metrics` (poza `v1`) z `authorization: Bearer $METRICS_TOKEN` zwraca 200 z tekstem Prometheus. Bez `METRICS_TOKEN` zwraca 404, ze złym tokenem 401.
- Po pytaniu do agenta `/metrics` zawiera `llm_tokens_total{provider="openai",model="gpt-4.1-mini-2025-04-14",kind="input"}`, `llm_call_duration_seconds`, `llm_cost_usd_total`, `agent_turn_duration_seconds{agent="support",outcome="final"}`, `retrieval_total`, `structured_output_total` i `agent_answers_total`. Żadna etykieta nie zawiera `tenantId`, `userIdHash`, `conversationId`, `threadId` ani `ticketId`.
- Strumień rozmowy ma zdarzenie `usage` przed `final` (po `approval_required` przy przerwaniu). Odpowiedzi `POST /v1/chat` i `POST /v1/conversations/:id/approvals/:interruptId` mają pole `usage`.
- Narzędzie wyszukiwania oddaje modelowi najwyżej `RETRIEVAL_MAX_CONTEXT_TOKENS` szacowanych tokenów fragmentów.
- Bramka `npm run typecheck && npm run lint && npm test && npm run test:integration` jest zielona.

### Key Discoveries:

- `ls_provider` i `ls_model_name` ustawiają wszystkie trzy modele dostawców (`@langchain/openai` `dist/chat_models/base.js:180-181`, `@langchain/anthropic` `dist/chat_models.js:722-723`, `@langchain/openrouter` `dist/chat_models/index.js:254-255`). Etykiety bierzemy jednak ze specu, który collector już rozwiązuje (`run-usage.ts:96-117`), bo jest ograniczony do wartości z env.
- `handleChatModelStart` dostaje faktyczne wiadomości wejściowe wywołania (`BaseMessage[][]`). Collector policzy z nich `estimatedInput` ostatniego wywołania także w strumieniu, gdzie `stream.ts:77-93` nie ma historii z checkpointu.
- Hooki końca nie dostają metadanych (ustalenie 60). Collector zna `requestId` i spec z konstruktora i trzyma stan startu pod `runId`.
- `buildStartupSummary` (`src/config/startup-summary.ts`) iteruje `envSchema.shape`, więc nowe zmienne trafiają do podsumowania same. `METRICS_TOKEN` trzeba dopisać do `SECRET_KEYS`.
- Reguły architektury: `ARCHITECTURE_RULES` w `tests/support/import-graph.ts:15-43`, format `{ files, forbiddenImport, reason }`.

## What We're NOT Doing

- Globalny `MetricsCallbackHandler` w `tracing.callbacks` z zadania 11.3. Metryki wywołań modelu wysyła `RunUsageCollector` (decyzja planu). Skutek: model wywołany wewnątrz narzędzia dostaje etykietę specu głównego, tak jak dziś koszt.
- `GUARD_MESSAGE_NAMES` i pole `name: "input_guardrail"`: guardu wejścia nie ma w kodzie.
- Middleware trim albo summarization. `CONTEXT_BUDGET_TOKENS` jest tylko mianownikiem `contextUsedPercent`; nic go nie egzekwuje.
- `usage` dla triage. Triage dostaje tylko metrykę `agent_turn`.
- Koszt w USD w zdarzeniu `usage` dla pracownika. Koszt jest w logach i w `/metrics`.
- Dashboard, alerty i runbook (S-24), etykieta flag rolloutu (11.6), metryki breakera (11.10) i budżetów (11.11).

## Implementation Approach

Port `Metrics` z jedną metodą `record(event)` i opcjonalnym `render()`. Adapter `PrometheusMetrics` ma własny `Registry`. Rdzeń wystawia port w `CorePorts.metrics`, a testy podmieniają go przez `CoreOverrides.metrics` na `RecordingMetrics`. Źródła zdarzeń:

- `RunUsageCollector` → `model_call` (każde wywołanie, także spóźnione po `close()`);
- serwisy tur → `agent_turn`, `answer`, `structured_output`;
- retriever → `retrieval`;
- middleware Express → `http_request`.

Zużycie tury dla pracownika powstaje z `RunTotals` collectora, rozszerzonych o `lastInputTokens` i szacunek wejścia ostatniego wywołania, oraz z `CONTEXT_BUDGET_TOKENS`.

## Critical Implementation Details

- **Kolejność `usage` przy przerwaniu.** `approval_required` wychodzi w trakcie strumienia, a sumy są znane dopiero po jego końcu. Kolejność to `tool_call` → `approval_required` → `usage` → `done`. Przy odpowiedzi: … → `usage` → `final` → `done`. Przy błędzie biegu `usage` nie jest wysyłane.
- **`agent_turn` w `finally`.** Wynik `aborted` dostaje tylko błąd `RUN_ABORTED`; `RUN_TIMEOUT` i inne kody to `error`. Zapis metryki w `finally` nie może rzucić: wyjątek z `metrics.record` jest łapany i logowany, tak jak awaria loggera w `logFailedRun` (`ask.ts:85-103`).
- **`/metrics` jest `@Public()`** dla `ApiKeyIdentityGuard` i sam sprawdza `METRICS_TOKEN`. Inaczej klucz API pracownika dawałby dostęp do metryk, a scraper musiałby znać klucz API.

## Faza 1: Port metryk i `GET /metrics`

### Overview

Zależność `prom-client`, port, adapter, endpoint, middleware HTTP i reguła architektury. Po tej fazie `/metrics` pokazuje metryki HTTP i domyślne metryki procesu.

### Changes Required:

#### 1. Zależność

**File**: `package.json`, `package-lock.json`

**Intent**: Dodać `prom-client` przypięty dokładnie (ustalenie 45).

**Contract**: `"prom-client": "15.1.3"` w `dependencies`. Przed użyciem API sprawdzić typy w `node_modules/prom-client/index.d.ts`.

#### 2. Port

**File**: `src/ports/metrics.ts`

**Intent**: Jeden typ zdarzeń dla całego rdzenia, bez zależności od `prom-client`.

**Contract**:

```ts
type TurnOutcome = "final" | "approval_required" | "error" | "aborted";
type StructuredOutputOutcome = "valid_first_try" | "valid_after_retry" | "missing";
type MetricEvent =
  | { type: "http_request"; method: string; route: string; statusCode: number; durationMs: number }
  | { type: "agent_turn"; agent: "support" | "triage"; outcome: TurnOutcome; durationMs: number; timeToFirstEventMs: number | null }
  | { type: "model_call"; provider: string; model: string; outcome: "ok" | "error"; durationMs: number;
      usage: ModelUsage | null; costUsd: number | null }
  | { type: "retrieval"; status: "ok" | "no_relevant_context" | "error"; mode: "dense"; durationMs: number }
  | { type: "structured_output"; agent: "support"; outcome: StructuredOutputOutcome }
  | { type: "answer"; agent: "support"; needsHuman: boolean };
interface Metrics { record(event: MetricEvent): void; render?(): Promise<{ contentType: string; body: string }> }
```

`ModelUsage` jako `import type` z `src/observability/model-prices.ts` albo przeniesiony do portu, jeśli reguły architektury tego wymagają.

#### 3. Adapter Prometheus

**File**: `src/adapters/prometheus-metrics.ts`

**Intent**: Zamienić zdarzenia na metryki Prometheus w osobnym rejestrze.

**Contract**: `class PrometheusMetrics implements Metrics`, konstruktor bez argumentów, własny `Registry` i `collectDefaultMetrics({ register })`. Eksport `METRIC_NAMES`. Metryki:

| Zdarzenie | Metryka | Typ | Etykiety |
|---|---|---|---|
| `http_request` | `http_request_duration_seconds` | histogram | `method`, `route`, `status_code` |
| `agent_turn` | `agent_turn_duration_seconds` | histogram | `agent`, `outcome` |
| `agent_turn` z `timeToFirstEventMs !== null` | `agent_time_to_first_event_seconds` | histogram | `agent` |
| `model_call` | `llm_call_duration_seconds` | histogram | `provider`, `model`, `outcome` |
| `model_call` z `usage` | `llm_tokens_total` | counter | `provider`, `model`, `kind` (`input`, `output`, `cache_read`) |
| `model_call` z `usage === null` i `outcome: "ok"` | `llm_usage_missing_total` | counter | `provider`, `model` |
| `model_call` z `costUsd` | `llm_cost_usd_total` | counter | `provider`, `model` |
| `model_call` z `usage` i `costUsd === null` | `llm_price_missing_total` | counter | `provider`, `model` |
| `retrieval` | `retrieval_total` | counter | `status`, `mode` |
| `retrieval` | `retrieval_duration_seconds` | histogram | `mode` |
| `structured_output` | `structured_output_total` | counter | `agent`, `outcome` |
| `answer` | `agent_answers_total` | counter | `agent`, `needs_human` (`"true"`, `"false"`) |

Histogramy czasu: przedziały `[0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 40, 80]` sekund. Czas w zdarzeniach jest w ms, w metrykach w sekundach.

#### 4. Rdzeń

**File**: `src/composition.ts`

**Intent**: Port w rdzeniu z możliwością podmiany w testach.

**Contract**: `CorePorts += { metrics: Metrics }`, `CoreOverrides += { metrics?: Metrics }`, domyślnie `new PrometheusMetrics()`.

#### 5. Zmienna środowiskowa

**File**: `src/config/env.ts`, `src/config/startup-summary.ts`, `.env.example`

**Intent**: Token scrapera.

**Contract**: `METRICS_TOKEN: variable(z.string().min(32).optional())`, w `SECRET_KEYS` (podsumowanie `"set"`/`"missing"`). W `.env.example` pusty, z komentarzem po polsku i `# openssl rand -hex 32`.

#### 6. Porównanie w stałym czasie

**File**: `src/api/common/auth/safe-compare.ts`, `src/api/common/auth/api-key-identity.guard.ts`

**Intent**: Wydzielić porównanie z guarda, żeby `/metrics` używał tego samego.

**Contract**: `timingSafeEqualText(a: string, b: string): boolean` — SHA-256 obu wartości i `timingSafeEqual`. Guard używa go zamiast własnego kodu; zachowanie guarda bez zmian.

#### 7. Endpoint

**File**: `src/api/metrics/metrics.controller.ts`, `src/api/metrics/metrics.module.ts`, `src/api/app.module.ts`, `src/api/configure-app.ts`

**Intent**: `GET /metrics` poza prefiksem, chroniony własnym tokenem.

**Contract**: `setGlobalPrefix("v1", { exclude: ["metrics"] })`. Kontroler `@Public()`:
- brak `METRICS_TOKEN` albo brak `metrics.render` → 404 `NOT_FOUND` (przez `AppError`, format błędu jak w reszcie API);
- brak albo zły `authorization: Bearer …` → 401 `UNAUTHENTICATED`;
- poprawny → 200, `content-type` z rejestru, treść z `render()`.

#### 8. Middleware HTTP

**File**: `src/api/common/metrics/http-metrics.middleware.ts`, `src/api/configure-app.ts`

**Intent**: Czas każdego żądania HTTP z ograniczoną etykietą trasy.

**Contract**: funkcja middleware Express rejestrowana w `configureApp` przed routami, port z `app.get(CORE).ports.metrics`. Mierzy do `res.on("close")`. `route` = `req.route?.path`, gdy to string różny od `"*path"`, w przeciwnym razie `"unmatched"`. Nigdy surowy URL. Handler 404 Nesta jest trasą `router.all('*path')` pod `/v1` (`@nestjs/platform-express` `express-adapter.js:194-198`), więc nieznana ścieżka pod `/v1` ma `req.route.path === "*path"`, a nie `undefined`. Żądania do `/metrics` (`route === "/metrics"`) middleware pomija, a `pino-http` w `LoggerModule` (`src/api/app.module.ts:24-29`) nie loguje ich (`autoLogging.ignore`), żeby scrape co 15–60 s nie zaśmiecał metryk ani logu.

#### 9. Reguła architektury i fake

**File**: `tests/support/import-graph.ts`, `tests/fakes/recording-metrics.ts`

**Intent**: `prom-client` tylko w adapterach; fake do asercji na zdarzeniach.

**Contract**: reguła `{ files: /^src\/(?!adapters\/)/, forbiddenImport: /^prom-client(\/|$)/, reason: "prom-client tylko w src/adapters" }`. `class RecordingMetrics implements Metrics { readonly events: MetricEvent[] }`, bez `render`.

#### 10. Testy

**File**: `tests/unit/adapters/prometheus-metrics.test.ts`, `tests/unit/api/metrics.test.ts`, `tests/unit/api/safe-compare.test.ts`, `tests/unit/architecture.test.ts`

**Intent**: Najpierw FAIL, potem PASS.

**Contract**:
- adapter: `render()` po `http_request` zawiera `http_request_duration_seconds_bucket` z `route="/v1/health"`; `METRIC_NAMES` zawiera każdą metrykę z tabeli;
- API: bez `METRICS_TOKEN` → 404; z tokenem i złym nagłówkiem → 401; bez nagłówka → 401; poprawny nagłówek po `GET /v1/health` → 200 i `route="/v1/health"`; po `GET /v1/nope` i po `POST /v1/health` → `route="unmatched"`, nigdy `route="*path"`; `GET /v1/metrics` → 404 (endpoint tylko poza prefiksem); po kilku `GET /metrics` treść nie zawiera `route="/metrics"`;
- `timingSafeEqualText`: równe, różne, różnej długości;
- architektura: test jednostkowy nowej reguły.

### Success Criteria:

#### Automated Verification:

- Testy adaptera, `/metrics`, porównania i architektury przechodzą: `npm test -- tests/unit/adapters tests/unit/api/metrics.test.ts tests/unit/architecture.test.ts`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run dev` z `METRICS_TOKEN`: `curl -s -H "authorization: Bearer $METRICS_TOKEN" localhost:3000/metrics | grep http_request_duration_seconds_count` po `curl localhost:3000/v1/health` pokazuje `route="/v1/health"`; bez nagłówka 401

---

## Faza 2: Metryki wywołań modelu w `RunUsageCollector`

### Overview

Collector wysyła `model_call` dla każdego wywołania modelu: czas, wynik, tokeny i koszt, z etykietami `provider` i `model` ze specu.

### Changes Required:

#### 1. Collector

**File**: `src/observability/run-usage.ts`

**Intent**: Jedno miejsce liczy zużycie dla logów i dla metryk, więc te dwa źródła się nie rozjadą.

**Contract**:
- `RunUsageCollectorDeps += { metrics: Metrics; nowMs?: () => number }` (domyślnie `performance.now`);
- `handleChatModelStart` zawsze zapisuje pod `runId` start i spec (główny albo zapasowy, dotychczasowa reguła z `ls_model_name`);
- `handleLLMEnd` i `handleLLMError` wysyłają `model_call` z `provider` i `model` z podziału specu na pierwszym `:` (`parseModelSpec` z `src/models/providers.ts` albo lokalny `modelPart`, bez importu pakietów dostawców), `durationMs` od startu (0, gdy startu nie ma), `usage` i `costUsd` z `usage.record`; przy błędzie `outcome: "error"`, `usage: null`, `costUsd: null`;
- wywołania po `close()` też idą do metryk (to realny koszt);
- wyjątek z `metrics.record` nie przerywa wywołania modelu: łapany i logowany na `warn`.

#### 2. Miejsca tworzenia collectora

**File**: `src/agents/support/ask.ts`, `src/agents/support/stream.ts`, `src/api/chat/chat.service.ts`, `src/api/conversations/conversations.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/tickets/triage.service.ts`

**Intent**: Przekazać port do collectora.

**Contract**: `AskSupportAgentDeps += { metrics: Metrics }` (wymagane: kompilator pilnuje, że produkcja nie zgubi metryk); serwisy podają `core.ports.metrics`. Testy dostają `new RecordingMetrics()`. Wywołania do uzupełnienia o samą zależność, bez zmiany asercji: `tests/unit/agents/ask.test.ts`, `tests/unit/agents/support-stream.test.ts`, `tests/unit/models/provider-timeouts.test.ts`, `tests/unit/observability/run-usage.test.ts`, `tests/graph/support-agent.test.ts`, `tests/integration/refund-approval-postgres.test.ts`, `tests/integration/core-persistence.test.ts`.

#### 3. Testy

**File**: `tests/unit/observability/run-usage.test.ts`, `tests/unit/api/conversations.test.ts`

**Contract**:
- wywołanie z `usage_metadata` (input 100, output 20, cache_read 50) po 250 ms zegara testowego → `{ type: "model_call", provider: "openai", model: "m", outcome: "ok", durationMs: 250, usage: {…}, costUsd: <z tabeli testowej> }`;
- wywołanie modelu zapasowego → etykiety specu zapasowego;
- `handleLLMError` → `outcome: "error"`;
- wywołanie po `close()` → zdarzenie w metrykach, sumy tury bez zmian;
- `metrics.record` rzuca → `handleLLMEnd` nie rzuca;
- adapter: `llm_tokens_total{provider="openai",model="m",kind="input"} 100`, model spoza tabeli → `llm_price_missing_total`, odpowiedź bez `usage_metadata` → `llm_usage_missing_total`;
- e2e: po pytaniu `RecordingMetrics.events` zawiera `model_call` z `provider` i `model` z `MODEL` w `testEnv()`.

### Success Criteria:

#### Automated Verification:

- Testy collectora i adaptera przechodzą: `npm test -- tests/unit/observability tests/unit/adapters`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 3: Metryki tur i retrievalu

### Overview

`agent_turn`, `answer` i `structured_output` we wszystkich przepływach agenta oraz `retrieval` w retrieverze.

### Changes Required:

#### 1. Wynik structured output

**File**: `src/agents/support/turn-stats.ts`

**Intent**: Policzyć, czy odpowiedź strukturalna przyszła za pierwszym razem.

**Contract**: `structuredOutputOutcome(messages: readonly BaseMessage[], toolName: string): StructuredOutputOutcome`. Patrzy na wiadomości po ostatnim `HumanMessage`. `ToolMessage` z `name === toolName` i `status: "error"` to próba błędna, a `ToolMessage` z `name === toolName` bez `status: "error"` to wynik poprawny. Poprawny bez błędnych → `valid_first_try`, poprawny po błędnych → `valid_after_retry`, brak poprawnego → `missing`. Dla strumienia wejściem są wiadomości zebrane w `stream.ts`; `SupportTurn` dostaje pole `structuredOutput: StructuredOutputOutcome`. Przy poprawnej odpowiedzi aktualizacja `model_request` niesie całą historię wątku (`langchain` `dist/agents/nodes/AgentNode.js:87-92`), więc lista z `stream.ts:86` ma historię zdublowaną. Cięcie po ostatnim `HumanMessage` jest dlatego obowiązkowe. Poprawny `ToolMessage` ma `status` `undefined`, nie `"success"`.

#### 2. Serwisy tur

**File**: `src/api/conversations/conversations.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/chat/chat.service.ts`, `src/api/tickets/triage.service.ts`

**Intent**: Czas i wynik każdej tury oraz metryka produktowa T6.

**Contract**:
- `ConversationsService.streamMessage`: `agent_turn` w `finally` z `outcome` `final`, `approval_required`, `error` albo `aborted` (`RUN_ABORTED`); `timeToFirstEventMs` od startu żądania do pierwszego zdarzenia SSE innego niż `done` i `error`, inaczej `null`. Tylko gdy strumień się otworzył (błędy przed `writer.open()`, np. `THREAD_BUSY`, nie są turą). Po `final`: `structured_output` i `answer` z `needsHuman` z `FinalAnswer`;
- `ApprovalsService.decide`: `agent_turn` z `timeToFirstEventMs: null`; przy `completed` także `structured_output` i `answer`;
- `ChatService.reply`: `agent_turn` (`final` albo kod błędu), `structured_output` i `answer`;
- `TriageService.runLeased`: `agent_turn` z `agent: "triage"`; `completed` → `final`, `awaiting_input` → `approval_required`, `RUN_ABORTED` → `aborted`, inne błędy → `error`.

#### 3. Retriever

**File**: `src/retrieval/retriever.ts`, `src/composition.ts`, `tests/support/kb-retriever.ts`

**Intent**: Czas i wynik retrievalu.

**Contract**: `RetrieverDeps += { metrics: Metrics }` (wymagane). `retrieval` z `mode: "dense"` i `status` `ok`, `no_relevant_context` (pusta lista po progu) albo `error` (wyjątek, rzucany dalej). Wywołania `createRetriever` do uzupełnienia o `new RecordingMetrics()`, bez zmiany asercji: `tests/support/kb-retriever.ts`, `tests/unit/retrieval/retriever.test.ts`, `tests/graph/support-agent.test.ts`, `tests/unit/tools/search-knowledge-base.test.ts`.

#### 4. Testy

**File**: `tests/unit/agents/turn-stats.test.ts`, `tests/unit/retrieval/retriever.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/api/approvals.test.ts`, `tests/unit/api/chat.test.ts`, test triage w `tests/unit/api/`

**Contract**:
- `structuredOutputOutcome`: pierwsza odpowiedź poprawna → `valid_first_try`; najpierw `ToolMessage` `support_answer` ze `status: "error"`, potem poprawny → `valid_after_retry`; same błędne → `missing`; historia z wcześniejszą turą z błędną próbą, potem bieżąca tura z poprawną odpowiedzią → `valid_first_try`;
- e2e rozmowy po pytaniu do bazy wiedzy: zdarzenia pasujące do `{ type: "agent_turn", agent: "support", outcome: "final" }`, `{ type: "structured_output", outcome: "valid_first_try" }`, `{ type: "retrieval", status: "ok", mode: "dense" }`, `{ type: "answer", agent: "support", needsHuman: false }`; `timeToFirstEventMs` jest liczbą;
- przerwanie z zatwierdzeniem → `outcome: "approval_required"`; przerwanie przez klienta → `aborted`;
- zatwierdzenie → `agent_turn` z `timeToFirstEventMs: null` i `answer`;
- `/v1/chat` i triage → `agent_turn` z właściwym `agent`;
- adapter: `answer` z `needsHuman: true` → `agent_answers_total{agent="support",needs_human="true"} 1`;
- żadne zdarzenie w `RecordingMetrics.events` nie zawiera pola z identyfikatorem tenanta, użytkownika, rozmowy ani ticketu (asercja na kluczach).

### Success Criteria:

#### Automated Verification:

- Testy tur, retrievalu i API przechodzą: `npm test -- tests/unit/agents tests/unit/retrieval tests/unit/api`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Z kluczami i bazą: jedno pytanie przez `curl` do `POST /v1/conversations/:id/messages`, potem `/metrics` zawiera `llm_tokens_total{provider=…,model=…}` z modelem z `MODEL`, `agent_turn_duration_seconds_count{agent="support",outcome="final"} 1` i niezerowe `llm_cost_usd_total`; w treści nie ma identyfikatora tenanta ani rozmowy

---

## Faza 4: Limit kontekstu RAG

### Overview

Narzędzie wyszukiwania przycina fragmenty do budżetu tokenów przed formatowaniem.

### Changes Required:

#### 1. Szacowanie tokenów i przycinanie

**File**: `src/observability/token-estimate.ts`, `src/tools/context-budget.ts`

**Intent**: Prosty szacunek (R10: tylko tam, gdzie dokładność nie jest potrzebna) i przycinanie listy.

**Contract**: `estimateTokens(text: string): number` = `Math.ceil(text.length / 4)` w `src/observability/token-estimate.ts` (używa go też collector w fazie 5). `fitToTokenBudget<T extends { text: string }>(items: readonly T[], maxTokens: number): { items: T[]; truncated: boolean }`:
- zachowuje elementy w kolejności, dopóki suma mieści się w budżecie;
- pierwszy, który się nie mieści, skraca do pozostałego budżetu, gdy zostało co najmniej 50 tokenów, i dopisuje `" […]"`;
- pozostałe odrzuca;
- `truncated: true`, gdy cokolwiek skrócił albo odrzucił.

#### 2. Narzędzie i konfiguracja

**File**: `src/tools/search-knowledge-base.tool.ts`, `src/agents/support/support.tools.ts`, `src/agents/support/support.agent.ts`, `src/composition.ts`, `src/config/env.ts`, `.env.example`

**Intent**: Limit z env dla narzędzia; źródła tylko z zachowanych fragmentów, więc cytowania nadal da się sprawdzić.

**Contract**: stała `DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS = 2000` w `src/tools/context-budget.ts`. `RETRIEVAL_MAX_CONTEXT_TOKENS: variable(int(200, 8000).default(DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS))`, w `.env.example` w sekcji `# Wejście i retrieval`. `createSearchKnowledgeBaseTool(deps: { retriever; maxContextTokens?: number })` i `SupportAgentDeps += { maxContextTokens?: number }`, oba z domyślną stałą; `createCore` podaje wartość z env. Dzięki temu około 20 wywołań `createSupportAgent` w testach zostaje bez zmian. `fitToTokenBudget` przed `formatDocumentsForModel`; `artifact.sources` i numeracja `S…` tylko dla zachowanych fragmentów. Przycięcie nigdy nie usuwa wszystkich fragmentów: minimum zmiennej (200) jest wyższe niż próg skrócenia (50), więc pierwszy fragment zostaje przynajmniej skrócony.

#### 3. Testy

**File**: `tests/unit/tools/context-budget.test.ts`, `tests/unit/tools/search-knowledge-base.test.ts`

**Contract**:
- trzy elementy po 400 tokenów (1600 znaków): budżet 1000 → trzy elementy, trzeci 200 tokenów z `" […]"`, `truncated: true`; budżet 820 → dwa elementy, `truncated: true`; budżet 2000 → bez zmian, `truncated: false`;
- narzędzie z `maxContextTokens: 250` i dwoma fragmentami po 1600 znaków → `artifact.sources` ma jeden element, treść zawiera `" […]"`.

### Success Criteria:

#### Automated Verification:

- Testy budżetu i narzędzia przechodzą: `npm test -- tests/unit/tools`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run evals` na `main` (bez limitu) i na gałęzi (`RETRIEVAL_MAX_CONTEXT_TOKENS=2000`): progi jakości z zadania 8.1 trzymają się, średnie `inputTokens` z obu eksperymentów w LangSmith zapisane w `reviews/manual-checks.md` (zasada 11.12)

---

## Faza 5: Zużycie tury dla pracownika

### Overview

Collector zwraca dane ostatniego wywołania modelu, z których powstaje `TurnUsage`. Pracownik widzi je w SSE `usage` oraz w JSON zatwierdzenia i `/v1/chat`.

### Changes Required:

#### 1. Collector

**File**: `src/observability/run-usage.ts`

**Intent**: Szacunek składu wejścia ostatniego wywołania z faktycznych wiadomości wejściowych.

**Contract**: `handleChatModelStart` liczy z `messages[0]`: `historyTokens` = `estimateTokens` tekstu `HumanMessage` i `AIMessage`, `toolResultTokens` = `estimateTokens` tekstu `ToolMessage`. `handleLLMEnd` udanego wywołania z `usage` zapamiętuje jego `inputTokens` i ten szacunek jako „ostatnie”. `RunTotals += { lastInputTokens: number; estimatedInput: { historyTokens; toolResultTokens; otherTokens } }`, gdzie `otherTokens = max(0, lastInputTokens − historyTokens − toolResultTokens)` (prompt systemowy, schematy narzędzi, błąd szacunku). Bez udanego wywołania z `usage`: zera.

#### 2. `TurnUsage`

**File**: `src/agents/support/turn-usage.ts`, `src/agents/support/ask.ts`

**Intent**: Jeden kształt zużycia dla wszystkich odpowiedzi.

**Contract**:

```ts
interface TurnUsage {
  modelCalls: number; failedModelCalls: number;
  inputTokens: number; outputTokens: number; cacheReadTokens: number;
  lastInputTokens: number; contextBudgetTokens: number; contextUsedPercent: number;
  estimatedInput: { historyTokens: number; toolResultTokens: number; otherTokens: number };
}
function toTurnUsage(totals: RunTotals, contextBudgetTokens: number): TurnUsage;
// usage null → tokens 0; contextUsedPercent = Math.round(lastInputTokens / contextBudgetTokens * 100)
```

#### 3. Konfiguracja

**File**: `src/config/env.ts`, `.env.example`

**Contract**: `CONTEXT_BUDGET_TOKENS: variable(int(1000, 1000000).default(12000))`. Komentarz w `.env.example`: mianownik `contextUsedPercent` w zdarzeniu `usage`, nic go nie egzekwuje; okno modelu nie jest budżetem (R8).

#### 4. SSE, zatwierdzenia i czat

**File**: `src/api/common/sse/sse-event.ts`, `src/api/conversations/conversations.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/conversations/dto.ts`, `src/api/chat/chat.service.ts`, `src/api/chat/dto.ts`

**Intent**: Zużycie tury widoczne dla pracownika we wszystkich odpowiedziach agenta obsługi.

**Contract**:
- `SseEvent += { type: "usage"; data: TurnUsage }`; `ConversationsService` wysyła je po zakończeniu strumienia bez błędu: przed `final`, a przy przerwaniu po `approval_required`, przed `done`;
- `ApprovalResult` (oba warianty) `+= { usage: TurnUsage }`;
- `ChatResponse += { usage: TurnUsage }`.

#### 5. Dokumentacja

**File**: `docs/plan-implementacji/ustalenia.md`, `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`

**Intent**: Zapisać odejścia od specyfikacji 11.3 i 11.12, żeby kolejne zadania (11.10, 11.11, 11.16, 11.20) nie budowały na nieaktualnym opisie.

**Contract**: nowe ustalenia w `ustalenia.md`: metryki modelu z `RunUsageCollector` z etykietą `provider`; kształt próby structured output; brak `trimMaxTokens` i `CONTEXT_BUDGET_TOKENS`; kolejność `usage` przy przerwaniu. Pod zadaniami 11.3 i 11.12 w etapie 11 jedna notka „Zrealizowane w S-22 (`metrics-and-usage`) z odejściami: `ustalenia.md` #…”.

#### 6. Testy

**File**: `tests/unit/observability/run-usage.test.ts`, `tests/unit/agents/turn-usage.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/api/approvals.test.ts`, `tests/unit/api/chat.test.ts`

**Contract**:
- `toTurnUsage`: dwa wywołania (`input_tokens` 1000 i 3000, `output_tokens` 50 i 100, `cache_read` 0 i 2048) przy budżecie 12000 → `{ modelCalls: 2, failedModelCalls: 0, inputTokens: 4000, outputTokens: 150, cacheReadTokens: 2048, lastInputTokens: 3000, contextBudgetTokens: 12000, contextUsedPercent: 25 }`;
- collector: wejście ostatniego wywołania z `HumanMessage` 400 znaków, `AIMessage` z wywołaniem narzędzia i pustą treścią, `ToolMessage` 4000 znaków i `SystemMessage`, odpowiedź z `input_tokens: 1500` → `{ historyTokens: 100, toolResultTokens: 1000, otherTokens: 400 }`;
- e2e (model z `usage_metadata` dodanym ręcznie): `tool_call` → `tool_result` → `usage` → `final` → `done`; przerwanie: `tool_call` → `approval_required` → `usage` → `done`; błąd biegu: bez `usage`;
- zatwierdzenie i `/v1/chat`: odpowiedź ma `usage` z sumami tury;
- istniejące asercje `toEqual` na całym ciele odpowiedzi dostają `usage: expect.objectContaining({ modelCalls: expect.any(Number) })`, bez innych zmian: `tests/unit/api/chat.test.ts:81` i `:175`, `tests/unit/api/approvals.test.ts:203`.

### Success Criteria:

#### Automated Verification:

- Testy zużycia i API przechodzą: `npm test -- tests/unit/observability tests/unit/agents tests/unit/api`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Z kluczami i bazą: `curl -N` do `POST /v1/conversations/:id/messages` pokazuje `event: usage` przed `event: final` z niezerowym `inputTokens` i `contextUsedPercent`; drugie pytanie w tej samej rozmowie ma wyższe `historyTokens`
- Zwrot powyżej limitu: `usage` po `approval_required`; decyzja `POST …/approvals/:interruptId` zwraca JSON z polem `usage`

---

## Testing Strategy

### Unit Tests:

- Adapter Prometheus na tekście z `render()`: nazwy, etykiety, przedziały, liczniki braków ceny i zużycia.
- Collector: czas, etykiety specu (główny i zapasowy), błąd, wywołanie spóźnione, awaria portu metryk, szacunek wejścia.
- `structuredOutputOutcome`, `fitToTokenBudget`, `toTurnUsage`, `timingSafeEqualText`.
- Reguła architektury dla `prom-client`.

### Integration Tests:

- API przez `startTestApp` z `RecordingMetrics`: `/metrics` (404, 401, 200), kolejność zdarzeń SSE z `usage`, pola `usage` w zatwierdzeniu i czacie, zdarzenia tur dla rozmowy, zatwierdzenia, czatu i triage.
- `npm run test:integration` (Postgres) bez nowych przypadków; musi zostać zielony, bo zmienia się rdzeń i retriever.

### Manual Testing Steps:

1. `npm run dev` z `METRICS_TOKEN` i kluczem dostawcy; `curl localhost:3000/metrics` bez nagłówka → 401.
2. Pytanie przez SSE do bazy wiedzy; sprawdzić `event: usage` przed `event: final`.
3. `curl -s -H "authorization: Bearer $METRICS_TOKEN" localhost:3000/metrics | grep -E 'llm_tokens_total|llm_cost_usd_total|agent_turn_duration_seconds_count|retrieval_total|agent_answers_total'`.
4. Sprawdzić, że w treści `/metrics` nie ma `tenantId`, identyfikatora rozmowy ani ticketu.
5. Zwrot powyżej limitu: `usage` po `approval_required`; decyzja zwraca `usage`.
6. `npm run evals` przed i po limicie kontekstu RAG; wynik w `reviews/manual-checks.md`.

## Performance Considerations

`collectDefaultMetrics` i histogramy kosztują mało. Kardynalność etykiet jest ograniczona: `provider` i `model` pochodzą ze specu z env, `route` z wzorca trasy albo `unmatched`, `agent` i `outcome` z listy stałych. `estimateTokens` przy każdym wywołaniu modelu to jedno przejście po tekście wiadomości wejściowych.

## Migration Notes

Bez migracji bazy. Nowe zmienne (`METRICS_TOKEN`, `RETRIEVAL_MAX_CONTEXT_TOKENS`, `CONTEXT_BUDGET_TOKENS`) są opcjonalne albo mają wartości domyślne. Klienci SSE muszą ignorować nieznane zdarzenia; `usage` jest nowym typem zdarzenia, a pola `usage` w JSON są dodatkowe.

## References

- Zadania: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` (11.3, 11.12, ograniczenia globalne o etykietach metryk)
- Roadmapa: `context/foundation/roadmap.md` (S-22)
- Decyzje: `docs/TO-BE-DISCUSSED.md` T6 (`agent_answers_total`), `docs/REJECTED.md` R8, R10
- Ustalenia: `docs/plan-implementacji/ustalenia.md` 60, 61, 91, 93; etap 11: 33, 34, 35, 38, 45
- Wzorce: `src/observability/run-usage.ts:53`, `src/api/common/auth/api-key-identity.guard.ts:56`, `tests/support/http-app.ts:23`, `tests/unit/api/conversations.test.ts:77`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Port metryk i `GET /metrics`

#### Automated

- [x] 1.1 Testy adaptera, `/metrics`, porównania i architektury przechodzą: `npm test -- tests/unit/adapters tests/unit/api/metrics.test.ts tests/unit/architecture.test.ts` — 8a2567d
- [x] 1.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test` — 8a2567d

#### Manual

- [x] 1.3 `npm run dev` z `METRICS_TOKEN`: `/metrics` po `GET /v1/health` pokazuje `route="/v1/health"`; bez nagłówka 401 — [manual-checks.md](reviews/manual-checks.md)

### Phase 2: Metryki wywołań modelu w `RunUsageCollector`

#### Automated

- [x] 2.1 Testy collectora i adaptera przechodzą: `npm test -- tests/unit/observability tests/unit/adapters` — 82e636a
- [x] 2.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test` — 82e636a

### Phase 3: Metryki tur i retrievalu

#### Automated

- [x] 3.1 Testy tur, retrievalu i API przechodzą: `npm test -- tests/unit/agents tests/unit/retrieval tests/unit/api` — b6a1693
- [x] 3.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — b6a1693

#### Manual

- [x] 3.3 Z kluczami i bazą: po pytaniu przez SSE `/metrics` ma `llm_tokens_total` z `provider` i `model`, `agent_turn_duration_seconds_count{agent="support",outcome="final"}`, niezerowe `llm_cost_usd_total` i żadnego identyfikatora tenanta ani rozmowy — [manual-checks.md](reviews/manual-checks.md)

### Phase 4: Limit kontekstu RAG

#### Automated

- [x] 4.1 Testy budżetu i narzędzia przechodzą: `npm test -- tests/unit/tools` — dca06e6
- [x] 4.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test` — dca06e6

#### Manual

- [ ] 4.3 `npm run evals` bez limitu i z `RETRIEVAL_MAX_CONTEXT_TOKENS=2000`: progi trzymają się, średnie `inputTokens` zapisane w `reviews/manual-checks.md`

### Phase 5: Zużycie tury dla pracownika

#### Automated

- [x] 5.1 Testy zużycia i API przechodzą: `npm test -- tests/unit/observability tests/unit/agents tests/unit/api` — 5987ebd
- [x] 5.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 5987ebd

#### Manual

- [x] 5.3 `curl -N` rozmowy pokazuje `event: usage` przed `event: final`; drugie pytanie ma wyższe `historyTokens` — [manual-checks.md](reviews/manual-checks.md)
- [x] 5.4 Zwrot powyżej limitu: `usage` po `approval_required`; decyzja zwraca JSON z polem `usage` — [manual-checks.md](reviews/manual-checks.md)
