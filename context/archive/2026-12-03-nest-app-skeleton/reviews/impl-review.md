<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Szkielet NestJS (F-01, etap 1 planu alternatywnego)

- **Plan**: context/changes/nest-app-skeleton/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-03
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

Kryteria Automated (sprawdzone ponownie 2026-12-03): `npm ls` pokazuje 12.6.0, 5.3.2 i 0.2.2; `npm run typecheck && npm run lint` przechodzi; `npm run build` daje `dist/composition.js`, `dist/observability/logger.js` i `dist/api/main.js`; grep granicy `@nestjs/` nic nie zwraca. Wszystkie 16 planowanych plików: MATCH.

## Findings

### F1 — Filtr zamienia inne HttpException (401, 403, 405, 409, 422, 429) na 500/503

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/common/filters/app-exception.filter.ts:14-29
- **Detail**: `HTTP_STATUS_TO_ERROR` mapuje tylko 400, 404 i 413. Resztę bierze `toAppError`, który czyta pole `status` jak u błędu dostawcy. W próbie: 401, 403, 405, 409, 422 → 500 `INTERNAL` (log na poziomie error), 429 i 502 → 503 `UPSTREAM_UNAVAILABLE`. Plan tak to opisał („Inne statusy → `toAppError`”), więc to wada planu. Dziś nic nie rzuca tych wyjątków; problem pojawi się z guardami (S-09), limitem żądań i wbudowanymi wyjątkami Nest. `AppErrorCode` ma już `UNAUTHENTICATED` 401, `FORBIDDEN` 403 i `VALIDATION_FAILED` 400.
- **Fix A ⭐ Recommended**: Rozszerz mapę teraz o 401 → `UNAUTHENTICATED`, 403 → `FORBIDDEN`; każdy inny 4xx → 400 `VALIDATION_FAILED` ze stałym komunikatem; do `toAppError` idą tylko 5xx i nie-HttpException.
  - Strength: Kody już są w `HTTP_STATUS`; klient nigdy nie dostaje 500 za własny błąd.
  - Tradeoff: Mała zmiana poza literą planu; 405 i 409 tracą swój status na rzecz 400.
  - Confidence: HIGH — zmiana w jednej mapie i jednym warunku.
  - Blind spot: Nie sprawdzono, czy któryś przyszły kod 409/422 z zadań 4–7 ma przechodzić przez `HttpException`, a nie przez `AppError`.
- **Fix B**: Zostaw i dopisz do planu S-09 krok mapowania 401/403/429.
  - Strength: Trzyma zakres F-01 dokładnie.
  - Tradeoff: Ukryty błąd zostaje do czasu S-09; łatwo o nim zapomnieć.
  - Confidence: MED — zależy od pamiętania o wpisie.
  - Blind spot: Wyjątki Nest (np. 405) mogą pojawić się wcześniej.
- **Decision**: FIXED (Fix A): 401 → UNAUTHENTICATED, 403 → FORBIDDEN, other 4xx → 400 VALIDATION_FAILED; probe confirmed

### F2 — Błąd `app.listen` (np. EADDRINUSE) kończy proces bez `core.close()`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/main.ts:30-39
- **Detail**: Po `NestFactory.create` błąd z `listen` albo inicjalizacji trafia do top-level `await bootstrap()`. Proces kończy się surowym stosem, a `core.close()` się nie wykonuje. Dziś bez skutków; od etapu 4 (pula pg, flush tracingu) to wyciek zasobów. Potwierdzone przez zajęty port.
- **Fix**: Kod po `create` w `try/catch`: `core.logger.fatal({ err }, "startup failed")`, `await app.close()`, `process.exitCode = 1`.
- **Decision**: FIXED: try/catch after create logs fatal, app.close() runs core.close(), exitCode 1; verified on occupied port

### F3 — Brak wyników sprawdzenia ręcznego, a `change.md` miał `implemented`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/nest-app-skeleton/plan.md (sekcja „Wyniki sprawdzenia ręcznego”)
- **Detail**: Sekcja ma tylko komentarz-placeholder. CLAUDE.md wymaga wyniku ręcznego sprawdzenia (`curl`) w `plan.md`. Wiersze 1.4 i 2.4–2.14 są nieodhaczone (uczciwie). Próby podagentów (implementacja i przegląd) dały oczekiwane wyniki dla 2.4–2.12, ale nikt ich nie wpisał.
- **Fix**: Wykonaj kroki „Manual Testing Steps”, wpisz polecenia, statusy i body do sekcji, odhacz 1.4 i 2.4–2.14.
- **Decision**: FIXED: checks 2.4–2.12 run with inline env (no .env), results written to plan.md; 2.13 (npm run dev) and 1.4 left for the user; Manual rows not ticked

### F4 — `Ctrl+C` kończy proces kodem 130/143, plan mówi „bez błędu”

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/nest-app-skeleton/plan.md (wiersz 2.11)
- **Detail**: `enableShutdownHooks()` po zamknięciu ponownie wysyła sygnał, więc kod wyjścia to 130 (SIGINT) albo 143 (SIGTERM). W logu jest „core closed” i nie ma błędu. To standardowe zachowanie Nest.
- **Fix**: Przy wpisywaniu wyników do 2.11 zanotuj, że 130/143 jest oczekiwane.
- **Decision**: FIXED (with F3): exit code 130/143 noted as expected in the manual results table, row 2.11

### F5 — pino-http loguje wszystkie nagłówki i pełny URL

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/logger.ts:9-17
- **Detail**: `authorization` i `cookie` są zamaskowane, ale `x-api-key: LEAKME` trafił do logu jawnie (próba). Plan doda `x-user-id` i `x-tenant-id` (PLAN-IMPLEMENTACJI.md:1681); surowy identyfikator użytkownika łamie wtedy zasadę „tylko `userIdHash`”. Dziś aplikacja nie przyjmuje takich nagłówków.
- **Fix**: Przy S-03/S-09 dodaj `serializers.req` z listą dozwolonych pól (method, path, id) albo dopisz `req.headers["x-api-key"]`, `x-user-id`, `x-tenant-id` do `redact.paths`.
  - Strength: Lista dozwolonych pól zamyka całą klasę wycieków nagłówków.
  - Tradeoff: Mniej danych diagnostycznych w logu.
  - Confidence: HIGH — standardowa opcja pino-http.
  - Blind spot: Nie sprawdzono query string pod kątem PII.
- **Decision**: DEFERRED: queued in follow-ups/review-fixes.md for S-03/S-09

### F6 — `details.paths` z `ZodValidationPipe` nigdzie nie trafia

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/filters/app-exception.filter.ts:55-58, src/api/common/pipes/zod-validation.pipe.ts:5
- **Detail**: Filtr nie wkłada `details` do body (zgodnie z planem), a log 4xx ma tylko `code` i `requestId`. Ścieżki błędów walidacji giną, choć komentarz pipe'a je obiecuje.
- **Fix**: Loguj `details` przy 4xx (są już przycięte do 20 ścieżek).
- **Decision**: FIXED: filter logs `details` on 4xx (log only, not body); probe shows paths ["a"]

### F7 — Błąd po wysłaniu nagłówków jest połykany bez logu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/filters/app-exception.filter.ts:40-43
- **Detail**: Gałąź `res.headersSent` robi tylko `res.end()`. Przy SSE (etap 7) błędy w trakcie strumienia znikną z logów.
- **Fix**: Przed `res.end()` zaloguj błąd na poziomie error z `requestId`.
- **Decision**: FIXED: headersSent branch logs error with requestId before res.end(); probe confirmed

### F8 — Domyślny parser urlencoded Nest (100 KB) nadal działa

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/configure-app.ts:8
- **Detail**: Limit JSON 64 KB działa (80 KB i 200 KB → 413). Nest jednak dalej rejestruje parser `urlencoded` z domyślnym limitem 100 KB, a API przyjmuje tylko JSON.
- **Fix**: `bodyParser: false` w `NestFactory.create` i jawne `useBodyParser("json", { limit: "64kb" })`.
- **Decision**: FIXED: `bodyParser: false` in NestFactory.create; 200 KB form now 404 (no urlencoded parser), JSON 70 KB still 413
