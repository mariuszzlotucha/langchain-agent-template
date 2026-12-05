# Testy automatyczne dla F-01 i F-02: Implementation Plan

## Overview

F-01 (szkielet Nest) i F-02 (wymienny dostawca modelu) powstały bez testów. Ten plan dopisuje do nich testy w Vitest (roadmap S-00, `docs/PLAN-ALTERNATYWNY.md`, etap 2b), zanim dojdzie pierwsze wywołanie modelu w S-01. Bez nowych pakietów. Kod produkcyjny zmienia się w jednym miejscu: redakcja klucza wychodzi z `scripts/model-check.ts` do osobnego pliku, żeby test mógł ją zaimportować.

## Current State Analysis

- Testy: 3 pliki (`tests/unit/architecture.test.ts`, `tests/unit/config/env.test.ts`, `tests/unit/errors/app-error.test.ts`). Brak testów `src/api/`, `src/models/` i `scripts/`.
- `vitest.config.ts`: projekt `unit` bierze `tests/**/*.test.ts` poza `tests/integration/**`. `npm test` uruchamia tylko ten projekt.
- API: `GET /v1/health` i `GET /v1/ready` (`src/api/health/health.controller.ts:149-161`). `configureApp` (`src/api/configure-app.ts:30-35`) ustawia prefiks `v1`, parser JSON 64 KB, wyłącza `x-powered-by` i podpina `AppExceptionFilter`.
- `CoreModule` buduje rdzeń z `loadEnv(process.env)` (`src/api/core.module.ts:55`). Test musi więc ustawić `process.env`, bo nie da się wstrzyknąć `Env` bez zmiany kodu.
- Żaden endpoint produkcyjny nie rzuca `AppError` ani nie używa `ZodValidationPipe`.
- `createChatModel` (`src/models/create-chat-model.ts:605-630`): `openai` i `anthropic` idą przez `initChatModel`, `openrouter` przez `new ChatOpenRouter`.
- `createEmbeddings` (`src/models/create-embeddings.ts:642-661`): `openai` i `openrouter` przez `OpenAIEmbeddings`, `anthropic` odrzucony. `openrouter` bez klucza rzuca błąd.
- `loadEnv` wymaga klucza tylko dla dostawców z `MODEL*` i `EMBEDDING_MODEL`, i tylko poza `NODE_ENV=test` (`src/config/env.ts:455-467`).
- `scripts/model-check.ts:876-883`: `redactKeys` nie jest eksportowana, czyta `process.env`, a plik kończy się `await main()`. Import skryptu w teście uruchomiłby wywołanie modelu.
- Reguła „pakiety dostawców tylko w `src/models`” jest w `ARCHITECTURE_RULES` (`tests/support/import-graph.ts`), ale żaden test jej nie łamie.

## Desired End State

`npm run typecheck && npm run lint && npm test` jest zielone i obejmuje wszystkie przypadki z etapu 2b. Każde celowe zepsucie z listy w danej fazie daje czerwony test, a po cofnięciu znowu zielony. Testy działają bez sieci i bez prawdziwych kluczy.

### Key Discoveries:

- Próba z 2026-12-05 (usunięta po sprawdzeniu): `NestFactory.create(AppModule, { bodyParser: false, logger: false })` + `configureApp` + `app.listen(0, "127.0.0.1")` + `fetch` działa pod Vitest 5.1.2 z dekoratorami. Wyniki: health `200 {"status":"ok"}`, ready `200 {"status":"ready"}`, nieznana ścieżka `404` z `requestId` równym nagłówkowi `x-request-id`, body 70 KB → `413 PAYLOAD_TOO_LARGE`, `{bad` → `400 VALIDATION_FAILED`. `@nestjs/testing` nie jest potrzebny.
- `initChatModel` zwraca `ConfigurableModel`, a nie `ChatOpenAI`/`ChatAnthropic`. Klasę i pola widać w `await model._getModelInstance()`, które jest publiczne w `node_modules/langchain/dist/chat_models/universal.d.ts:172`.
- Gdzie leżą opcje po `createChatModel(spec, { timeoutMs: 1234, maxRetries: 3, apiKey })` (sprawdzone próbą):
  - `ChatOpenAI.timeout === 1234`;
  - `ChatAnthropic.clientOptions.timeout === 1234`;
  - `ChatOpenRouter` nie ma pola timeout (udokumentowane w `create-chat-model.ts:625`);
  - `maxRetries` jest w `caller.maxRetries === 3` u każdej z trzech klas;
  - `apiKey` jest polem instancji.
- `AsyncCaller.maxRetries` (`@langchain/core/dist/utils/async_caller.d.ts:47`) i `OpenAIEmbeddings.clientConfig` (`@langchain/openai/dist/embeddings.d.ts:77`) są `protected`. Test czyta je przez `Reflect.get`, bez `any` (Biome ma `noExplicitAny: error`).
- `clientConfig` embeddingów OpenRoutera ma `baseURL: "https://openrouter.ai/api/v1"`, czyli `OPENROUTER_BASE_URL`. U `openai` nie ma `baseURL`.

## What We're NOT Doing

- Nowe pakiety, w tym `@nestjs/testing` i `supertest`.
- Zmiany w `src/` (kontrolery, `CoreModule`, fabryki, filtr). Testy sprawdzają obecne zachowanie.
- Timeout dla OpenRoutera: to S-01 (ustalenie 53).
- Rejestr `MODEL_PROVIDERS` jako źródło nazw zmiennych w `redactKeys`. Wydzielenie nie zmienia zachowania: lista `API_KEY_VARS` zostaje w skrypcie.
- Gałąź `res.headersSent` w `AppExceptionFilter` (strumień SSE). Test dojdzie w S-03 razem ze strumieniem.
- Testy integracyjne z Postgresem i prawdziwe wywołania modelu (`model:check` zostaje ręczny).
- Zmiany w CI: `.github/workflows/ci.yml` już uruchamia `npm test`.

## Implementation Approach

Trzy fazy, od najtańszych testów czystych funkcji do testów HTTP:

1. Modele i env: czyste funkcje i konstruktory, bez portu.
2. Redakcja i granice: jedno wydzielenie w `scripts/` i dopisane przypadki w istniejącym teście architektury.
3. API Nest: wspólny helper uruchamiający aplikację na porcie 0 i testy przez `fetch`. Mapowanie kodów w filtrze i `ZodValidationPipe` sprawdza kontroler testowy w `tests/`, dołożony obok `AppModule`.

Każda faza kończy się bramką i commitem w formacie Conventional Commits. Kroki „napisz test” i „najpierw FAIL” obowiązują tam, gdzie da się je zastosować: przy testach istniejącego kodu „najpierw FAIL” to celowe zepsucie z listy fazy.

**Warunki wstępne przed implementacją (decyzja użytkownika, kolejność z `CLAUDE.md`):**

1. `/10x-test-plan` zapisuje `context/foundation/test-plan.md`. Jego pierwszy etap wdrożenia wskazuje istniejącą zmianę `foundation-tests` i nie otwiera nowej.
2. `/10x-configure-hook` podpina bramkę `npm run typecheck && npm run lint && npm test` jako hook.
3. Dopiero potem `/goal` z `/10x-goal-implement foundation-tests`.

## Critical Implementation Details

- **Kolejność w helperze aplikacji.** `vi.stubEnv` musi być przed `NestFactory.create`, bo fabryka `CORE` czyta `process.env` podczas tworzenia modułu. Stub ustawia wszystkie zmienne z `testEnvSource()` oraz `LOG_LEVEL=fatal` i `LANGSMITH_TRACING=false`. Bez tego zmienne z powłoki (np. `LANGSMITH_TRACING=true`) mogą zepsuć `loadEnv`. Sprzątanie (`app.close()` i `vi.unstubAllEnvs()`) idzie w `afterAll`/`afterEach`. Pierwszy import pliku z helperem to `reflect-metadata`.
- **Klucz poza trybem testowym.** Testy wymagania klucza ustawiają `NODE_ENV: "development"`, bo w `test` `loadEnv` pomija tę kontrolę.

## Phase 1: Modele i env

### Overview

Testy rejestru dostawców, obu fabryk i reguły kluczy w `loadEnv`. Bez portu i bez sieci.

### Changes Required:

#### 1. Rejestr i parsowanie specyfikacji

**File**: `tests/unit/models/providers.test.ts` (nowy)

**Intent**: Pilnuje formatu `<dostawca>:<model>`, który wybiera dostawcę z konfiguracji.

**Contract**: `parseModelSpec`:
- `openai:gpt-4.1-mini` → `{ provider: "openai", model: "gpt-4.1-mini" }`;
- `openrouter:anthropic/claude-sonnet-4.5` zachowuje ścieżkę modelu (podział na pierwszym `:`);
- brak `:` → błąd `Model spec must match provider:model`;
- nieznany prefiks (`foo:x`) → błąd `Unknown model provider`, a komunikat nie zawiera `foo`.

`apiKeyFor(env, spec)` zwraca klucz z pola dostawcy, np. `OPENROUTER_API_KEY` dla `openrouter:…`. `isModelProvider` odrzuca klucze prototypu (`toString`).

#### 2. Fabryka modelu czatu

**File**: `tests/unit/models/create-chat-model.test.ts` (nowy)

**Intent**: Sprawdza, że każdy dostawca dostaje właściwą klasę oraz że `timeoutMs`, `maxRetries` i `apiKey` dochodzą do niej.

**Contract**: dla `openai`, `anthropic` i `openrouter` z `{ timeoutMs: 1234, maxRetries: 3, apiKey: "sk-test-key" }`:
- `openai`: instancja z `_getModelInstance()` to `ChatOpenAI`, `timeout === 1234`;
- `anthropic`: `ChatAnthropic`, `clientOptions.timeout === 1234`;
- `openrouter`: wynik to bezpośrednio `ChatOpenRouter`, a `model` to `anthropic/claude-sonnet-4.5`;
- u wszystkich `caller.maxRetries === 3` (przez `Reflect.get`) i `apiKey === "sk-test-key"`;
- `temperature` przekazana tylko wtedy, gdy podana.

Klasy importuje test z pakietów dostawców. Reguła architektury dotyczy `src/`, więc w `tests/` jest to dozwolone. Bez wywołań `invoke`.

#### 3. Fabryka embeddingów

**File**: `tests/unit/models/create-embeddings.test.ts` (nowy)

**Intent**: Sprawdza wybór klasy, wymiar i kierowanie OpenRoutera na jego API, a także że jego zapytania nie dostają klucza OpenAI.

**Contract**:
- `openai:text-embedding-3-small` → `OpenAIEmbeddings`, `model` i `dimensions` z opcji, bez `baseURL` w `clientConfig`;
- `openrouter:openai/text-embedding-3-small` z kluczem → `clientConfig.baseURL === OPENROUTER_BASE_URL`;
- `openrouter:…` bez `apiKey` → błąd `OPENROUTER_API_KEY is required for openrouter embeddings`;
- `anthropic:…` → błąd `Provider anthropic has no embeddings`.

#### 4. Klucze tylko dla użytych dostawców

**File**: `tests/unit/config/env.test.ts` (rozszerzenie)

**Intent**: Dopisuje przypadki z etapu 2b do istniejącego `describe("loadEnv")`.

**Contract** (wszystkie z `NODE_ENV: "development"`):
- `MODEL=openrouter:…` i `EMBEDDING_MODEL=openrouter:…` z `OPENROUTER_API_KEY`, bez `OPENAI_API_KEY` → przechodzi;
- `MODEL=anthropic:…` bez `ANTHROPIC_API_KEY` → `ConfigError` z `ANTHROPIC_API_KEY: is required for provider anthropic`;
- `FALLBACK_MODEL=anthropic:…` przy `MODEL=openai:…` wymaga też `ANTHROPIC_API_KEY`;
- `EMBEDDING_MODEL=anthropic:…` → `provider has no embeddings`;
- `MODEL` pusty albo brak → `MODEL: is required` (brak wartości domyślnej);
- nieznany prefiks w `SUMMARY_MODEL` → `has unknown provider`;
- puste `SUMMARY_MODEL` i `JUDGE_MODEL` przyjmują `MODEL`.

### Success Criteria:

#### Automated Verification:

- Bramka zielona: `npm run typecheck && npm run lint && npm test`
- Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: usunięcie wpisu `openrouter` z `MODEL_PROVIDERS`, zamiana `timeout: timeoutMs` na stałą w gałęzi `openai`, usunięcie `configuration: { baseURL }` w `createEmbeddings`

---

## Phase 2: Redakcja i granice

### Overview

Wydzielenie redakcji klucza z `model:check` do czystej funkcji z testami oraz przypadek łamiący regułę pakietów dostawców.

### Changes Required:

#### 1. Wydzielenie redakcji

**File**: `scripts/redact-keys.ts` (nowy), `scripts/model-check.ts`

**Intent**: Test musi zaimportować redakcję bez uruchamiania `main()`. Funkcja dostaje klucze jako argument, więc test nie dotyka `process.env`. Zachowanie `model:check` się nie zmienia.

**Contract**:
- `export function redactKeys(text: string, keys: Readonly<Record<string, string | undefined>>): string`.
- Najpierw każda niepusta wartość z `keys` zamienia się na `[<NAZWA>]`, potem każdy token pasujący do `/\S*\*{3,}\S*/g` na `[masked key]`.
- Komentarz z przykładem formatu OpenAI przechodzi razem z funkcją.
- `model-check.ts` importuje ją (`./redact-keys.js`). Mapę kluczy buduje z `API_KEY_VARS` i `process.env` w jednym miejscu, a `describeError` i `print` wołają ją jak dotąd.

#### 2. Testy redakcji

**File**: `tests/unit/scripts/redact-keys.test.ts` (nowy)

**Intent**: Pilnuje poprawki z `swappable-model-provider-verification` (ogon zamaskowanego klucza).

**Contract**:
- pełna wartość klucza → `[OPENAI_API_KEY]`;
- `401 Incorrect API key provided: sk-fake-**********E123.` → wynik zawiera `[masked key]`, a nie zawiera `E123` ani `sk-fake`;
- pusta i nieustawiona wartość w `keys` niczego nie podmienia (pusty ciąg nie zjada tekstu);
- tekst bez sekretów i bez `***` wraca bez zmian;
- dwa różne klucze w jednym tekście są podmienione oba.

#### 3. Przypadki reguły pakietów dostawców

**File**: `tests/unit/architecture.test.ts` (rozszerzenie `describe("findViolations")`)

**Intent**: Reguła ma przypadek, który ją łamie, więc jej usunięcie albo zepsucie wzorca daje czerwony test.

**Contract**:
- `src/agents/a.ts` z `import { ChatOpenAI } from "@langchain/openai"` → `['src/agents/a.ts: "@langchain/openai" (pakiety dostawców tylko w src/models)']`;
- podścieżka `@langchain/anthropic/…` w `src/api/` jest też zgłaszana;
- `@langchain/openrouter` w `src/composition.ts` jest zgłaszany;
- `src/models/x.ts` z `@langchain/openai` → `[]`;
- `@langchain/core/…` w `src/agents/` → `[]` (wspólny rdzeń to nie pakiet dostawcy).

### Success Criteria:

#### Automated Verification:

- Bramka zielona: `npm run typecheck && npm run lint && npm test`
- Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: `\*{3,}` zmienione na `\*{30,}` w `redactKeys`, usunięcie reguły pakietów dostawców z `ARCHITECTURE_RULES`

#### Manual Verification:

- `npm run model:check` z `OPENAI_API_KEY=sk-fake-SECRETVALUE123` kończy się kodem 1, a wyjście zawiera `[masked key]` i nie zawiera `SECRETVALUE123` ani `E123` (jak przed wydzieleniem)

---

## Phase 3: API Nest

### Overview

Helper uruchamiający prawdziwą aplikację na porcie 0 i testy HTTP przez `fetch` dla przypadków z ręcznego sprawdzenia F-01, filtra błędów i pipe walidacji.

### Changes Required:

#### 1. Helper aplikacji testowej

**File**: `tests/support/http-app.ts` (nowy)

**Intent**: Jedno miejsce, które buduje aplikację tak jak `main.ts`, żeby kolejne wycinki (S-01 i dalej) dopisywały testy endpointów bez powtarzania startu.

**Contract**:
- `startTestApp(options?: { controllers?: Type[]; env?: Record<string, string> }): Promise<{ url: string; close(): Promise<void> }>`.
- Najpierw `vi.stubEnv` dla `testEnvSource()`, `LOG_LEVEL=fatal`, `LANGSMITH_TRACING=false` i `options.env`.
- Potem `NestFactory.create<NestExpressApplication>(root, { bodyParser: false, logger: false, abortOnError: false })`, gdzie `root` to `AppModule` albo, gdy są `controllers`, moduł testowy `@Module({ imports: [AppModule], controllers })`.
- Następnie `configureApp(app)` i `listen(0, "127.0.0.1")`. `url` pochodzi z `app.getUrl()`.
- `close()` zamyka aplikację i woła `vi.unstubAllEnvs()`.
- Pierwszy import: `reflect-metadata`.

#### 2. Health i ready

**File**: `tests/unit/api/health.test.ts` (nowy)

**Intent**: Liveness i readiness odpowiadają tak, jak opisuje F-01.

**Contract**:
- `GET /v1/health` → `200`, body `{"status":"ok"}`, brak nagłówka `x-powered-by`;
- `GET /v1/ready` → `200`, body `{"status":"ready"}`;
- `GET /health` bez prefiksu → `404`.

#### 3. Błędy HTTP i request id

**File**: `tests/unit/api/errors.test.ts` (nowy)

**Intent**: Koperta błędu `{ error: { code, message, requestId } }` i spójność `requestId` z nagłówkiem.

**Contract**:
- nieznana ścieżka → `404`, `code: "NOT_FOUND"`, `message: "Not found"`, `requestId` równe nagłówkowi `x-request-id`;
- poprawny przychodzący `x-request-id` (np. `abcdefgh123`) wraca w nagłówku i w `requestId`;
- niepoprawny (`bad id!` albo krótszy niż 8 znaków) zostaje zastąpiony UUID;
- brak nagłówka → UUID w nagłówku i w body;
- `POST` z body JSON ponad 64 KB → `413`, `code: "PAYLOAD_TOO_LARGE"`, z nagłówkiem `x-request-id` równym `requestId`;
- `POST` z `{bad` i `content-type: application/json` → `400`, `code: "VALIDATION_FAILED"`, `message: "Invalid input"`, bez tekstu parsera w body.

#### 4. Filtr i pipe przez kontroler testowy

**File**: `tests/unit/api/exception-filter.test.ts` (nowy, z kontrolerem testowym w tym samym pliku albo w `tests/fakes/`)

**Intent**: Mapowanie każdego kodu `AppError` na status i maskowanie nieznanych błędów, na pełnym łańcuchu HTTP z globalnym filtrem z `configureApp`.

**Contract**: kontroler testowy podpięty przez `startTestApp({ controllers: [...] })` ma trzy trasy:
- `GET /v1/test/error/:code` rzuca `new AppError(code, "msg-<code>", { secretDetail: "x" })`. Test w pętli po `Object.entries(HTTP_STATUS)` sprawdza status, `code` i `message`, a w body nie ma `details` ani `secretDetail`.
- `GET /v1/test/boom` rzuca `new Error("db password=hunter2")`. Wynik: `500`, `code: "INTERNAL"`, `message: "Internal error"`, a w body nie ma `hunter2`.
- `POST /v1/test/echo` z `@Body(new ZodValidationPipe(z.object({ name: z.string().min(1) })))`. Poprawne body wraca jako echo, a `{ "name": "" }` i `{}` dają `400 VALIDATION_FAILED` bez `paths` w body.

### Success Criteria:

#### Automated Verification:

- Bramka zielona: `npm run typecheck && npm run lint && npm test`
- Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: `"ok"` zamienione na `"up"` w `health.controller.ts`, usunięcie `useGlobalFilters` z `configureApp`, limit `64kb` zmieniony na `1mb`, `requestId` w body filtra zastąpiony stałą

#### Manual Verification:

- `npm run build && npm start` i `curl -i localhost:3000/v1/health` → `200 {"status":"ok"}` (jak w F-01; testy nie zmieniają startu)

---

## Testing Strategy

### Unit Tests:

- Fazy 1 i 2: czyste funkcje i konstruktory klas dostawców, bez sieci i z fałszywymi kluczami.
- Faza 3: prawdziwa aplikacja Nest na `127.0.0.1` i porcie 0. Należy do projektu `unit`, bo nie potrzebuje Dockera, sieci zewnętrznej ani kluczy.

### Integration Tests:

- Brak. Postgres dochodzi w S-04.

### Manual Testing Steps:

1. `npm run model:check` z fałszywym kluczem OpenAI: kod 1, `[masked key]`, brak ogona klucza.
2. `npm run build && npm start`, potem `curl -i localhost:3000/v1/health`.

## Performance Considerations

Każdy plik testów HTTP startuje jedną aplikację w `beforeAll`, a nie jedną na test. Start trwa poniżej 1 s (próba: 1,1 s z importami).

## Migration Notes

Brak.

## References

- Roadmap: `context/foundation/roadmap.md`, S-00
- Zakres: `docs/PLAN-ALTERNATYWNY.md`, etap 2b
- Konwencje testów: `docs/plan-implementacji/README.md`, `docs/plan-implementacji/zasady.md`
- F-01: `context/archive/2026-12-03-nest-app-skeleton/plan.md`
- F-02: `context/archive/2026-12-03-swappable-model-provider/plan.md`
- Poprawka redakcji: `context/archive/2026-12-03-swappable-model-provider-verification/plan.md`
- Wzorzec testu reguł: `tests/unit/architecture.test.ts`
- Środowisko testowe: `tests/support/test-env.ts`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Modele i env

#### Automated

- [x] 1.1 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 82321ff
- [x] 1.2 Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: usunięcie wpisu `openrouter` z `MODEL_PROVIDERS`, zamiana `timeout: timeoutMs` na stałą w gałęzi `openai`, usunięcie `configuration: { baseURL }` w `createEmbeddings` — 82321ff

### Phase 2: Redakcja i granice

#### Automated

- [x] 2.1 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 90c184f
- [x] 2.2 Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: `\*{3,}` zmienione na `\*{30,}` w `redactKeys`, usunięcie reguły pakietów dostawców z `ARCHITECTURE_RULES` — 90c184f

#### Manual

- [ ] 2.3 `npm run model:check` z `OPENAI_API_KEY=sk-fake-SECRETVALUE123` kończy się kodem 1, a wyjście zawiera `[masked key]` i nie zawiera `SECRETVALUE123` ani `E123` (jak przed wydzieleniem)

### Phase 3: API Nest

#### Automated

- [x] 3.1 Bramka zielona: `npm run typecheck && npm run lint && npm test` — ebb5daf
- [x] 3.2 Celowe zepsucie daje czerwony test, a po cofnięciu znowu zielony: `"ok"` zamienione na `"up"` w `health.controller.ts`, usunięcie `useGlobalFilters` z `configureApp`, limit `64kb` zmieniony na `1mb`, `requestId` w body filtra zastąpiony stałą — ebb5daf

#### Manual

- [ ] 3.3 `npm run build && npm start` i `curl -i localhost:3000/v1/health` → `200 {"status":"ok"}` (jak w F-01; testy nie zmieniają startu)
