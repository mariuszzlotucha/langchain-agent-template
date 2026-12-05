<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Klucz API i tożsamość z guarda (S-09)

- **Plan**: context/changes/api-auth/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-05
- **Verdict**: REJECTED
- **Findings**: 1 critical, 1 warning, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

Automated: `npm run typecheck && npm run lint && npm test` PASS (33 plików, 358 testów); `npx vitest run tests/unit/architecture.test.ts` PASS (25); `! grep -rnE "DEMO_USER_ID_HASH|demoToolContext|DEMO_TENANT_ID" src .env.example` PASS. Manual 1.4 i 2.4: oczekujące (nieodhaczone, wyniku brak w plan.md).

## Findings

### F1 — Surowy x-user-id w logu żądania pino-http

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/logger.ts:10-16 (z src/api/app.module.ts:26)
- **Detail**: pino-http serializuje `req` z wszystkimi `req.headers` (pino-std-serializers). `redact.paths` obejmuje tylko `req.headers.authorization` i `req.headers.cookie`. Od tej zmiany `x-user-id` jest obowiązkowy, więc każdy log „request completed” niesie surowy identyfikator użytkownika. Łamie zasadę „tylko userIdHash” (CODE_REVIEW §3). Żaden test nie sprawdza logu HTTP.
- **Fix A ⭐ Recommended**: Dodać `'req.headers["x-user-id"]'` do `redact.paths` i test: jedno żądanie z nagłówkami do destination, log nie zawiera surowego id.
  - Strength: Jedna linia w istniejącym mechanizmie redakcji, ta sama konwencja co `authorization`.
  - Tradeoff: Denylist: nowy wrażliwy nagłówek trzeba znów dopisać ręcznie.
  - Confidence: HIGH — mechanizm `redact` już działa dla `authorization`.
  - Blind spot: Inne nagłówki z danymi osobowymi w przyszłości.
- **Fix B**: Własny serializer `req` w pinoHttp z allowlistą nagłówków (np. `x-request-id`, `x-tenant-id`, `user-agent`, `content-length`).
  - Strength: Domyślnie nic wrażliwego nie wchodzi do logu.
  - Tradeoff: Więcej kodu, zmiana kształtu logu, ryzyko zgubienia przydatnego nagłówka.
  - Confidence: MED — wymaga sprawdzenia typów serializerów nestjs-pino.
  - Blind spot: Czy coś (dashboardy, testy) polega na pełnych nagłówkach w logu.
- **Decision**: FIXED — Fix A: `req.headers["x-user-id"]` w `redact.paths` (src/observability/logger.ts) + tests/unit/api/request-log.test.ts (osobny plik: nestjs-pino w jednym pliku trzyma logger pierwszej aplikacji).

### F2 — Brak testu 404 dla nieznanej trasy pod guardem

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: tests/unit/api/auth.test.ts
- **Detail**: Testing Strategy planu wymienia „404 dla nieznanej trasy pod guardem”. Pokrywa to pośrednio tylko niezmieniony `tests/unit/api/errors.test.ts:23`.
- **Fix**: Dodać w `auth.test.ts` `GET /v1/nope` bez nagłówków → 404 `NOT_FOUND`.
- **Decision**: FIXED — `GET /v1/nope` bez nagłówków → 404 `NOT_FOUND` w auth.test.ts.

### F3 — Brakujące przypadki brzegowe guarda i CurrentIdentity

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: tests/unit/api/auth.test.ts:47-51
- **Detail**: Brak przypadków: brak `x-user-id`, role ze spacjami (ścieżka `trim`), `x-user-roles: ""`, `CurrentIdentity` na trasie `@Public()` (oczekiwane 500 `INTERNAL`).
- **Fix**: Dopisać te przypadki do `it.each` i jeden kontroler testowy przez `startTestApp({ controllers })`.
- **Decision**: FIXED — brak `x-user-id`, przecinek na końcu ról, `Bearer ` bez klucza, `trim` ról, pusty `x-user-roles`, `CurrentIdentity` na `@Public()` → 500 `INTERNAL`.

### F4 — Schemat `Bearer` rozróżnia wielkość liter

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/auth/api-key-identity.guard.ts:55
- **Detail**: RFC 7235: nazwa schematu nie rozróżnia wielkości liter; `bearer <klucz>` dostaje 401.
- **Fix**: Dopasować `/^Bearer /i` albo zapisać w komentarzu, że to świadoma decyzja.
- **Decision**: FIXED — `/^Bearer /i` w guardzie + test `bearer <klucz>` → 200.

### F5 — Przecinek na końcu `x-user-roles` daje 401, brak limitu ról

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/auth/api-key-identity.guard.ts:66-68
- **Detail**: `support:agent,` daje pustą rolę i 401. Duplikaty przechodzą, liczba ról ograniczona tylko limitem nagłówków Node (bez ryzyka ReDoS).
- **Fix**: Zostawić (ścisłość jest bezpieczniejsza) i zapisać zachowanie w komentarzu guarda.
- **Decision**: FIXED — ścisłe parsowanie ról opisane komentarzem w guardzie; test przecinka na końcu → 401.

### F6 — `MeResponse` w pliku kontrolera

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/api/me/me.controller.ts:5-9
- **Detail**: Czat trzyma typ odpowiedzi w `chat/dto.ts`.
- **Fix**: Przenieść `MeResponse` do `src/api/me/dto.ts`.
- **Decision**: FIXED — `MeResponse` przeniesiony do src/api/me/dto.ts.

### F7 — Tematy commitów inne niż w Implementation Note planu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: N/A (commity 1c9b45e, ea428a1)
- **Detail**: Plan: `feat(api): add API key identity guard`, `feat(api): use guard identity in support agent runs`. Faktycznie: konwencja 10x-goal-implement `feat(api-auth): … (pN)`.
- **Fix**: Zostawić (bez przepisywania historii); odnotowane.
- **Decision**: FIXED — zostawione bez przepisywania historii; odnotowane tutaj.
