# Pierwsza odpowiedź modelu (S-01) — plan implementacji

## Overview

Pracownik wysyła `POST /v1/chat` z `{ "message": "..." }` i dostaje `{ "reply": "..." }` od modelu z `MODEL`. Każda rola modelu (`MODEL`, `SUMMARY_MODEL`, `FALLBACK_MODEL`, `JUDGE_MODEL`) ma własne `maxTokens` i timeout, także OpenRouter. Log żądania zawiera tokeny i koszt w dolarach. Gdy w odpowiedzi brakuje `usage_metadata`, aplikacja zapisuje warn i zwiększa licznik, zamiast liczyć brak jako 0.

To wycinek S-01 z `context/foundation/roadmap.md` (MS-03, etap 3 z `docs/PLAN-ALTERNATYWNY.md`) bez LangSmith: trace'y i `requestId` w metadanych biegu należą do S-08 (`langsmith-tracing`).

## Current State Analysis

- Rdzeń buduje modele w `createModels` (`src/composition.ts:42-62`). Wszystkie role mają jeden `MODEL_TIMEOUT_MS` i żadna nie ma `maxTokens`. `JUDGE_MODEL` nie ma roli w `CoreModels`, bo evale zbudują sędziego same.
- `createChatModel` (`src/models/create-chat-model.ts:20-44`) przyjmuje `timeoutMs`, `maxRetries`, `apiKey` i `temperature`. OpenRouter dostaje `new ChatOpenRouter({ model, ...common })` bez timeoutu (ustalenie 53, `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:49`).
- `ChatOpenRouter` 0.4.27 przekazuje `options.signal` do `fetch` i do `caller.callWithOptions` (`node_modules/@langchain/openrouter/dist/chat_models/index.js:266-277`, `:337-342`). Ma pola `maxTokens` i `baseURL` (`types.d.ts:18`, `:65`).
- Nest ma tylko moduł health. `CoreModule` (`src/api/core.module.ts:19-23`) woła `createCore(loadEnv(process.env))` bez nadpisań, więc `startTestApp` (`tests/support/http-app.ts`) nie umie podstawić `fakeModel()`.
- Gotowe są: `ZodValidationPipe` (`src/api/common/pipes/zod-validation.pipe.ts`), `AppExceptionFilter` z `{ error: { code, message, requestId } }`, `resolveRequestId` ustawiające `req.id` (`src/api/common/request-id.ts`) oraz `toAppError` (`src/errors/app-error.ts:84-135`).
- `toAppError` zamienia `name === "TimeoutError"` na `RUN_TIMEOUT` (504). `APIConnectionTimeoutError` z SDK OpenAI i Anthropic zaczyna się od `APIConnection`, więc dziś daje `UPSTREAM_UNAVAILABLE` (503).
- Główny plan nie ma `/v1/chat` (odstępstwo `chat/` → `conversations/`, `docs/plan-implementacji/ustalenia.md:41`). Kontrakt endpointu definiuje ten plan.
- Zadanie 11.3 (`etap-11-uzupelnienia-ogloszenia.md:285-412`) daje `estimateCostUsd` i tabelę cen za 1M tokenów, z odejmowaniem `cache_read` od wejścia. Bierzemy z niego tylko część bez Prometheusa. Odstępujemy w dwóch punktach: klucz cen to pełny spec, a brak `usage` jest liczony, a nie zerowany.

## Desired End State

- `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -d '{"message":"Cześć"}'` zwraca `200 {"reply":"..."}` i nagłówek `x-request-id`.
- Log zawiera wpis `chat reply` z `requestId`, `model` (pełny spec), `usage` (`inputTokens`, `outputTokens`, `cacheReadTokens`), `costUsd` i `durationMs`.
- Pusta wiadomość albo dłuższa niż `MAX_INPUT_CHARS` daje `400 VALIDATION_FAILED` i nie woła modelu.
- Timeout modelu daje `504 RUN_TIMEOUT` u każdego dostawcy.
- `.env.example` podaje datowane snapshoty i zmienne `*_MAX_TOKENS` i `*_TIMEOUT_MS`.
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona.

### Key Discoveries:

- `CoreOverrides.models` już istnieje (`src/composition.ts:35-39`). Wystarczy przepuścić nadpisania przez moduł Nest.
- `fakeModel().respond(new AIMessage({ content, usage_metadata }))` z `@langchain/core/testing` pozwala sprawdzić w teście koszt i przypadek bez `usage`.
- `buildStartupSummary` (`src/config/startup-summary.ts:22-37`) iteruje po kluczach `envSchema.shape`, więc nowe zmienne trafią do logu startowego bez zmian w tym pliku.
- `loadEnv` już uzupełnia `SUMMARY_MODEL` i `JUDGE_MODEL` wartością `MODEL` (`src/config/env.ts:189-196`). Ten sam wzorzec obsłuży puste `*_TIMEOUT_MS`.
- Granice z `tests/unit/architecture.test.ts`: pakiety dostawców importuje tylko `src/models/`, Nest tylko `src/api/`.

## What We're NOT Doing

- LangSmith, `anonymizer` i `requestId` w metadanych biegu: to S-08.
- Agent, narzędzia i `createAgent`: to S-02. Endpoint woła sam model.
- Strumień SSE, historia rozmowy, `conversationId`: S-03 i S-04.
- Klucz API na endpoincie: S-09. Do tego czasu `MAX_INPUT_CHARS` i `maxTokens` ograniczają koszt jednego żądania (ryzyko w brief).
- Limit żądań na endpoincie: S-10 (roadmapa). Do tego czasu każdy, kto zna adres, może wołać płatny model.
- Przerwanie wywołania modelu, gdy klient się rozłączy: zadanie 7.4 (ustalenie 13). Do tego czasu `/v1/chat` kończy wywołanie i płaci za nie, nawet gdy nikt nie czeka na odpowiedź. (Dopisane po `/10x-impl-review`, F7.)
- Prometheus, `llm_cost_usd_total`, callback `handleLLMEnd` i endpoint metryk: etap 17. Licznik z tego planu żyje w pamięci procesu.
- `modelRetryMiddleware` i model zapasowy w działaniu: S-10. `FALLBACK_MODEL` dostaje tylko `maxTokens` i timeout.
- Guardrail `GUARDRAIL_TEXTS.tooLong`: limit długości egzekwuje DTO.
- Sprawdzanie ręczne na drugim dostawcy (decyzja z 2026-12-03).

## Implementation Approach

Od dołu do góry: najpierw konfiguracja ról i fabryka, potem czyste funkcje kosztu i mapowanie błędów, na końcu endpoint, który je składa. Każda faza ma testy w Vitest zgodnie z zasadą „najpierw FAIL” (`docs/plan-implementacji/zasady.md`). Logika LangChain i kosztu zostaje w rdzeniu (`src/models/`, `src/observability/`, `src/agents/`). Serwis Nest tylko ją woła (ADR 0001, 0002).

## Critical Implementation Details

- **Timeout OpenRoutera obejmuje ponowienia.** Podklasa łączy `options.signal` z `AbortSignal.timeout(timeoutMs)` przed wywołaniem `super`. `ChatOpenRouter` przekazuje ten sam sygnał do `AsyncCaller`, więc limit dotyczy całego wywołania z ponowieniami, a nie jednej próby jak u OpenAI i Anthropic. Zapisz to w komentarzu przy podklasie i w `ustalenia`.
- **Kolejność reguł w `toAppError`.** Regułę `APIConnectionTimeoutError` → `RUN_TIMEOUT` wstaw przed regułą `name.startsWith("APIConnection")` → `UPSTREAM_UNAVAILABLE`, bo inaczej ta druga ją przykryje.
- **Klucz cen to pełny spec z env**, np. `openai:gpt-4.1-mini-2025-04-14`, a nie nazwa z odpowiedzi modelu. Ten sam model u OpenRoutera i u dostawcy ma różne ceny.

## Faza 1: Role modeli

### Overview

Każda rola modelu dostaje własne `maxTokens` i timeout z env. `createChatModel` przekazuje `maxTokens` każdemu dostawcy, a OpenRouter dostaje timeout przez podklasę. `.env.example` używa datowanych snapshotów.

### Changes Required:

#### 1. Zmienne środowiska ról

**File**: `src/config/env.ts`

**Intent**: Dodać limit tokenów i timeout na rolę, bez psucia istniejących `.env`. Puste timeouty ról przyjmują `MODEL_TIMEOUT_MS`, tak jak puste `SUMMARY_MODEL` przyjmuje `MODEL`.

**Contract**:
- Nowe zmienne `MODEL_MAX_TOKENS` (domyślnie 1024), `SUMMARY_MAX_TOKENS` (512), `FALLBACK_MAX_TOKENS` (1024) i `JUDGE_MAX_TOKENS` (1024), każda `int(1, 64000)`.
- Nowe opcjonalne `SUMMARY_TIMEOUT_MS`, `FALLBACK_TIMEOUT_MS` i `JUDGE_TIMEOUT_MS`, każda `int(1000)`.
- `MODEL_TIMEOUT_MS` zostaje timeoutem roli głównej.
- Typ `Env` rozwiązuje trzy `*_TIMEOUT_MS` do `number`. `loadEnv` wstawia `MODEL_TIMEOUT_MS` dla pustych.

#### 2. Ustawienia ról

**File**: `src/models/roles.ts` (nowy)

**Intent**: Jedno miejsce, które mapuje rolę na spec, `maxTokens` i timeout z env. Rdzeń i przyszłe evale (sędzia) biorą ustawienia stąd, a nie z pojedynczych zmiennych.

**Contract**: `type ModelRole = "main" | "summary" | "fallback" | "judge"` i `modelRoleSettings(env: Env, role: ModelRole): { spec: string; maxTokens: number; timeoutMs: number } | null`. Zwraca `null` tylko dla `fallback` bez `FALLBACK_MODEL`. Importuje wyłącznie `import type { Env }`, jak `providers.ts`.

#### 3. `maxTokens` w fabryce

**File**: `src/models/create-chat-model.ts`

**Intent**: Każdy dostawca dostaje `maxTokens`, a OpenRouter timeout przez podklasę zamiast samego `ChatOpenRouter`. Zaktualizuj komentarz o braku timeoutu.

**Contract**: `ChatModelOptions` dostaje wymagane `maxTokens: number`. `openai` i `anthropic` przekazują `maxTokens` do `initChatModel`. `openrouter` zwraca `new TimedChatOpenRouter({ model, maxTokens, ...common }, timeoutMs)`.

#### 4. Podklasa OpenRoutera z timeoutem

**File**: `src/models/timed-chat-openrouter.ts` (nowy)

**Intent**: Dać OpenRouterowi timeout bez `withConfig`, bo `withConfig` zwraca `RunnableBinding`, a nie `BaseChatModel`.

**Contract**: `class TimedChatOpenRouter extends ChatOpenRouter`, z konstruktorem `(fields: ChatOpenRouterParams, timeoutMs: number)`. Nadpisuje `_generate` i `_streamResponseChunks`. Obie metody podają `super` opcje z `signal: AbortSignal.any([...wywołania, AbortSignal.timeout(timeoutMs)])`. Metoda `_lc_name`/`static lc_name()` zostaje jak w klasie bazowej, żeby serializacja i trace'y w S-08 widziały `ChatOpenRouter`.

#### 5. Rdzeń na ustawieniach ról

**File**: `src/composition.ts`

**Intent**: `createModels` buduje każdy model z `modelRoleSettings`, a nie z samego `MODEL_TIMEOUT_MS`.

**Contract**:
- `agent` i `utility` dostają rolę `main`;
- `summary` dostaje rolę `summary`;
- `fallback` dostaje rolę `fallback`.

Liczba ponowień zostaje bez zmian. `CoreModels` się nie zmienia.

#### 6. Przykładowa konfiguracja

**File**: `.env.example`

**Intent**: Zakomentowane przykłady pokazują datowane snapshoty zamiast aliasów i każdą nową zmienną.

**Contract**:
- `MODEL=openai:gpt-4.1-mini-2025-04-14`;
- komentarze z przykładami `anthropic:claude-sonnet-4-5-20250929` i `openrouter:openai/gpt-4.1-mini`;
- `*_MAX_TOKENS` z wartościami domyślnymi;
- `*_TIMEOUT_MS` puste z komentarzem „Puste = MODEL_TIMEOUT_MS”.

Przed zapisem sprawdź na stronach dostawców, że snapshoty istnieją. `EMBEDDING_MODEL` zostaje bez zmian.

#### 7. Testy

**Files**:
- `tests/unit/config/env.test.ts`
- `tests/unit/models/roles.test.ts` (nowy)
- `tests/unit/models/create-chat-model.test.ts`
- `tests/unit/models/timed-chat-openrouter.test.ts` (nowy)

**Intent**: Przypiąć wartości domyślne, rozwiązanie pustych timeoutów, przekazanie `maxTokens` i działanie timeoutu OpenRoutera.

**Contract**:
- `loadEnv` przyjmuje domyślne `MODEL_MAX_TOKENS=1024`. Puste `SUMMARY_TIMEOUT_MS` równa się `MODEL_TIMEOUT_MS`. `MODEL_MAX_TOKENS=0` daje błąd.
- `modelRoleSettings` zwraca poprawne trójki dla 4 ról oraz `null` dla `fallback` bez spec.
- `createChatModel` ustawia `model.maxTokens` dla `openai`, `anthropic` i `openrouter`. `openrouter` jest instancją `TimedChatOpenRouter`.
- `TimedChatOpenRouter` z `baseURL` lokalnego serwera `node:http`, który nie odpowiada, i `timeoutMs: 300` przerywa `invoke` w mniej niż 2 s błędem o nazwie `TimeoutError`. Zewnętrzny `signal` nadal przerywa wcześniej.

### Success Criteria:

#### Automated Verification:

- Testy env, ról, fabryki i podklasy OpenRoutera najpierw FAIL, potem PASS: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run model:check` z prawdziwym kluczem i datowanym snapshotem z `.env.example` dostaje odpowiedź

**Implementation Note**: Po zielonej bramce zatrzymaj się na ręcznym potwierdzeniu, zanim przejdziesz dalej.

---

## Faza 2: Koszt i błędy

### Overview

Czyste funkcje kosztu (z zadania 11.3, bez Prometheusa), rejestr użycia z licznikiem braków `usage_metadata` w rdzeniu i jeden kod HTTP dla timeoutu modelu.

### Changes Required:

#### 1. Tabela cen i `estimateCostUsd`

**File**: `src/observability/model-prices.ts` (nowy)

**Intent**: Liczyć koszt wywołania w USD według cen za 1M tokenów. Tokeny `cache_read` są wliczone w wejście i mają osobną cenę.

**Contract**: jak w zadaniu 11.3 (`etap-11-uzupelnienia-ogloszenia.md:312-315`), z kluczem jako pełny spec:

```ts
interface ModelPrice { inputUsdPerMTok: number; cachedInputUsdPerMTok: number; outputUsdPerMTok: number }
interface ModelPriceTable { asOf: string; source: string; models: Readonly<Record<string, ModelPrice>> }
const DEFAULT_MODEL_PRICES: ModelPriceTable; // klucze: spec z .env.example, np. "openai:gpt-4.1-mini-2025-04-14"
function estimateCostUsd(prices: ModelPriceTable, spec: string, usage: ModelUsage): number | null;
// koszt = ((input − cacheRead) × in + cacheRead × cachedIn + output × out) / 1_000_000; nieznany spec → null
```

`DEFAULT_MODEL_PRICES` obejmuje snapshoty z `.env.example`. Ceny przepisz z cennika dostawcy w dniu implementacji, z `asOf` (data) i `source` (URL cennika).

#### 2. Rejestr użycia modelu

**File**: `src/observability/model-usage.ts` (nowy)

**Intent**: Z odpowiedzi modelu wyciągnąć tokeny i koszt. Brak `usage_metadata` daje warn i zwiększa licznik, a nie zera. Etap 17 przepnie licznik na metrykę bez zmiany miejsc wywołania.

**Contract**:
- `interface ModelUsage { inputTokens: number; outputTokens: number; cacheReadTokens: number }`.
- `createUsageRecorder(deps: { logger: Logger; prices: ModelPriceTable }): UsageRecorder`.
- `UsageRecorder.record(spec: string, message: AIMessage, requestId: string): { usage: ModelUsage | null; costUsd: number | null }`.
- Licznik tylko do odczytu `UsageRecorder.missingUsageTotal: number`.
- Bez `usage_metadata` metoda zwraca `{ usage: null, costUsd: null }`, zwiększa licznik i loguje `warn` z `{ requestId, model: spec }` i komunikatem `model usage missing`.
- Spec bez ceny zwraca `costUsd: null` i loguje `warn` `model price missing`, jeden raz na spec.
- Brak `input_token_details.cache_read` to 0.

#### 3. Rejestr w rdzeniu

**File**: `src/composition.ts`

**Intent**: Jeden rejestr na proces, dostępny dla serwisów Nest i skryptów.

**Contract**:
- `Core` dostaje `readonly usage: UsageRecorder`.
- `CoreOverrides` dostaje `prices?: ModelPriceTable`.
- `close()` loguje `missingUsageTotal` w wpisie `core closed`.

#### 4. Timeout dostawcy jako `RUN_TIMEOUT`

**File**: `src/errors/app-error.ts`

**Intent**: Klient dostaje ten sam kod 504 za przekroczenie czasu, niezależnie od dostawcy i od tego, czy limit przerwał próbę, czy cały bieg.

**Contract**: w `classify`, przed regułą `APIConnection*`, `name === "APIConnectionTimeoutError"` daje `AppError("RUN_TIMEOUT", "Run timed out")`. Zaktualizuj komentarz z numeracją reguł.

#### 5. Testy

**Files**:
- `tests/unit/observability/model-prices.test.ts` (nowy)
- `tests/unit/observability/model-usage.test.ts` (nowy)
- `tests/unit/errors/app-error.test.ts`

**Intent**: Przypadki z zadania 11.3 oraz zachowanie przy braku danych.

**Contract**:
- Tabela `{ m: { 0.4, 0.1, 1.6 } }` z `{ inputTokens: 1_000_000, cacheReadTokens: 500_000, outputTokens: 1_000_000 }` daje `toBeCloseTo(1.85, 6)`. Nieznany spec daje `null`.
- `DEFAULT_MODEL_PRICES` ma wpis dla każdego `MODEL*` z `.env.example`. Test czyta plik.
- `record` z `usage_metadata { input_tokens: 100, output_tokens: 20, input_token_details: { cache_read: 50 } }` zwraca `cacheReadTokens: 50` i koszt.
- `record` bez `usage_metadata` zwraca `null`, licznik rośnie o 1, a warn trafia do loggera (pino z `destination` w pamięci).
- `toAppError({ name: "APIConnectionTimeoutError" })` daje `RUN_TIMEOUT` i 504. `{ name: "APIConnectionError" }` nadal daje `UPSTREAM_UNAVAILABLE`.

### Success Criteria:

#### Automated Verification:

- Testy cen, rejestru użycia i `toAppError` najpierw FAIL, potem PASS: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

---

## Faza 3: Endpoint `POST /v1/chat`

### Overview

Funkcja odpowiedzi w rdzeniu, moduł Nest z kontrolerem i serwisem, walidacja długości, limit czasu biegu, log kosztu oraz nadpisania rdzenia w testach HTTP.

### Changes Required:

#### 1. Odpowiedź modelu w rdzeniu

**File**: `src/agents/chat-reply.ts` (nowy)

**Intent**: Kod LangChain poza Nest (ADR 0002). W S-02 agent zastąpi wywołanie modelu w tym samym miejscu.

**Contract**:
- Sygnatura: `replyOnce(deps: { model: BaseChatModel; spec: string; usage: UsageRecorder }, message: string, opts: { requestId: string; signal: AbortSignal }): Promise<{ reply: string; usage: ModelUsage | null; costUsd: number | null }>`.
- Wywołuje `model.invoke([new HumanMessage(message)], { signal })`.
- `reply` to tekst odpowiedzi (`AIMessage.text`).
- Bez promptu systemowego i bez historii.

#### 2. Moduł czatu w Nest

**Files**:
- `src/api/chat/chat.module.ts` (nowy)
- `src/api/chat/chat.controller.ts` (nowy)
- `src/api/chat/chat.service.ts` (nowy)
- `src/api/chat/dto.ts` (nowy)

**Intent**: `POST /v1/chat` przyjmuje `{ message }`, woła `replyOnce` z `core.models.utility` i `RUN_TIMEOUT_MS`, loguje koszt i zwraca `{ reply }`.

**Contract**:
- `chatBodySchema(maxChars: number) = z.object({ message: z.string().trim().min(1).max(maxChars) })`. Kontroler buduje go z `env.MAX_INPUT_CHARS` i waliduje przez `ZodValidationPipe`.
- Kontroler przekazuje `req.id` jako `requestId`.
- `ChatService.reply(message: string, requestId: string): Promise<{ reply: string }>`. Sygnał to `AbortSignal.timeout(env.RUN_TIMEOUT_MS)`.
- Po sukcesie serwis loguje `core.logger.info({ requestId, model: env.MODEL, usage, costUsd, durationMs }, "chat reply")`.
- Błędy przechodzą do `AppExceptionFilter` bez opakowania.
- Odpowiedź ma status `200 { reply: string }`.

#### 3. Nadpisania rdzenia przez moduły

**Files**:
- `src/api/core.module.ts`
- `src/api/app.module.ts`
- `src/api/main.ts`
- `tests/support/http-app.ts`

**Intent**: Test HTTP podstawia `fakeModel()` przez istniejące `CoreOverrides`, bez prawdziwego dostawcy.

**Contract**:
- `CoreModule.forRoot(overrides?: CoreOverrides): DynamicModule` (global) i `AppModule.forRoot(overrides?: CoreOverrides): DynamicModule`, który importuje `ChatModule`.
- `main.ts` woła `AppModule.forRoot()`.
- `startTestApp({ ..., core?: CoreOverrides })` przekazuje nadpisania. Istniejące testy health i błędów przechodzą bez zmian.

#### 4. Testy

**Files**:
- `tests/unit/agents/chat-reply.test.ts` (nowy)
- `tests/unit/api/chat.test.ts` (nowy)

**Intent**: Zachowanie endpointu przez `fetch` na prawdziwej aplikacji z `fakeModel()`.

**Contract**:
- `replyOnce` z `fakeModel().respond(new AIMessage({ content: "Hej", usage_metadata }))` zwraca `reply` i koszt dla ceny z testowej tabeli.
- `POST /v1/chat {"message":"Cześć"}` daje `200 {"reply":"Hej"}` i nagłówek `x-request-id`.
- `{"message":"   "}` i wiadomość dłuższa o 1 znak od `MAX_INPUT_CHARS` dają `400 VALIDATION_FAILED`, a fake model nie został wywołany.
- Brak `message` daje 400.
- Model rzucający `{ name: "APIConnectionTimeoutError" }` daje `504 RUN_TIMEOUT` z `requestId` w body.
- Model rzucający błąd ze `status: 429` daje `503 UPSTREAM_UNAVAILABLE`.
- Model bez `usage_metadata` daje 200, a `core.usage.missingUsageTotal` rośnie o 1.

### Success Criteria:

#### Automated Verification:

- Testy `replyOnce` i endpointu najpierw FAIL, potem PASS: `npm test`
- Istniejące testy health, błędów i architektury nadal przechodzą: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run build && npm start` z prawdziwym kluczem, potem `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -d '{"message":"Cześć"}'` zwraca `{"reply":...}`, a log ma `chat reply` z `costUsd` różnym od `null`. Wynik zapisz w tym planie.

**Implementation Note**: Po zielonej bramce zatrzymaj się na ręcznym potwierdzeniu.

---

## Testing Strategy

### Unit Tests:

- Env: domyślne i rozwiązane wartości ról, zakresy.
- Fabryka: `maxTokens` u 3 dostawców, timeout OpenRoutera na lokalnym serwerze.
- Koszt: przypadki z 11.3, `cache_read`, nieznany spec, pokrycie `.env.example` przez `DEFAULT_MODEL_PRICES`.
- Rejestr: brak `usage_metadata` liczony i logowany.
- Błędy: `APIConnectionTimeoutError` → 504, reszta reguł bez zmian.
- HTTP: sukces, walidacja, 504, 503 i brak `usage`, wszystko na `fakeModel()`.

Wszystkie testy działają bez sieci i kluczy (`fakeModel()`, `testEnv()`). Serwer `node:http` słucha na `127.0.0.1`.

### Manual Testing Steps:

1. `npm run model:check` z datowanym snapshotem (Faza 1).
2. `npm run build && npm start`, potem `curl` z Fazy 3. Sprawdź `reply` i wpis `chat reply` w logu.
3. `curl` z pustą wiadomością daje 400, a log nie ma `chat reply`.

## Performance Considerations

Jedno wywołanie modelu na żądanie, ograniczone przez `MODEL_MAX_TOKENS`, `MODEL_TIMEOUT_MS` (na próbę) i `RUN_TIMEOUT_MS` (na bieg). Licznik w pamięci nie ma kosztu I/O.

## Migration Notes

Nowe zmienne mają wartości domyślne albo rozwiązują się do `MODEL_TIMEOUT_MS`, więc istniejące `.env` działają bez zmian. `createChatModel` wymaga teraz `maxTokens`. Jedyne miejsce wywołania to `src/composition.ts`. `scripts/model-check.ts` idzie przez `createCore`, więc dostaje ustawienia ról bez zmian.

## References

- Roadmapa: `context/foundation/roadmap.md` (S-01, MS-03)
- Etap 3: `docs/PLAN-ALTERNATYWNY.md:67-74`
- Zadanie 11.3: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:285-412`
- Ustalenia 52–53: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:48-49`
- Zadanie 1.1 (fabryka, test timeoutu): `docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md:10-35`
- Zadanie 10.7 (`requestId`): `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md:370-419`
- Wzorzec testu HTTP: `tests/unit/api/health.test.ts`, `tests/support/http-app.ts`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Role modeli

#### Automated

- [x] 1.1 Testy env, ról, fabryki i podklasy OpenRoutera najpierw FAIL, potem PASS: `npm test` — 3959e31
- [x] 1.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 3959e31

#### Manual

- [ ] 1.3 `npm run model:check` z prawdziwym kluczem i datowanym snapshotem z `.env.example` dostaje odpowiedź

### Phase 2: Koszt i błędy

#### Automated

- [x] 2.1 Testy cen, rejestru użycia i `toAppError` najpierw FAIL, potem PASS: `npm test` — 06bb154
- [x] 2.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 06bb154

### Phase 3: Endpoint `POST /v1/chat`

#### Automated

- [x] 3.1 Testy `replyOnce` i endpointu najpierw FAIL, potem PASS: `npm test` — a79b19e
- [x] 3.2 Istniejące testy health, błędów i architektury nadal przechodzą: `npm test` — a79b19e
- [x] 3.3 Bramka zielona: `npm run typecheck && npm run lint && npm test` — a79b19e

#### Manual

- [ ] 3.4 `npm run build && npm start` z prawdziwym kluczem, potem `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -d '{"message":"Cześć"}'` zwraca `{"reply":...}`, a log ma `chat reply` z `costUsd` różnym od `null`
