<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Wyłącznik obwodu modelu przy dłuższej awarii dostawcy

- **Plan**: `context/changes/model-circuit-breaker/plan.md`
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-08
- **Verdict**: NEEDS ATTENTION → APPROVED po poprawkach z triage
- **Findings**: 0 critical, 1 warning, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

## Evidence

- Zakres: `fcfac34..da1b0f7`, 30 plików (20 kodu i testów, 8 dokumentów, 2 pliki procesu).
- Kryteria automatyczne na `da1b0f7`: `npm run typecheck` i `npm run lint` czyste (364 pliki); `npm test` 1361/1361; `npm run test:integration` 85/85; 1.1 96/96; 2.1 600/600; 3.2 trzy pliki.
- Kryteria ręczne 2.3–2.6: wykonane, wyniki w `reviews/manual-checks.md` (OpenAI pod lokalną atrapą: 503 i zawieszenie). 3.3 rozstrzyga F1 i F6.
- Po triage (F1–F8 naprawione): `npm run typecheck` i `npm run lint` czyste (365 plików); `npm test` 1391/1391; `npm run test:integration` 85/85. 3.3 wykonane po poprawkach.
- Kod faz 1–2 zgadza się z kontraktem planu: każdy przypadek testowy z punktu 3 fazy 1 i punktu 6 fazy 2 ma test z asercjami. Granice „What We're NOT Doing” zachowane (brak `Retry-After`, `/v1/ready` bez obwodu, `models.utility` poza breakerem, brak przełącznika).
- Sprawdzone bez zastrzeżeń: przeploty w `createCircuit` (jedna próba naraz, 5 równoległych porażek daje jedno przejście, spóźniony wynik nie zmienia nowego okresu), opakowanie `MiddlewareError`, limity biegu i HITL poza `wrapModelCall`, log i metryka tylko z `label` i `to`, granice importów.
- EXTRA bez szkody: testy ponad kontrakt, pomocnik `circuitLabels`, statusy w `roadmap.md` i `change.md`.

## Findings

### F1 — Część awarii dostawcy nie otwiera obwodu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: `src/errors/app-error.ts:119-139`, `src/middleware/circuit-breaker.ts:48-51`
- **Detail**: `isModelFailure` pyta `toAppError`, a reguła 7 w `classify` czyta tylko `status` i `name`. Próby na prawdziwych SDK przeciw lokalnemu serwerowi dały kod `INTERNAL`, więc obwód zostaje zamknięty, dla: odrzuconego połączenia u OpenAI (domyślny `MODEL`; błąd ma `name: "Error"`, konstruktor `APIConnectionError`), 503 i 429 z OpenRoutera (`OpenRouterError` ma `statusCode`, nie `status`), odrzuconego połączenia u OpenRoutera (`TypeError: fetch failed`) i strumienia zerwanego w połowie (`TypeError: terminated`). Działają: 503 i 429 u OpenAI i Anthropic, timeout modelu u wszystkich trzech, błąd połączenia u Anthropic. `isRetryableModelError` (`src/middleware/stack.ts:120`) czyta już `statusCode`, więc ponawianie i breaker różnie oceniają ten sam błąd. Klasyfikacja jest sprzed tej zmiany (klient dostaje wtedy 500 `INTERNAL`), ale dopiero teraz zależy od niej breaker. README, `THREAT-MODEL.md`, `.env.example` i komentarz nad `isModelFailure` obiecują „429, 5xx, błąd połączenia” bez zastrzeżeń.
- **Fix A ⭐ Recommended**: Rozszerzyć regułę 7 w `classify`: `status ?? statusCode`, konstruktor `APIConnectionError` oraz `TypeError` z „fetch failed” albo „terminated”; dodać test przypinający kształty błędów trzech SDK (503, 429, odrzucone połączenie) z asercją na `isModelFailure`, na wzór `tests/unit/models/provider-timeouts.test.ts`.
  - Strength: Obwód otwiera się przy awarii sieciowej domyślnego dostawcy, a klient dostaje 503 zamiast 500; dokumenty stają się prawdziwe.
  - Tradeoff: Zmienia kod HTTP istniejących błędów (500 → 503) poza zakresem planu; dopasowanie po tekście „fetch failed” jest kruche.
  - Confidence: HIGH — kształty potwierdzone próbą na `@langchain/openai`, `@langchain/anthropic` i klasie `OpenRouterError`.
  - Blind spot: Żywe wywołanie `ChatOpenRouter` z 5xx nie było sprawdzone; inne miejsca, które polegają na `INTERNAL` dla tych błędów.
- **Fix B**: Zostawić kod, sprostować dokumenty: wymienić, które awarie którego dostawcy otwierają obwód, i dopisać resztę do ryzyk szczątkowych.
  - Strength: Zero zmian zachowania w tej zmianie.
  - Tradeoff: Przy niedostępnym OpenAI (brak połączenia) breaker nie działa, czyli nie robi tego, po co powstał.
  - Confidence: MEDIUM — uczciwe, ale zostawia lukę w głównym scenariuszu.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A — reguły 5 i 7 w `classify` czytają `status ?? statusCode`, nazwę klasy `APIConnection*` i `TypeError` „fetch failed” / „terminated”; nowy `tests/unit/models/provider-failures.test.ts` (503, 429, odrzucone połączenie, 401 × trzy SDK) i przypadki w `tests/unit/errors/app-error.test.ts`; ustalenie 114. Sprawdzone też na zbudowanej aplikacji (`reviews/manual-checks.md`).

### F2 — Wyjątek z `isFailure` w próbie blokuje obwód w `half_open`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: `src/middleware/circuit-breaker.ts:138`
- **Detail**: Gdy własny predykat `isFailure` rzuci podczas próby, `entry.probing` zostaje `true` na stałe: każde kolejne wywołanie kończy się `CircuitOpenError` do restartu, a błąd predykatu zastępuje błąd wywołania. Potwierdzone skryptem. Usterka jest uśpiona: `createCore` nie podaje `isFailure`, a `isModelFailure` nie rzuca.
- **Fix**: Wyjątek predykatu traktować jako wynik neutralny (`try/catch` wokół `isFailure`), z testem.
- **Decision**: FIXED — wyjątek z `isFailure` daje wynik neutralny (`isNeutral` w `createCircuit`); dwa testy.

### F3 — Cofnięty zegar wydłuża otwarcie obwodu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: `src/middleware/circuit-breaker.ts:118`
- **Detail**: Czas otwarcia liczy zegar ścienny (`systemClock` to `new Date()`). Po cofnięciu zegara różnica `now - openedAt` jest ujemna i obwód zostaje otwarty o wielkość cofnięcia (po cofnięciu o 1 h obwód z `openMs` 1000 jest otwarty także 5 s później).
- **Fix**: Ujemną różnicę traktować jak upłynięty okres (próba), z testem.
- **Decision**: FIXED — ujemna różnica czasu od otwarcia liczy się jak upłynięty okres; test na `FixedClock`.

### F4 — Dwa ryzyka szczątkowe bez wpisu w modelu zagrożeń

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: `src/composition.ts:405`, `docs/THREAT-MODEL.md:67`
- **Detail**: (1) Obwód jest wspólny dla procesu i wszystkich tenantów, a licznik to porażki z rzędu: trzy kolejne timeouty modelu z biegów jednego użytkownika, bez sukcesu innego biegu pomiędzy, otwierają obwód wszystkim na `CIRCUIT_OPEN_MS`. Realność niska do średniej: potrzebne uwierzytelnienie, działa limit żądań na użytkownika, każdy sukces zeruje licznik; 400, 401 i 413 są neutralne. (2) Wynik neutralny w `half_open` zwalnia próbę bez limitu czasu: gdy dostawca po awarii odpowiada samymi 4xx (np. unieważniony klucz), obwód zostaje w `half_open` i przepuszcza jedno wywołanie naraz, a równoległe dostają 503.
- **Fix**: Dopisać oba punkty do „Ryzyk szczątkowych” w `docs/THREAT-MODEL.md`.
- **Decision**: FIXED — oba ryzyka dopisane do punktu o wyłączniku obwodu w „Ryzykach szczątkowych”.

### F5 — Wiersz `AbortError` testu przerwanego biegu nie sprawdza sygnału

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: `tests/graph/support-agent.test.ts:1190,1223`
- **Detail**: Wariant „the client closes the stream / AbortError” przechodzi także bez przekazywania sygnału do obwodu, bo `AbortError` jest neutralny już z klasyfikacji. Sygnał chroni wariant `TimeoutError` (potwierdzone celowym zepsuciem) i testy jednostkowe. `setTimeout(100)` w wierszu 1223 jest zbędny: stan jest ustalony w chwili odrzucenia biegu.
- **Fix**: Usunąć `setTimeout(100)` i dopisać komentarz, że wiersz `AbortError` sprawdza klasyfikację, a `TimeoutError` sygnał.
- **Decision**: FIXED — usunięty `setTimeout(100)`, komentarz rozróżnia wiersze; po zepsuciu przekazywania sygnału wiersz `TimeoutError` pada w 3 z 3 przebiegów.

### F6 — Zadania 11.10 i 11.27 mają zdania niezgodne z kodem

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:885,888,935,1923,1949`
- **Detail**: 11.10: `Consumes: SupportMiddlewareDeps (5.3)` (typu nie ma w kodzie; stos dostaje `breaker`), test „1001 ms” (kod i test sprawdzają granicę 999 i 1000 ms), lista testów bez kompozycji, API, metryk, env i progu `"20"` w `testEnvSource()`. 11.27 każe zmienić log w `src/middleware/circuit-breaker.ts`, a ten plik nie ma loggera: jedyny log jest w `src/composition.ts` i niesie tylko `{ label, to }`.
- **Fix**: Poprawić te wiersze, żeby kolejne wycinki czytały stan z kodu.
- **Decision**: FIXED — zadanie 11.10 (pliki, Consumes, granica 999/1000 ms, lista testów, okresy obwodu, próg 20 w testach) i zadanie 11.27 (bez zmiany w `circuit-breaker.ts`).

### F7 — `label: string` w zdarzeniu metryki

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: `src/ports/metrics.ts:45`
- **Detail**: Komentarz mówi „tylko `primary`, `fallback` albo `unknown`”, a typ to `string`. Dziś wartości pochodzą ze stałej mapy w `src/middleware/stack.ts`, więc kardynalność etykiety jest stała, ale nie pilnuje jej typ.
- **Fix**: Typ `CircuitLabel = "primary" | "fallback" | "unknown"` w obwodzie, mapie etykiet i zdarzeniu metryki.
- **Decision**: FIXED — `CircuitLabel = "primary" | "fallback" | "unknown"` w obwodzie i mapie etykiet; zdarzenie metryki ma tę samą unię literałów.

### F8 — Każde żądanie odrzucone przez otwarty obwód loguje `error` ze stosem

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: `src/api/common/filters/app-exception.filter.ts`
- **Detail**: Sprawdzenie ręczne: przy otwartym obwodzie `AppExceptionFilter` zapisuje dla każdego żądania wpis na poziomie `error` ze stosem (`MiddlewareError`, „Circuit open: primary: Circuit open: primary”), jak dla każdego 5xx. Przy długiej awarii to jeden wpis `error` na żądanie, choć zdarzeniem jest jedno przejście `open`, już zalogowane jako `warn`. Klient dostaje stały komunikat.
- **Fix**: Dopisać do zadania 11.27 (które i tak zmienia log w `AppExceptionFilter`): odrzucenie przez otwarty obwód na poziomie `warn`, bez stosu.
- **Decision**: FIXED (w kodzie, decyzja użytkownika) — `AppExceptionFilter` loguje odrzucenie przez otwarty obwód jako `warn` z `{ code, requestId }`, bez błędu i stosu; testy w `tests/unit/api/exception-filter.test.ts`.
