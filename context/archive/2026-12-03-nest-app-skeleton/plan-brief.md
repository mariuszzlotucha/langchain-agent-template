# Szkielet NestJS (F-01) — Plan Brief

> Full plan: `context/changes/nest-app-skeleton/plan.md`

## What & Why

Pierwsza aplikacja, którą da się uruchomić: NestJS 12 w `src/api/` odpowiada na `GET /v1/health` i `GET /v1/ready`. Czyta konfigurację przez istniejący `loadEnv`, a błędy zamienia na jednolite body przez `AppError`. To etap 1 planu alternatywnego (F-01 w roadmapie). Od niego każdy kolejny wycinek sprawdzamy ręcznie: start aplikacji i `curl`, bez testów.

## Starting Point

`src/api/` jest pusty, Nest nie jest zainstalowany, a skrypty `dev` i `start` wskazują nieistniejący `src/index.ts`. Gotowe są `loadEnv`, `buildStartupSummary`, `AppError` i `toAppError`. Nie ma jeszcze `createCore` ani loggera.

## Desired End State

`npm run build && npm start` startuje aplikację i loguje konfigurację bez sekretów. `/v1/health` i `/v1/ready` zwracają 200. Nieznana trasa, za duże body i zepsuty JSON zwracają `{ error: { code, message, requestId } }` z kodami `NOT_FOUND`, `PAYLOAD_TOO_LARGE` i `VALIDATION_FAILED`. `Ctrl+C` zamyka rdzeń. Zła konfiguracja kończy proces kodem 1 i czytelną listą problemów.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Konfiguracja w Nest | Minimalny `createCore(env)` → `{ env, logger, close }` i provider `CORE` | Docelowy kształt z zadań 1.3 i 7.1 od początku, więc kolejne wycinki tylko dopisują pola. |
| Logger | `createLogger` w `src/observability/logger.ts` (kontrakt z zadania 1.2) | Logger żyje tam, gdzie przewiduje plan, i posłuży też skryptom bez Nest. |
| Zakres względem zadania 7.1 | Request id, limit body 64 KB, `ZodValidationPipe`, `/v1/ready` | Pełna powierzchnia bootstrapu 7.1. Pipe i readiness czekają na S-01 i S-04, żeby dało się je naprawdę sprawdzić. |
| Wymagane zmienne | `loadEnv` bez zmian; `.env` z wartościami zastępczymi | Regułę klucza modelu zmienia F-02. Nie dublujemy tej pracy. |
| Komunikat pipe | `toAppError(ZodError)` („Invalid input”) zamiast „Invalid request” | Jeden format i limit `details.paths` w całej aplikacji. |
| ADR 0002 | Piszemy teraz | Ta zmiana tworzy `createCore`, więc decyzja zapada tutaj. |
| Request id przy błędach parsera | `resolveRequestId` wspólne dla `genReqId` i filtra | Parser działa przed `nestjs-pino`. Bez tego `413` i `400` nie miałyby `requestId` (przegląd planu, F1). |

## Scope

**In scope:**
- pakiety Nest 12.6.0, `nestjs-pino`, `reflect-metadata`, `concurrently`;
- flagi dekoratorów w `tsconfig`, override w Biome;
- skrypty `build`, `start` i `dev` przez `tsc`;
- `createLogger`, `createCore`, ADR 0002;
- `CoreModule`, `AppModule`, `configureApp`, `AppExceptionFilter`, `ZodValidationPipe`, health i readiness, `main.ts`.

**Out of scope:**
- modele, tracing i persystencja w rdzeniu;
- `SELECT 1` w readiness;
- zmiany w `loadEnv`;
- endpoint używający pipe;
- testy, `@nestjs/testing`, `@nestjs/cli`, SWC;
- uwierzytelnianie i limity;
- README.

## Architecture / Approach

Rdzeń bez frameworka (`src/composition.ts`, `src/observability/logger.ts`) składa konfigurację i logger. Nest w `src/api/` dostaje rdzeń jednym providerem `CORE`. `nestjs-pino` używa loggera z rdzenia i nadaje każdemu żądaniu `x-request-id`. `AppExceptionFilter` mapuje błędy Nest, body-parsera i rdzenia na `AppError`. Build robi `tsc` (TS 7 nie obsługuje `@nestjs/cli`), a dev to `tsc --watch` + `node --watch-path`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Narzędzia i minimalny rdzeń | Pakiety, flagi, skrypty, `createLogger`, `createCore`, ADR 0002 | Poprawka Biome `useImportType` po cichu psuje DI (ustalenie 10). |
| 2. Aplikacja Nest | Działające `/v1/health` i `/v1/ready`, filtr błędów, request id, sprawdzenie `curl` | Tekst parsera JSON w `HttpException.message` nie może trafić do body. Filtr używa stałych komunikatów. |

**Prerequisites:** Node ≥ 22.12 (`nvm use`), dostęp do rejestru npm, `.env` z wartościami zastępczymi (bez działającej bazy).
**Estimated effort:** ~1 sesja, 2 fazy, 2 commity.

## Open Risks & Assumptions

- Body-parser działa przed `nestjs-pino`, więc `413` i `400` z parsera nie mają wpisu access logu pino-http. `requestId` i nagłówek nadaje im filtr przez `resolveRequestId`, a log daje filtr.
- `ZodValidationPipe` sprawdzimy w działaniu dopiero w S-01. Do tego czasu pilnuje go tylko `typecheck`.
- Bez testów regresje filtra wykryje tylko ręczne `curl` w kolejnych wycinkach.

## Success Criteria (Summary)

- `curl localhost:3000/v1/health` → `{"status":"ok"}` po `npm run build && npm start`.
- Każdy błąd HTTP ma body `{ error: { code, message, requestId } }`, a `requestId` równa się nagłówkowi `x-request-id`.
- `npm run typecheck && npm run lint` przechodzi, a Nest nie wychodzi poza `src/api/`.
