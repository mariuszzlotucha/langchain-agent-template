# Szkielet NestJS (F-01, etap 1 planu alternatywnego) Implementation Plan

## Overview

Pierwsza działająca aplikacja: NestJS 12 w `src/api/` nad minimalnym rdzeniem `createCore(env)`. Aplikacja buduje się przez `tsc`, startuje z `npm start` i odpowiada na `GET /v1/health` oraz `GET /v1/ready`. Konfigurację czyta przez `loadEnv`, a każdy błąd zamienia na `{ error: { code, message, requestId } }` przez `AppError`. Od tej zmiany każdy kolejny wycinek roadmapy sprawdzamy ręcznie: start aplikacji i `curl`.

## Current State Analysis

- `src/api/` jest pusty (`.gitkeep`). W `node_modules` nie ma `@nestjs/*`, `nestjs-pino` ani `reflect-metadata`.
- Skrypty `dev` i `start` w `package.json` wskazują nieistniejący `src/index.ts`. `build` to już `tsc -p tsconfig.build.json`.
- `tsconfig.json` nie ma flag dekoratorów. `biome.json` nie ma parsera dekoratorów parametrów ani override dla `useImportType`.
- Gotowe moduły:
  - `loadEnv(source)` i `ConfigError` z polem `issues` (`src/config/env.ts:124`).
  - `buildStartupSummary(env)` (`src/config/startup-summary.ts:20`).
  - `AppError`, `HTTP_STATUS` i `toAppError` (`src/errors/app-error.ts`).
- `loadEnv` wymaga `OPENAI_API_KEY` (poza `NODE_ENV=test`), `DATABASE_URL`, `API_KEY` i `REDACTION_HMAC_SECRET` (`src/config/env.ts:56-62`). Zostaje tak. Ręczne sprawdzenie wymaga `.env` z wartościami zastępczymi. Z bazą się nie łączymy, więc wystarczy poprawny adres.
- Zadanie 7.1 głównego planu (`docs/PLAN-IMPLEMENTACJI.md:1444-1529`) opisuje bootstrap nad pełnym `createCore` z zadania 1.3. Nie mamy jeszcze modeli (1.1) ani tracingu (1.2), więc rdzeń w tej zmianie jest minimalny.

## Desired End State

- `npm run build && npm start` z wypełnionym `.env` startuje aplikację na `PORT`. W logu jest podsumowanie konfiguracji bez sekretów.
- `curl localhost:3000/v1/health` zwraca `200 {"status":"ok"}`, a `curl localhost:3000/v1/ready` zwraca `200 {"status":"ready"}`.
- Nieznana trasa zwraca `404 {"error":{"code":"NOT_FOUND","message":…,"requestId":…}}` z nagłówkiem `x-request-id`.
- Body JSON większe niż 64 KB zwraca `413` z kodem `PAYLOAD_TOO_LARGE`.
- Zepsuty JSON zwraca `400` z kodem `VALIDATION_FAILED`.
- `Ctrl+C` loguje zamknięcie rdzenia.
- Brak wymaganej zmiennej kończy proces kodem 1 i czytelną listą problemów z `ConfigError`.
- `npm run typecheck && npm run lint` przechodzi.

### Key Discoveries:

- Ustalenie 9: TS 7.0.2 emituje `design:paramtypes` także przy `verbatimModuleSyntax`. `import type` klasy cicho daje `Function` w metadanych i psuje DI (`docs/PLAN-IMPLEMENTACJI.md:84`).
- Ustalenie 10: Biome wymaga `javascript.parser.unsafeParameterDecoratorsEnabled`. Jego „safe fix” dla `useImportType` psuje DI, więc reguła jest wyłączona w `src/api/**` (`docs/PLAN-IMPLEMENTACJI.md:85`).
- Ustalenie 12: TS 7 nie ma API kompilatora, więc `@nestjs/cli` nie zadziała. Build robi `tsc`, a dev to `tsc --watch` + `node --watch-path` (`docs/PLAN-IMPLEMENTACJI.md:87`).
- `tsx` nie emituje metadanych dekoratorów, więc kod z `@nestjs/*` nigdy nie idzie przez `tsx` (Global Constraints).
- Peer dependencies sprawdzone w `npm view`. `nestjs-pino@5.3.2` przyjmuje `@nestjs/*` `^12.0.2`, `pino` `^10` i `pino-http` `^11`. `@nestjs/core@12.6.0` przyjmuje `reflect-metadata` `^0.2.0` i `rxjs` `^7.1.0`.
- Nest 12 sam opakowuje błędy body-parsera w `ExpressAdapter.mapException` (`@nestjs/platform-express/adapters/express-adapter.js:501-529`). Za duże body staje się `HttpException(413)`, a zepsuty JSON `BadRequestException`. Pole `type` (`entity.too.large`, `entity.parse.failed`) zostaje tylko w `cause.type`. Globalny filtr dostaje oba błędy (próba z 2026-12-03). `message` błędu 400 zawiera tekst parsera, np. „Expected property name or '}' in JSON at position 1”.

## What We're NOT Doing

- Modele, tracing LangSmith i pełny `Core` z zadania 1.3. Te pola dodają F-02, S-01 i S-08.
- `SELECT 1` w `/v1/ready`. Rdzeń nie ma jeszcze puli Postgresa, więc readiness zawsze zwraca `ready`. Sprawdzenie bazy dochodzi w S-04.
- Zmiana wymaganych zmiennych w `loadEnv`. Regułę klucza modelu zmienia F-02.
- Endpoint używający `ZodValidationPipe`. Pipe powstaje teraz, a ręcznie sprawdzimy go dopiero w S-01 (`POST /v1/chat`).
- Testy, `@nestjs/testing`, `supertest` i zmiany w `vitest.config.ts`. Decyzja z 2026-12-03: bez testów.
- `@nestjs/cli`, `@nestjs/config`, SWC (ustalenia 11–12).
- Uwierzytelnianie, limit żądań i idempotencja (S-09).
- Zmiany w README. Opis `src/http/` poprawia zadanie 9.2.

## Implementation Approach

Najpierw narzędzia i rdzeń bez frameworka, potem warstwa Nest. Rdzeń to `createCore(env, overrides?)` zwracający `{ env, logger, close }`. To podzbiór interfejsu z zadania 1.3, więc późniejsze zadania tylko dopisują pola. Nest opakowuje rdzeń jednym providerem `CORE`, jak w zadaniu 7.1. Logger tworzy `createLogger` w `src/observability/` według kontraktu z zadania 1.2. `nestjs-pino` dostaje gotową instancję z rdzenia. Konwencje z zadania 7.1 (skrypty, `configureApp`, filtr, `genReqId`) bierzemy bez zmian, z wyjątkami opisanymi w kontraktach.

## Critical Implementation Details

- **Kolejność w `main.ts`.** `import "reflect-metadata"` musi być pierwszym importem, przed `AppModule`. Inaczej dekoratory nie zapiszą metadanych.
- **Błąd konfiguracji przy starcie.** `loadEnv` rzuca `ConfigError` w fabryce providera `CORE`, czyli w trakcie `NestFactory.create`. Logger pino jeszcze wtedy nie istnieje. `main.ts` tworzy aplikację z `abortOnError: false` i łapie błąd. Dla `ConfigError` wypisuje `issues` na `stderr` po jednym w wierszu, a potem kończy proces kodem 1. Inne błędy przechodzą dalej bez zmian. Próba z 2026-12-03 potwierdziła, że `create` odrzuca dokładnie tę instancję `ConfigError` (działa `instanceof`, a `issues` są nietknięte). Wcześniej Nest opróżnia bufor logów i wypisuje błąd ze stosem przez własny `ConsoleLogger` (`[ExceptionHandler]`, kolorowo, nie JSON). To oczekiwane. Tekst zawiera tylko nazwy zmiennych i powody, bez wartości.
- **Błędy body-parsera.** Przychodzą do filtra jako `HttpException` 413 i 400 (Key Discoveries), więc obsługuje je ta sama reguła statusu co błędy Nest. Nie potrzeba osobnej reguły ani middleware błędów Express. Body nigdy nie zawiera `exception.message` z `HttpException`, bo przy 400 jest w nim tekst parsera.

## Phase 1: Narzędzia i minimalny rdzeń

### Overview

Pakiety, flagi i skrypty potrzebne Nest. Do tego dwa moduły rdzenia bez frameworka (logger i `createCore`) oraz ADR 0002. Na końcu fazy `typecheck`, `lint` i `build` przechodzą, ale aplikacja jeszcze nie startuje, bo nie ma `src/api/main.ts`. Commit: `chore(build): add NestJS toolchain, logger and minimal core (ADR 0002)`.

### Changes Required:

#### 1. Pakiety i skrypty

**File**: `package.json`, `package-lock.json`

**Intent**: Doinstaluj Nest i logger HTTP w wersjach przypiętych dokładnie. Skrypty `dev` i `start` mają wskazywać `dist/api/main.js` zamiast nieistniejącego `src/index.ts`.

**Contract**:
- `dependencies` += `"@nestjs/common": "12.6.0"`, `"@nestjs/core": "12.6.0"`, `"@nestjs/platform-express": "12.6.0"`, `"nestjs-pino": "5.3.2"`, `"pino-http": "11.0.0"`, `"reflect-metadata": "0.2.2"`, `"rxjs": "7.8.2"`.
- `devDependencies` += `"@types/express": "5.0.6"`, `"concurrently": "10.0.7"`.
- Skrypty (zadanie 7.1):
  - `"build": "tsc -p tsconfig.build.json"` (bez zmian);
  - `"build:watch": "tsc -p tsconfig.build.json --watch --preserveWatchOutput"`;
  - `"start": "node --enable-source-maps --env-file=.env dist/api/main.js"`;
  - `"start:watch": "node --enable-source-maps --env-file=.env --watch-path=dist dist/api/main.js"`;
  - `"dev": "npm run build && concurrently -k -n tsc,api \"npm:build:watch\" \"npm:start:watch\""`.
- Instalacja: `npm install --save-exact`. Nie uruchamiaj `npm audit fix --force`.

#### 2. TypeScript i Biome

**File**: `tsconfig.json`, `biome.json`

**Intent**: Włącz dekoratory z metadanymi dla DI Nest. W Biome włącz parser dekoratorów parametrów i wyłącz w `src/api/**` regułę, której poprawka zamienia import klasy na `import type` (ustalenia 9–10).

**Contract**:
- `tsconfig.json`: `"experimentalDecorators": true`, `"emitDecoratorMetadata": true`. `verbatimModuleSyntax` zostaje.
- `biome.json`:
  - `"javascript": { "parser": { "unsafeParameterDecoratorsEnabled": true }, … }` (obok istniejącego `formatter`);
  - `"overrides": [{ "includes": ["src/api/**"], "linter": { "rules": { "style": { "useImportType": "off" } } } }]`.

#### 3. Logger

**File**: `src/observability/logger.ts`

**Intent**: Jedyne miejsce, które tworzy logger pino. Rdzeń, Nest i później skrypty używają tej samej konfiguracji. Kontrakt jak w zadaniu 1.2, bez reszty tego zadania (redakcja PII, LangSmith).

**Contract**: `createLogger(env: Pick<Env, "LOG_LEVEL">, destination?: DestinationStream): Logger` (typy z `pino`):
- `level: env.LOG_LEVEL`;
- `redact: { paths: ["req.headers.authorization", "req.headers.cookie", "*.apiKey", "*.password", "*.secret"], censor: "[REDACTED]" }`;
- `base: { service: "langchain-agent-template" }`.

#### 4. Minimalny rdzeń

**File**: `src/composition.ts`

**Intent**: Composition root bez frameworka (ADR 0002). Na razie składa tylko konfigurację i logger. Zadania 1.1–1.3 i dalsze wycinki dopisują modele, tracing i persystencję do tego samego interfejsu.

**Contract**:
- `interface Core { readonly env: Env; readonly logger: Logger; close(): Promise<void> }`.
- `interface CoreOverrides { logger?: Logger }`.
- `createCore(env: Env, overrides?: CoreOverrides): Promise<Core>`. Logger z `overrides.logger` albo `createLogger(env)`.
- `close()` jest idempotentne: drugie wywołanie nic nie robi. Pierwsze loguje `info` „core closed”. Kolejność zamykania zasobów dopisują późniejsze zadania (1.3: `tracing.flush()`, etap 4: `store.stop()`, `pool.end()`).
- Bez importów z `@nestjs/*`. Granicę pilnuje `tests/support/import-graph.ts`.

#### 5. ADR 0002

**File**: `docs/adr/0002-kompozycja-rdzenia-poza-nest.md`

**Intent**: Zapisz decyzję, że rdzeń składa `createCore` poza Nest, a Nest opakowuje go jednym providerem `CORE`. Wzoruj się na ADR 0001.

**Contract**: Sekcje „Kontekst”, „Decyzja”, „Konsekwencje”, data 2026-12-03, status „przyjęta”.
- Kontekst: Studio (`langgraphjs dev`), skrypty przez `tsx` i ewaluacje nie mają DI Nest (ustalenia 11–12).
- Decyzja: `createCore` w `src/composition.ts`, provider `CORE` w `src/api/core.module.ts`.
- Konsekwencje: przejście na opcję B z ADR 0001 to przeniesienie folderów. Interfejs `Core` rośnie z kolejnymi zadaniami (lista pól jak w zadaniu 1.3).

### Success Criteria:

#### Automated Verification:

- Pakiety zainstalowane w wersjach dokładnych: `npm ls @nestjs/core nestjs-pino reflect-metadata --depth=0` pokazuje 12.6.0, 5.3.2 i 0.2.2
- Bramka przechodzi: `npm run typecheck && npm run lint`
- Build przechodzi: `npm run build`, a `dist/composition.js` i `dist/observability/logger.js` istnieją

#### Manual Verification:

- ADR 0002 czyta się spójnie z ADR 0001 i z zadaniem 1.3 (pola `Core`)

**Implementation Note**: Po fazie zatrzymaj się na potwierdzenie ręcznego kroku przed fazą 2.

---

## Phase 2: Aplikacja Nest

### Overview

Moduły Nest w `src/api/`: rdzeń jako provider, logger HTTP z request id, filtr błędów, pipe walidacji, health i readiness, punkt wejścia. Na końcu ręczne sprawdzenie przez `curl` z wynikami wpisanymi do tego planu. Commit: `feat(api): bootstrap NestJS app with health, readiness and error filter`.

### Changes Required:

#### 1. Token i moduł rdzenia

**File**: `src/api/tokens.ts`, `src/api/core.module.ts`

**Intent**: Rdzeń trafia do Nest jednym providerem. Zamknięcie aplikacji zamyka rdzeń.

**Contract**:
- `export const CORE = Symbol("CORE")`.
- `CoreModule`: `@Global()`, provider `{ provide: CORE, useFactory: () => createCore(loadEnv(process.env)) }`, eksport `CORE`.
- Klasa `CoreLifecycle` (provider w `CoreModule`) z `@Inject(CORE)` implementuje `OnApplicationShutdown` i wywołuje `core.close()`.

#### 2. Moduł aplikacji i logger HTTP

**File**: `src/api/app.module.ts`, `src/api/common/request-id.ts`

**Intent**: Składa `CoreModule`, `LoggerModule` z `nestjs-pino` i `HealthModule`. Logger HTTP używa instancji z rdzenia i nadaje każdemu żądaniu identyfikator. Identyfikator nadaje jedna funkcja, której używa też filtr. Body-parser działa przed middleware `nestjs-pino`, więc przy `413` i `400` z parsera `req.id` nie istnieje (próba z 2026-12-03, `express-adapter.js:367-371` kontra `nest-application.js:118-156`).

**Contract**:
- `LoggerModule.forRootAsync({ inject: [CORE], useFactory: (core: Core) => ({ pinoHttp: { logger: core.logger, genReqId } }) })`. Bez `imports`: globalny `CORE` jest widoczny w `forRootAsync` (próba z 2026-12-03).
- `resolveRequestId(req, res): string` w `src/api/common/request-id.ts`: zwraca istniejące `req.id`, jeśli jest; w przeciwnym razie przyjmuje nagłówek `x-request-id` zgodny z `^[A-Za-z0-9_-]{8,64}$` albo generuje `randomUUID()`. Ustawia wynik w `req.id` i w nagłówku odpowiedzi `x-request-id`. `pinoHttp.genReqId` to ta funkcja.

#### 3. Konfiguracja aplikacji

**File**: `src/api/configure-app.ts`

**Intent**: Jedno miejsce z ustawieniami globalnymi aplikacji, żeby `main.ts` było krótkie, a przyszła aplikacja testowa mogła je powtórzyć.

**Contract**: `configureApp(app: NestExpressApplication): void`:
- `app.setGlobalPrefix("v1")`;
- `app.useBodyParser("json", { limit: "64kb" })`;
- `app.disable("x-powered-by")`;
- `app.useGlobalFilters(new AppExceptionFilter(app.get(Logger)))` (`Logger` z `nestjs-pino`).

#### 4. Filtr błędów

**File**: `src/api/common/filters/app-exception.filter.ts`

**Intent**: Każdy błąd, z Nest albo z rdzenia, kończy się tym samym kształtem body. Body nigdy nie zawiera tekstu oryginalnego błędu poza `AppError.message`.

**Contract**: `@Catch() class AppExceptionFilter implements ExceptionFilter`, konstruktor `(logger: Logger)`:
- gdy `res.headersSent`: tylko `res.end()`;
- `HttpException` (także błędy body-parsera opakowane przez Nest): 404 → `NOT_FOUND` z komunikatem „Not found”, 413 → `PAYLOAD_TOO_LARGE` z „Payload too large”, 400 → `VALIDATION_FAILED` z „Invalid input”. Inne statusy → `toAppError(exception)`. Komunikat jest stały dla kodu: filtr nie kopiuje `exception.message` do body;
- pozostałe przez `toAppError`;
- odpowiedź: status `appError.httpStatus`, body `{ error: { code, message, requestId } }`, `requestId` z `resolveRequestId(req, res)`, czyli `req.id` z pino-http, a gdy go nie ma (błąd body-parsera), nowy identyfikator ustawiony także w nagłówku. `details` nie trafiają do body;
- log: 5xx jako `error` z `err: exception`, pozostałe jako `info` z `code`.

#### 5. Pipe walidacji

**File**: `src/api/common/pipes/zod-validation.pipe.ts`

**Intent**: Gotowa walidacja body i parametrów przez schematy Zod dla endpointów od S-01.

**Contract**: `class ZodValidationPipe<T> implements PipeTransform { constructor(schema: z.ZodType<T>) }`. `transform` wywołuje `schema.safeParse`. Przy błędzie rzuca `toAppError(result.error)`, czyli `VALIDATION_FAILED` z `details.paths` w tym samym formacie i z tym samym limitem 20 ścieżek co reszta aplikacji. Odstępstwo od zadania 7.1: komunikat to „Invalid input” z `toAppError`, nie „Invalid request”. Mamy jedno źródło formatu ścieżek.

#### 6. Health i readiness

**File**: `src/api/health/health.controller.ts`, `src/api/health/health.module.ts`

**Intent**: Najprostszy dowód, że aplikacja żyje (`health`) i jest gotowa do ruchu (`ready`).

**Contract**:
- `GET /v1/health` → `200 { status: "ok" }`.
- `GET /v1/ready` → `200 { status: "ready" }`. Kontroler wstrzykuje `CORE`. Gdy w S-04 rdzeń dostanie pulę, dojdzie `SELECT 1` i `503 UPSTREAM_UNAVAILABLE` (zadanie 7.1).

#### 7. Punkt wejścia

**File**: `src/api/main.ts`

**Intent**: Start aplikacji z logiem konfiguracji i czystym zamknięciem.

**Contract**, w tej kolejności:
1. `import "reflect-metadata"` jako pierwszy import;
2. `NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, abortOnError: false })`;
3. `app.useLogger(app.get(Logger))`, `configureApp(app)`, `app.enableShutdownHooks()`;
4. `core.logger.info({ config: buildStartupSummary(core.env) }, "starting")`, gdzie `core = app.get<Core>(CORE)`;
5. `await app.listen(core.env.PORT)`.

Obsługa `ConfigError` jak w „Critical Implementation Details”.

### Success Criteria:

#### Automated Verification:

- Bramka przechodzi: `npm run typecheck && npm run lint`
- Build przechodzi: `npm run build`, a `dist/api/main.js` istnieje
- W `src/` poza `src/api/` nie ma importu `@nestjs/`: `grep -rn "@nestjs/" src --include=*.ts | grep -v "^src/api/"` nic nie zwraca

#### Manual Verification:

- `npm start` z `.env` z wartościami zastępczymi startuje aplikację, a log zawiera podsumowanie konfiguracji z sekretami jako `set`/`missing`
- `curl -i localhost:3000/v1/health` → `200 {"status":"ok"}` z nagłówkiem `x-request-id`
- `curl -i localhost:3000/v1/ready` → `200 {"status":"ready"}`
- `curl -i localhost:3000/v1/nope` → `404` z `{"error":{"code":"NOT_FOUND",…,"requestId":…}}`, a `requestId` równa się nagłówkowi `x-request-id`
- `curl -i -H "x-request-id: abcdefgh1234" localhost:3000/v1/health` → ten sam identyfikator w nagłówku odpowiedzi
- `curl -i -X POST -H "content-type: application/json" --data-binary @<70 KB JSON> localhost:3000/v1/health` → `413` z kodem `PAYLOAD_TOO_LARGE`, `requestId` równym nagłówkowi `x-request-id`
- `curl -i -X POST -H "content-type: application/json" -d '{zły' localhost:3000/v1/health` → `400` z kodem `VALIDATION_FAILED`, `requestId` równym nagłówkowi `x-request-id`
- `Ctrl+C` loguje „core closed”, a proces kończy się bez błędu
- Start bez `API_KEY` w środowisku kończy się kodem 1 i wierszem `API_KEY: is required` na `stderr` (dodatkowy wpis `[ExceptionHandler]` od Nest jest oczekiwany)
- `npm run dev` startuje aplikację, a zmiana w `src/api/health/health.controller.ts` restartuje ją bez ręcznej akcji
- Wyniki powyższych sprawdzeń są wpisane do sekcji „Wyniki sprawdzenia ręcznego” tego planu

**Implementation Note**: Po fazie zatrzymaj się na potwierdzenie ręcznych sprawdzeń. Wyniki `curl` wpisz do sekcji poniżej przed commitem.

---

## Testing Strategy

### Unit Tests:

- Brak. Decyzja z 2026-12-03 (kamień M-1): testów nie piszemy ani nie uruchamiamy.

### Integration Tests:

- Brak, z tego samego powodu.

### Manual Testing Steps:

1. `cp .env.example .env`, uzupełnij `OPENAI_API_KEY` dowolną wartością oraz `API_KEY` i `REDACTION_HMAC_SECRET` przez `openssl rand -hex 32`. Domyślny `DATABASE_URL` zostaje, bo baza nie jest potrzebna.
2. `npm run build && npm start`.
3. Wykonaj polecenia `curl` z kryteriów fazy 2. Body 70 KB: `node -e 'process.stdout.write(JSON.stringify({x:"a".repeat(70000)}))' > /tmp/big.json`.
4. `Ctrl+C`, sprawdź log zamknięcia.
5. `API_KEY= npm start` → kod wyjścia 1 i komunikat `ConfigError`. Pusta wartość oznacza brak zmiennej, a zmienna procesu ma pierwszeństwo przed `--env-file`.
6. `npm run dev`, zmień tekst w kontrolerze, sprawdź restart, cofnij zmianę.

### Wyniki sprawdzenia ręcznego

<!-- Wypełnia /10x-implement po fazie 2: polecenie, status, body. -->

Sprawdzenie z 2026-12-03 (Node v24.21.0, po poprawkach F1 i F2 z `reviews/impl-review.md`). Aplikacja uruchomiona przez `node dist/api/main.js` ze zmiennymi podanymi w wierszu poleceń zamiast `.env` (`OPENAI_API_KEY=x`, `API_KEY` i `REDACTION_HMAC_SECRET` z `openssl rand -hex 32`, `DATABASE_URL=postgres://u:p@localhost:5432/db`), `PORT=39100`.

| Wiersz | Polecenie | Status | Body / wynik |
|---|---|---|---|
| 2.4 | start | działa | log `starting` z `config`: `OPENAI_API_KEY`, `API_KEY`, `REDACTION_HMAC_SECRET` = `"set"`, `LANGSMITH_API_KEY` = `"missing"`, `DATABASE_URL` = `"postgres://***@localhost:5432/db"` |
| 2.5 | `curl -i /v1/health` | 200 | `{"status":"ok"}`, nagłówek `x-request-id: af6a41e0-…` |
| 2.6 | `curl -i /v1/ready` | 200 | `{"status":"ready"}` |
| 2.7 | `curl -i /v1/nope` | 404 | `{"error":{"code":"NOT_FOUND","message":"Not found","requestId":"e17c316f-…"}}`, równy nagłówkowi `x-request-id` |
| 2.8 | `curl -i -H "x-request-id: abcdefgh1234" /v1/health` | 200 | nagłówek `x-request-id: abcdefgh1234` |
| 2.9 | `POST /v1/health`, body 70 KB JSON | 413 | `{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Payload too large","requestId":"e93a3b3a-…"}}`, równy nagłówkowi |
| 2.10 | `POST /v1/health`, `-d '{zły'` | 400 | `{"error":{"code":"VALIDATION_FAILED","message":"Invalid input","requestId":"61672ed3-…"}}`, równy nagłówkowi, bez tekstu parsera |
| 2.11 | SIGINT (`Ctrl+C`) | kod 130 | log `core closed`, bez błędu. Kod 130 (SIGTERM: 143) to oczekiwane zachowanie `enableShutdownHooks()`: Nest po zamknięciu ponownie wysyła sygnał |
| 2.12 | `API_KEY= node dist/api/main.js` | kod 1 | `stderr`: wiersz `API_KEY: is required`, wcześniej wpis `[ExceptionHandler] ConfigError` od Nest |
| 2.13 | `npm run dev` | nie sprawdzone | do wykonania ręcznie |

Dodatkowo (F2): zajęty port daje log `startup failed`, potem `core closed`, kod wyjścia 1.

## Performance Considerations

`toAppError` importuje `langchain` i `@langchain/langgraph`, więc filtr wczytuje je przy starcie. Wydłuża to start, ale te pakiety i tak będą potrzebne od S-01. Bez działań.

## Migration Notes

Brak danych. Stare pliki w `dist/` (`dist/config`, `dist/errors`) nadpisze build. `dist/` jest w `.gitignore`.

## References

- Roadmapa: `context/foundation/roadmap.md`, F-01
- Plan alternatywny, etap 1: `docs/PLAN-ALTERNATYWNY.md`
- Zadanie 7.1 (bootstrap NestJS): `docs/PLAN-IMPLEMENTACJI.md:1444-1529`
- Zadania 1.2 (logger) i 1.3 (`createCore`, ADR 0002): `docs/PLAN-IMPLEMENTACJI.md:464-562`
- Ustalenia 9–12: `docs/PLAN-IMPLEMENTACJI.md:84-87`
- ADR 0001: `docs/adr/0001-nestjs-opcja-prostsza.md`
- Konfiguracja: `src/config/env.ts`, `src/config/startup-summary.ts`
- Błędy: `src/errors/app-error.ts`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Narzędzia i minimalny rdzeń

#### Automated

- [x] 1.1 Pakiety zainstalowane w wersjach dokładnych: `npm ls @nestjs/core nestjs-pino reflect-metadata --depth=0` pokazuje 12.6.0, 5.3.2 i 0.2.2 — 7d0aa8f
- [x] 1.2 Bramka przechodzi: `npm run typecheck && npm run lint` — 7d0aa8f
- [x] 1.3 Build przechodzi: `npm run build`, a `dist/composition.js` i `dist/observability/logger.js` istnieją — 7d0aa8f

#### Manual

- [ ] 1.4 ADR 0002 czyta się spójnie z ADR 0001 i z zadaniem 1.3 (pola `Core`)

### Phase 2: Aplikacja Nest

#### Automated

- [x] 2.1 Bramka przechodzi: `npm run typecheck && npm run lint` — 372de9e
- [x] 2.2 Build przechodzi: `npm run build`, a `dist/api/main.js` istnieje — 372de9e
- [x] 2.3 W `src/` poza `src/api/` nie ma importu `@nestjs/`: `grep -rn "@nestjs/" src --include=*.ts | grep -v "^src/api/"` nic nie zwraca — 372de9e

#### Manual

- [ ] 2.4 `npm start` z `.env` z wartościami zastępczymi startuje aplikację, a log zawiera podsumowanie konfiguracji z sekretami jako `set`/`missing`
- [ ] 2.5 `curl -i localhost:3000/v1/health` → `200 {"status":"ok"}` z nagłówkiem `x-request-id`
- [ ] 2.6 `curl -i localhost:3000/v1/ready` → `200 {"status":"ready"}`
- [ ] 2.7 `curl -i localhost:3000/v1/nope` → `404` z `{"error":{"code":"NOT_FOUND",…,"requestId":…}}`, a `requestId` równa się nagłówkowi `x-request-id`
- [ ] 2.8 `curl -i -H "x-request-id: abcdefgh1234" localhost:3000/v1/health` → ten sam identyfikator w nagłówku odpowiedzi
- [ ] 2.9 `curl -i -X POST -H "content-type: application/json" --data-binary @<70 KB JSON> localhost:3000/v1/health` → `413` z kodem `PAYLOAD_TOO_LARGE`, `requestId` równym nagłówkowi `x-request-id`
- [ ] 2.10 `curl -i -X POST -H "content-type: application/json" -d '{zły' localhost:3000/v1/health` → `400` z kodem `VALIDATION_FAILED`, `requestId` równym nagłówkowi `x-request-id`
- [ ] 2.11 `Ctrl+C` loguje „core closed”, a proces kończy się bez błędu
- [ ] 2.12 Start bez `API_KEY` w środowisku kończy się kodem 1 i wierszem `API_KEY: is required` na `stderr` (dodatkowy wpis `[ExceptionHandler]` od Nest jest oczekiwany)
- [ ] 2.13 `npm run dev` startuje aplikację, a zmiana w `src/api/health/health.controller.ts` restartuje ją bez ręcznej akcji
- [ ] 2.14 Wyniki powyższych sprawdzeń są wpisane do sekcji „Wyniki sprawdzenia ręcznego” tego planu
