<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Nagłówki bezpieczeństwa i macierz autoryzacji tras

- **Plan**: context/changes/http-hardening-and-authz/plan.md
- **Mode**: Deep
- **Date**: 2026-12-09
- **Verdict**: REVISE (po triage: SOUND)
- **Findings**: 0 critical, 5 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

Grounding: 10/10 paths ✓, 5/5 symbols ✓, brief↔plan ✓, Progress↔Phase 21/21 ✓

Potwierdzone próbą na kodzie (subagent, plik próby usunięty):

- Kolejność dwóch `APP_GUARD` równa kolejności w `providers` (`node_modules/@nestjs/core/scanner.js:144-148,296,409`); guardy globalne działają przed guardami tras, interceptorami i pipe'ami (`router/router-execution-context.js:96,116,72`).
- Odpowiedź dla `t2` z identyfikatorami `t1` jest równa odpowiedzi dla wolnych identyfikatorów na wszystkich 5 trasach z parametrem; po żądaniach `t2` zasoby `t1` są bez zmian, model nie jest wołany dla triage i decyzji.
- `SseWriter.open()` zastępuje wcześniej ustawione `Cache-Control: no-store`; nic innego w `src/` nie ustawia tego nagłówka.
- Żaden test nie woła serwisu wprost z oczekiwaniem `FORBIDDEN`; żaden test nie sprawdza braku nagłówków, które doda `helmet`.
- `helmet` 9.0.0: zero zależności, `engines.node >=22.0.0`, typy działają z NodeNext (`index.d.mts`), import domyślny.

## Findings

### F1 — Macierz nie wykryje źle zadeklarowanej roli

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Phase 2 — Test macierzy
- **Detail**: Kolumna 403 bierze wymaganą rolę z metadanych trasy, czyli z kodu, który sprawdza. Zmiana `support:lead` na `support:agent` na `…/triage/resume` zostawia macierz zieloną. Macierz dowodzi „zadeklarowana rola jest egzekwowana”, nie „rola jest właściwa”. Dziś łapią to tylko pojedyncze testy tras (`tests/unit/api/triage.test.ts:198`).
- **Fix A ⭐ Recommended**: W teście stoi jedna tabela `"METHOD /path" → public | identity | rola`, porównywana z wykrytymi trasami w obie strony; zastępuje listy tras publicznych i „dla każdej tożsamości”.
  - Strength: Każda zmiana dostępu wymaga świadomej edycji tabeli, widocznej w diffie; jedna struktura zamiast dwóch list.
  - Tradeoff: Nowa trasa to jedna linia w tabeli; odchodzi od wyboru „nowa trasa nie wymaga edycji testu”.
  - Confidence: HIGH — listy tras publicznych i `identity` są już przypięte tak samo.
  - Blind spot: None significant.
- **Fix B**: Zostaw odczyt roli z metadanych i dopisz ograniczenie do planu.
  - Strength: Zgodne z decyzją z planowania; zero dodatkowego kodu.
  - Tradeoff: Osłabienie roli w refaktorze łapią tylko testy tras, a nowa trasa nie musi ich mieć.
  - Confidence: MEDIUM — zależy od dyscypliny przy kolejnych trasach.
  - Blind spot: Nie sprawdzono, czy każda z 6 tras z rolą ma własny test 403 z konkretną rolą.
- **Decision**: FIXED (Fix A)

### F2 — Reguła „jedna warstwa Express na trasę” nie przejdzie

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 2 — Wykrywanie tras
- **Detail**: `GET /metrics` ma w routerze dwie warstwy GET: kontroler oraz middleware nestjs-pino dla ścieżki wyłączonej z prefiksu (`node_modules/nestjs-pino/dist/esm/LoggerModule.js:166-178`, `node_modules/@nestjs/core/middleware/route-info-path-extractor.js:88-122`). Para (metoda, ścieżka) ich nie rozróżnia. Dotyczy każdej trasy dodanej do `exclude` w `src/api/configure-app.ts:11`.
- **Fix**: `discoverRoutes` bierze tylko warstwy, których handler ma nazwę `<Kontroler>.<metoda>` (Nest nadaje ją w `node_modules/@nestjs/core/router/router-explorer.js:170-173`), i paruje po tej nazwie.
- **Decision**: FIXED

### F3 — Tekst CSP z planu nie wyjdzie z helmet

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: End-State Alignment
- **Location**: Desired End State; Phase 3 — Nagłówki bezpieczeństwa
- **Detail**: `helmet` 9 łączy dyrektywy samym `;`, bez spacji (`index.mjs:98,131`). Nagłówek to `default-src 'none';frame-ancestors 'none'`, więc test na tekst z planu byłby czerwony. Opcje potwierdzone na źródle 9.0.0: `contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }` i `xFrameOptions: { action: "deny" }`; `Referrer-Policy`, HSTS, CORP i `nosniff` mają wymagane wartości domyślnie.
- **Fix**: Popraw oczekiwany tekst CSP w planie i briefie; w sekcji „Opcje `helmet` z typów” zastąp „niesprawdzone” nazwami opcji.
- **Decision**: FIXED

### F4 — Fixtury macierzy: wspólne id i limit 20 żądań na minutę

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 2 — Test macierzy; Phase 3 — Testy fazy
- **Detail**: (a) `POST …/messages` od `t2` tworzy wątek `t2` pod id rozmowy `t1`; potem `GET` od `t2` na to id daje 200, a na wolne id 404, więc kolumna cudzego tenanta jest czerwona przy wspólnych id. (b) `RATE_LIMIT_PER_MINUTE` ma domyślnie 20 (`src/config/env.ts:161`), jeden licznik na 5 tras; okno to minuta zegara, więc macierz i test nagłówków byłyby niestabilne. `tests/unit/api/conversations.test.ts:63-64` ustawia 100. (c) Seed `T-1002` jest zamknięty i nie da eskalacji; `T-1003` działa. (d) Zdarzenie SSE `error` niesie `requestId` w tekście strumienia.
- **Fix**: Dopisz do planu: osobne id zasobu na trasę, `RATE_LIMIT_PER_MINUTE=100` w aplikacjach macierzy i nagłówków, osobna aplikacja z niskim limitem dla nagłówków na 429, eskalacja na `T-1003`, strumień w kolumnie cudzego tenanta bez zdarzenia `error`.
- **Decision**: FIXED

### F5 — Promień rażenia: kontroler testowy i dokumenty poza planem

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1 — Testy fazy, Usunięcie `assertRole`; Phase 4
- **Detail**: `IdempotentEchoController` (`tests/unit/api/idempotency.test.ts:18`) nie ma deklaracji dostępu: po fazie 1 odpowie 500. Plan nie wymienia komentarzy w `src/api/app.module.ts:45`, `src/api/common/auth/current-identity.decorator.ts:7`, `src/api/conversations/conversations.service.ts:55`, `src/api/conversations/approvals.service.ts:124` ani `docs/THREAT-MODEL.md:29`. Specyfikacje `docs/plan-implementacji/etap-07-api-nestjs.md:93,101,307`, `etap-10-uzupelnienia-po-przegladzie.md:172,192` i `etap-11-uzupelnienia-ogloszenia.md:1051` dalej opisują `assertRole` i „429 przed rolą”; poprzednie zmiany zapisywały odstępstwa w `ustalenia.md`.
- **Fix**: Dopisz `@AnyIdentity()` na kontrolerze testowym, brakujące komentarze i `THREAT-MODEL.md:29`; w fazie 4 wpis w „Odstępstwa od specyfikacji” (`docs/plan-implementacji/ustalenia.md`) dla zadań 7.2 i 11.11.
- **Decision**: FIXED

### F6 — Kryterium 2.2 nie jest poleceniem

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 2 — Success Criteria
- **Detail**: „Zmiana próbna, cofnięta” stoi pod Automated bez polecenia. To samo dowodzi test „reguły na wadliwej aplikacji” z tej fazy.
- **Fix**: Usuń 2.2; zdolność macierzy do wykrycia luki dowodzi test z wadliwymi kontrolerami (2.1).
- **Decision**: FIXED

### F7 — helmet 9.0.0 ma jeden dzień

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 3 — Zależność
- **Detail**: 9.0.0 wyszło 2026-12-08. Źródło przeczytane w całości: zero zależności, wartości domyślne jak w v8, zmiany to ostrzejsza walidacja opcji i Node ≥ 22. Wersji 8.3.1 nie sprawdzano.
- **Fix**: Zostaw 9.0.0; dopisz datę wydania i wynik przeglądu źródła do Open Risks w briefie.
- **Decision**: FIXED

## Triage (2026-12-09)

- Fixed: F1 (Fix A), F2, F3, F4, F5, F6, F7 (7)
- Skipped: 0, Accepted: 0, Dismissed: 0
- F6 usunęło kryterium 2.2; dawne 2.3 ma numer 2.2 (plan przed implementacją, żaden wiersz Progress nie był odhaczony).
- Verdict after fixes: SOUND
