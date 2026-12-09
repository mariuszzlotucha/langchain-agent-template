<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Nagłówki bezpieczeństwa i macierz autoryzacji tras

- **Plan**: context/changes/http-hardening-and-authz/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-09
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 7 observations

Zakres: commity `c5a175f..2bfe843` (p1 `ff3c7c9`, p2 `b21eb47`, p3 `adc89dc`, p4 `3f58d2d`, epilog `2bfe843`), 53 pliki, +2246 / −151.

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

## Success Criteria

Automatyczne, uruchomione w przeglądzie na `2bfe843`:

| Wiersz | Polecenie | Wynik |
|---|---|---|
| 1.1 | `npx vitest run tests/unit/api/roles-guard.test.ts` | 19 passed |
| 1.2 | `npx vitest run` na 6 plikach kolejności odmów | 118 passed |
| 1.3 | `grep -rnE "assertRole\|assert-role\|IS_PUBLIC\|public\.decorator" src tests` | brak trafień |
| 2.1 | `npx vitest run tests/unit/api/authz-matrix.test.ts` | 20 passed |
| 3.1 | `npx vitest run tests/unit/api/security-headers.test.ts tests/unit/api/cors.test.ts` | 22 passed |
| 3.2 | `npx vitest run tests/unit/config/env.test.ts` | 101 passed |
| 3.3 | `grep -n '"helmet": "9.0.0"' package.json` | 1 linia (`:47`) |
| 3.4 | `npx vitest run tests/unit/architecture.test.ts` | 28 passed |
| 4.1 | `grep -rnE "assert-role\|public\.decorator" README.md docs/THREAT-MODEL.md docs/plan-implementacji/mapa-plikow.md` | brak trafień |
| 4.2 | `grep -n "helmet" docs/plan-implementacji/README.md` | linia 9 z `9.0.0` |
| 1.4, 2.2, 3.5, 4.3 | `npm run typecheck && npm run lint && npm test && npm run test:integration` | typecheck 0, lint 0 (386 plików), 1590 passed, 93 passed |

Ręczne: wiersze 4.4–4.9 odhaczone z dowodami w `reviews/manual-checks.md` (aplikacja z `dist/`, prawdziwy model `openai:gpt-4.1-mini-2025-04-14`, instancja bez CORS i z `CORS_ALLOWED_ORIGINS`).

## Plan Adherence

Wszystkie 17 punktów „Changes Required” faz 1–4: MATCH. Brak MISSING i brak DRIFT, który zmienia zachowanie albo gwarancję testu. Żadna pozycja z „What We're NOT Doing” nie została zrobiona. Dodatki poza planem są nieszkodliwe: `tests/support/model-replies.ts` (plan dopuszcza wspólny kod fixtur), eksporty `routeKey` i `fillPath`, kolumna „public” w macierzy, dodatkowe testy (`TwoPathsController`, `normalizeResponse`, CORS na 413, `buildStartupSummary`).

## Findings

### F1 — `discoverRoutes` działa w każdym `startTestApp`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: tests/support/http-app.ts:68
- **Detail**: `routes: discoverRoutes(started)` liczy się przy każdym starcie aplikacji testowej: w 20 plikach testów, także w `tests/integration/ready.test.ts`. Z `app.routes` korzystają tylko `authz-matrix.test.ts` i `security-headers.test.ts`. `discoverRoutes` czyta prywatne struktury (`express.router.stack`, `layer.handle?.name`, nazwę `<Kontroler>.<metoda>` z `router-explorer.js`). Po podbiciu Nest albo Express błąd jest głośny, ale wywala wszystkie testy API i test integracyjny, nie tylko macierz. Każda aplikacja testowa odrzuca też legalne konstrukcje Nest, np. `@Get(["a","b"])`. Plan (Phase 2, pkt 1) mówi: „`TestApp` dostaje pole `routes`, wyliczane w `startTestApp` po `app.listen`”.
- **Fix A ⭐ Recommended**: `routes` jako leniwy getter z pamięcią w `TestApp`, plus jawne sprawdzenie `express.router?.stack` z czytelnym komunikatem w `discoverRoutes`.
  - Strength: Od prywatnych struktur zależą tylko dwa pliki testów; reszta zestawu nie pada przy zmianie wewnętrznej Nest lub Express.
  - Tradeoff: Odejście od litery planu („wyliczane w `startTestApp`”); pole zostaje, zmienia się chwila obliczenia.
  - Confidence: HIGH — dwa miejsca użycia, zmiana w jednym pliku wsparcia.
  - Blind spot: None significant.
- **Fix B**: Zostawić obliczenie przy starcie, dodać tylko czytelny komunikat błędu.
  - Strength: Zgodne z planem; każda aplikacja testowa sprawdza parowanie tras.
  - Tradeoff: Promień awarii zostaje: 20 plików zależy od prywatnych struktur.
  - Confidence: MED — zależy, czy sprawdzanie parowania w każdej aplikacji jest chciane.
  - Blind spot: Zachowanie po podbiciu `@nestjs/core` nie jest sprawdzone.
- **Decision**: FIXED via Fix A — `routes` jako leniwy getter z pamięcią w `tests/support/http-app.ts`; jawny błąd przy braku `express.router.stack` w `tests/support/routes.ts`; test `TwoPathsController` sprawdza rzut przy odczycie `app.routes`.

### F2 — `CORS_ALLOWED_ORIGINS` przyjmuje wildcard w hoście

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/config/env.ts:47-52
- **Detail**: `isHttpOrigin("https://*.example.com")` zwraca `true` (`new URL(x).origin === x`). Pakiet `cors` porównuje origin dokładnie, więc taki wpis nigdy nie pasuje: operator dostaje cichy brak CORS zamiast błędu konfiguracji. Zachowanie jest zamknięte, to nie obejście. Plan mówi, że `*` jest błędem konfiguracji, a wzorce originów są poza zakresem. Testy `tests/unit/config/env.test.ts:252-274` nie przypinają też hosta wielkimi literami, portu `:443` ani końcowego przecinka, a asercja `not.toContain("secret")` (`:274`) nic nie sprawdza dla wejść `*` i `null`.
- **Fix**: Odrzucić `*` w `url.hostname` w `isHttpOrigin`; dopisać wiersze testu: wildcard subdomeny, wielka litera w hoście, `:443`, końcowy przecinek.
- **Decision**: FIXED — `isHttpOrigin` odrzuca `*` w hoście; 4 nowe wiersze testu (wildcard subdomeny, wielka litera, `:443`, końcowy przecinek); asercja braku echa porównuje bez wielkości liter; README 1.6 i `.env.example` uzupełnione.

### F3 — Status 204 preflightu obcego originu nie jest przypięty testem

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/api/cors.test.ts:219
- **Detail**: Test sprawdza tylko brak `access-control-allow-origin`. `README.md:453` i ustalenie 121 podają status 204 i opierają się na tym teście. Sprawdzenie ręczne 4.8 potwierdziło 204 oraz to, że obcy origin dostaje pozostałe nagłówki `Access-Control-*` (nieszkodliwe).
- **Fix**: Dodać `expect(res.status).toBe(204)` w tym teście.
- **Decision**: FIXED — `expect(res.status).toBe(204)` w teście preflightu originu spoza listy; nazwa testu podaje status.

### F4 — `RolesGuard` nie ma wyczerpującego rozgałęzienia po `access.kind`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/auth/roles.guard.ts:36
- **Detail**: `if (access.kind === "role" && !hasRole(...)) throw …; return true;`. Nowy wariant `RouteAccess` (np. „jedna z ról”) przeszedłby jak `identity`, a `tsc` tego nie złapie.
- **Fix**: `switch (access.kind)` z gałęzią `never`, która rzuca.
- **Decision**: FIXED — `switch (access.kind)` z gałęzią `never`, która rzuca.

### F5 — Dwa dekoratory dostępu na jednym celu: wygrywa górny, bez błędu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/auth/access.decorator.ts:11-28
- **Detail**: Jeden klucz metadanych, więc `@Public()` nad `@RequireRole(lead)` na tej samej metodzie daje `{ kind: "public" }` bez ostrzeżenia. `roles-guard.test.ts` sprawdza tylko pary klasa i metoda. Dla tras produkcyjnych łapie to tabela `ACCESS` w macierzy.
- **Fix**: Dekorator rzuca, gdy cel ma już deklarację (`Reflect.hasOwnMetadata`), plus test w `roles-guard.test.ts`.
- **Decision**: FIXED — dekoratory rzucają przy drugiej deklaracji na tym samym celu (`Reflect.hasOwnMetadata`); 3 testy w `roles-guard.test.ts` (metoda, klasa, podklasa); zdanie w README 1.6.

### F6 — Komentarz nie mówi, że zamiennik guarda tożsamości musi być statyczny

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/app.module.ts:46
- **Detail**: Komentarz mówi „Global guards run in this order”, a dokumenty zachęcają do wymiany guarda tożsamości na własny (np. JWT). Nest uruchamia guardy statyczne przed guardami o zasięgu żądania, więc guard tożsamości z zależnością `Scope.REQUEST` ruszy po `RolesGuard` i każda trasa niepubliczna da 500. Zamknięte, ale mylące.
- **Fix**: Jedno zdanie w komentarzu: zamiennik `ApiKeyIdentityGuard` musi być providerem statycznym.
- **Decision**: FIXED — zdanie w komentarzu nad `providers` w `src/api/app.module.ts`.

### F7 — Fixtury macierzy dzielą kolejki fałszywych modeli

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/api/authz-matrix.test.ts:346
- **Detail**: Testy `it.each` kolumny cudzego tenanta dzielą jedną aplikację i kolejki odpowiedzi modeli. Fixtura eskalacji zostawia na stałe `utility.answer("triage_classification", triageClassification("refund"))`, a odpowiedź niezużyta po błędzie fixtury przesuwa się na następny test, więc porażki idą kaskadą. Dziś wynik jest deterministyczny dzięki kolejności definicji. Wzorzec obok: `triage.test.ts:96-98` ustawia odpowiedzi w `beforeEach`.
- **Fix**: Reset odpowiedzi modeli w `beforeEach` kolumny cudzego tenanta.
- **Decision**: FIXED — kolumna cudzego tenanta w osobnym `describe`: świeża aplikacja i świeże kolejki modeli dla każdej trasy (`beforeEach`/`afterEach`). `FakeBuiltModel` nie ma publicznego resetu kolejki, więc reset to nowa instancja.

### F8 — Typ `Role` leży w warstwie API

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/api/common/auth/access.decorator.ts:6
- **Detail**: `Role` to unia wartości `ROLES` z `src/domain/identity.ts`, ale typ jest zdefiniowany w dekoratorze API. `tests/support/authz-matrix.ts:1` importuje go z dekoratora, a `hasRole` w `src/domain/identity.ts:19` przyjmuje `role: string`.
- **Fix**: Przenieść `Role` do `src/domain/identity.ts` i importować go w `access.decorator.ts`.
- **Decision**: FIXED — typ `Role` przeniesiony do `src/domain/identity.ts`; `access.decorator.ts` i `tests/support/authz-matrix.ts` importują go z domeny.

### F9 — Niestabilny test w `approvals.test.ts` (sprzed tej zmiany)

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/api/approvals.test.ts:513
- **Detail**: Test „answers 422 INVALID_DECISION to an edit with a reason of 3 characters…” sprawdza `not.toContain("abc")` na `JSON.stringify(details)`, a `details` zawiera losowy `interruptId` w hex. `abc` to poprawny ciąg hex, więc test pada w ok. 0,7% przebiegów. Padł raz w hooku końca tury podczas implementacji (`interruptId` `fb28c052c3d6b76feedf0abc25a2e4a0`); trzy ponowne przebiegi były zielone. Wada istniała przed tą zmianą; plan nie obejmuje tego testu.
- **Fix**: Zmienić `reason: "abc"` na wartość spoza hex, np. `"xyz"`.
- **Decision**: FIXED — `reason: "abc"` → `"xyz"` w `tests/unit/api/approvals.test.ts`.

## Triage

Triage 2026-12-09: wszystkie ustalenia F1–F9 naprawione na gałęzi `http-hardening-and-authz`. Po poprawkach pełna bramka `npm run typecheck && npm run lint && npm test && npm run test:integration` jest zielona.
