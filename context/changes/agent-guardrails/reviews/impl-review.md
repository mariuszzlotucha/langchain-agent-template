<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Odporność agenta na awarie modelu, ochrona PII i limit żądań

- **Plan**: context/changes/agent-guardrails/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-06
- **Verdict**: REJECTED (przed triage); po poprawkach F1–F9 bramka zielona: typecheck, lint, 1030 testów, integracja 85
- **Findings**: 1 critical, 3 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Kryteria automatyczne (2026-12-06): vitest faz 1–3 (34 pliki, 472 testy) PASS, `npm run typecheck` PASS, `npm run lint` PASS, `npm test` 985 PASS, `npm run test:integration` 84 PASS, sprawdzenie ścieżek w `docs/THREAT-MODEL.md` nic nie wypisuje. Wiersze Manual 1.3, 2.3, 3.4 i 4.3 czekają (nieodhaczone, bez pozornego odhaczenia).

Zgodność z planem: brak DRIFT i MISSING. EXTRA (nieszkodliwe): guard rzuca zwykły `Error` bez `request.identity`, filtr ustawia `Retry-After` tylko dla dodatniej liczby całkowitej, wspólny `clock` w `composition.ts`, dodatkowe ryzyka szczątkowe w dokumentach.

## Findings

### F1 — piiMiddleware gubi `artifact` i `status` wyniku narzędzia

- **Severity**: ❌ CRITICAL
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: src/middleware/stack.ts:132-144 (`node_modules/langchain/dist/agents/middleware/pii.js:395`)
- **Detail**: Gdy reguła PII trafi w `ToolMessage`, `piiMiddleware` zapisuje do stanu `new ToolMessage({ content, id, name, tool_call_id })`. Znikają `artifact`, `status`, `additional_kwargs` i `response_metadata` (recenzent sprawdził to uruchomieniem). Fragment bazy wiedzy z e-mailem, telefonem albo 9-cyfrowym numerem traci `{ sources }`, więc `collectTurnSources` (`src/retrieval/citations.ts:36`) go pomija, cytaty stają się nieznane, a odpowiedź dostaje ostrzeżenia i `needsHuman: true`. Wynik błędu z PII (np. odrzucenie zwrotu z notatką) traci `status: "error"`, więc `endingToolError` i `pendingRefundClaim` (`src/agents/support/finalize.ts:95,147`) go nie widzą. Strony pomocy często mają dane kontaktowe. Żaden test nie sprawdza wyniku KB z PII. Ryzyko jest opisane w `docs/THREAT-MODEL.md` i ustaleniu 86, ale nie zabezpieczone.
- **Fix A ⭐ Recommended**: Własne middleware redakcji (`createMiddleware`, `beforeModel`) z tymi samymi detektorami, które podmienia tylko `content` i zachowuje resztę pól wiadomości; test grafu: wynik KB z e-mailem zachowuje cytaty, a odrzucenie zwrotu z PII zachowuje `status: "error"`.
  - Strength: Usuwa przyczynę i zachowuje to, co plan chciał (redakcja w stanie, brak PII w checkpointcie); jeden węzeł zamiast ośmiu zmniejsza też koszt kroków.
  - Tradeoff: Odchodzi od wbudowanego `piiMiddleware` (plan wybrał gotowe); własny kod do utrzymania, w tym maska karty z Luhnem.
  - Confidence: MED — wzorzec `createMiddleware` jest w repo, ale trzeba powtórzyć detekcję kart z `pii.js`.
  - Blind spot: Nie sprawdzono, czy `RemoveMessage`/nadpisanie po `id` w reduktorze zachowuje pola przy kopii `{ ...msg, content }`.
- **Fix B**: Redakcja tylko w `wrapModelCall` (`request.messages`), bez zmiany stanu.
  - Strength: Stan, cytaty i `status` zostają nietknięte; najmniejsza zmiana zachowania reszty agenta.
  - Tradeoff: PII zostaje w checkpointcie i historii rozmowy (plan świadomie chciał redakcji w stanie); redakcja przy każdym wywołaniu modelu.
  - Confidence: MED — wymaga kopii wiadomości z zachowaniem typów.
  - Blind spot: Zmiana założenia z „What We're NOT Doing” (redakcja w historii) wymaga decyzji.
- **Decision**: FIXED via Fix A — własne middleware `PiiRedaction` (`src/middleware/pii-redaction.ts`) podmienia tylko `content`; testy grafu na cytaty, `status: "error"` i `additional_kwargs`. Koszt kroków: 3 pętle + odpowiedź = 37 (było 65); `RECURSION_LIMIT` zostaje 80.

### F2 — przerwany bieg jest ponawiany i idzie do fallbacku

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/middleware/stack.ts:105-111
- **Detail**: Abort klienta albo `RUN_TIMEOUT_MS` daje błąd bez statusu i bez znacznika (`AgentNode.js:151` `raceWithSignal`), więc `isRetryableModelError` zwraca `true`. Główny model dostaje 3 próby z uśpieniem, które ignoruje sygnał, a potem `modelFallbackMiddleware` robi kolejne 3. Około 4 s pracy po odejściu klienta, do 6 znaczników `retry` i do 6 logów „late model error”. To samo w `isRetryableToolError` dla `AbortError`. Brak testu przerwania z aktywnymi ponowieniami.
- **Fix**: W `isRetryableModelError` i `isRetryableToolError` zwracaj `false` dla `AbortError`/`TimeoutError` (oraz gdy `request.runtime.signal?.aborted` w `ModelAttemptReset`); test: abort w trakcie ponowień daje 1 próbę i brak wywołania fallbacku.
  - Strength: Zamyka kosztowną pracę w tle jednym warunkiem; zgodne z intencją budżetu czasu z planu.
  - Tradeoff: Fallback nadal może ruszyć po timeoucie biegu, jeśli błąd nie ma nazwy `AbortError`/`TimeoutError`.
  - Confidence: MED — nazwy błędów sprawdzone przez recenzenta w `utils/signal.js`, test potwierdzi.
  - Blind spot: Nie sprawdzono, czy narzędzie wykonuje się ponownie po abort.
- **Decision**: FIXED — `AbortError`/`TimeoutError` nie są ponawiane (model i narzędzia); `ModelAttemptReset` po przerwanym sygnale rzuca nieponawialny błąd, więc fallback nie rusza. Test grafu: 1 próba, 0 wywołań fallbacku.

### F3 — luki w regułach PII (IBAN, telefon, NRB)

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/redact.ts:24-26
- **Detail**: Nie są redagowane: `+48600700800` i `48600700800` (brak `\b`), `pl61 …` (mała litera), `PL61-1090-…` (myślniki), NRB bez `PL` (`61 1090 1014 0000 0712 1981 2874`, który reguła karty maskuje częściowo i zostawia 14 cyfr), numery stacjonarne. Reguły są wspólne z `redactText`, więc luki dotyczą też trace'ów i logów.
- **Fix**: Rozszerz wzorce (`(?:\+48[\s-]?|\b)` dla telefonu, `[\s-]?` i brak rozróżniania wielkości liter dla IBAN, reguła 26-cyfrowego NRB przed kartą) z przypadkami testowymi; stacjonarne zapisz jako ryzyko szczątkowe.
  - Strength: Jedno źródło (`PII_PATTERNS`) poprawia od razu model, trace'y i logi.
  - Tradeoff: Szersze wzorce dają więcej fałszywych trafień w kwoty i identyfikatory (tu bezpieczne, bo zwrot wymaga zatwierdzenia).
  - Confidence: MED — luki sprawdzone uruchomieniem przez recenzenta.
  - Blind spot: `piiMiddleware` kompiluje detektor tylko z flagą `g`; flaga `i` wymaga klasy `[Pp][Ll]` w źródle.
- **Decision**: FIXED — `PII_PATTERNS`: IBAN bez rozróżniania wielkości liter i z myślnikami, reguła NRB, telefon z `+48`/`0048`/`48` bez separatora; w `redactText` telefon przed kartą. Stacjonarne jako ryzyko szczątkowe.

### F4 — brak testu wyścigu dla `PgRateLimiter`, niedeterministyczny przypadek na granicy minuty

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: tests/support/contracts/rate-limiter.contract.ts, tests/integration/pg-rate-limiter.test.ts
- **Detail**: CLAUDE.md: wyścigi sprawdza tylko test. Nie ma testu, który wysyła N równoległych `hit` i oczekuje dokładnie `limit` zgód. Przypadek Pg używa prawdziwego `now()`, więc trzy trafienia przez granicę minuty mogą dać flaky wynik.
- **Fix**: Dodaj przypadek `Promise.all` w kontrakcie (dokładnie `limit` zgód) i ustaw przypadek Pg tak, by nie przechodził przez granicę minuty (np. unikalny klucz i odczekanie do początku minuty albo ponowienie przypadku).
- **Decision**: FIXED — przypadek kontraktu z 10 równoległymi `hit` (dokładnie 3 zgody), przypadek Pg czeka, gdy do końca minuty zostaje < 5 s.

### F5 — nieudana próba zeruje koszt całej tury

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/observability/run-usage.ts:100-110
- **Detail**: Plan (5a) świadomie ustawia `costUsd: null` po każdej nieudanej próbie. Z ponowieniami jedna przejściowa 503, której dostawca zwykle nie nalicza, daje nieznany koszt właśnie dla tur, które interesują operacje.
- **Fix**: Zostaw `null` tylko gdy błąd niesie `usage`, a nieudane próby licz w osobnym polu (np. `failedModelCalls`); zmiana decyzji planu.
  - Strength: Koszt tur z ponowieniami zostaje widoczny.
  - Tradeoff: Ryzyko niedoszacowania, gdy dostawca nalicza nieudane wywołanie.
  - Confidence: LOW — zależy od zasad naliczania dostawców.
  - Blind spot: Nie sprawdzono, czy OpenRouter nalicza nieudane strumienie.
- **Decision**: FIXED — `costUsd: null` tylko gdy błąd niesie usage albo żadne wywołanie się nie udało; nowe pole `failedModelCalls` (zmiana decyzji 5a, ustalenie 93).

### F6 — limit omijalny zmianą `x-user-id` przy wspólnym kluczu API

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/common/rate-limit/rate-limit.guard.ts:27-30
- **Detail**: Klucz limitu pochodzi z nagłówków `x-tenant-id` i `x-user-id` (`api-key-identity.guard.ts:62-64`). Posiadacz `API_KEY` może rotować `x-user-id` i ominąć limit; liczba kluczy (mapa w pamięci, wiersze `rate_limits`) nie ma górnej granicy w minucie. Zgodne z obecnym modelem zaufania, ale limit nie chroni przed wyciekiem klucza.
- **Fix**: Wiersz w tabeli zagrożeń `docs/THREAT-MODEL.md` (nadużycie kosztu przy wycieku klucza) z punktem T dla limitu na tenant albo globalnego.
- **Decision**: FIXED — wiersz „Nadużycie kosztu przy wycieku klucza API” w `docs/THREAT-MODEL.md` i punkt T30 w `docs/TO-BE-DISCUSSED.md`.

### F7 — limit liczy powtórkę z `Idempotency-Key`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/conversations.controller.ts:79-80, src/api/tickets/triage.controller.ts:42-43
- **Detail**: Guard działa przed `IdempotencyInterceptor`, więc ponowienie decyzji po błędzie sieci może dostać 429 zamiast zapisanej odpowiedzi 200. Plan to świadomie wyłączył („What We're NOT Doing”), ale klient o tym nie wie.
- **Fix**: Dopisz do ryzyk szczątkowych w `docs/THREAT-MODEL.md` i do opisu API, że powtórka z tym samym kluczem zużywa limit.
- **Decision**: FIXED — ryzyko szczątkowe w `docs/THREAT-MODEL.md` i zdanie w opisie API zatwierdzeń w README.

### F8 — sprzątanie `rate_limits` w ścieżce żądania

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/adapters/pg-rate-limiter.ts:29-33
- **Detail**: `DELETE` starych okien jest awaitowany przy pierwszym trafieniu każdego klucza w każdej minucie: jedno dodatkowe zapytanie na użytkownika na minutę w ścieżce żądania. SQL jest parametryzowany, upsert atomowy. Plan kazał przenieść SQL dosłownie z zadania 10.4.
- **Fix**: Uruchamiaj `DELETE` bez czekania (`void … .catch(log)`) albo z prawdopodobieństwem.
- **Decision**: FIXED — `DELETE` bez czekania z `onCleanupError` (log `rate limit cleanup failed` w `createCore`); test jednostkowy `tests/unit/adapters/pg-rate-limiter.test.ts`.

### F9 — budżet czasu bez `retryAfterMs` i fallback po błędach 400/413

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/config/model-retry.ts:30-43, src/middleware/stack.ts:248
- **Detail**: `worstCaseModelCallMs` nie liczy `retryAfterMs` dostawcy (dla 429 do 60 s, `calculateRetryDelay` traktuje go jako minimum), więc dwa takie czekania przekraczają `RUN_TIMEOUT_MS` i anulują fallback; kod ma o tym komentarz. Budżet dotyczy jednego wywołania, nie pętli narzędzi. `modelFallbackMiddleware` uruchamia się po każdym błędzie, także po 400 z błędnego żądania, i zapasowy model dostaje 3 próby tego samego żądania.
- **Fix**: Obetnij `retryAfterMs` do pozostałego budżetu w `isRetryableModelError` albo `ModelAttemptReset`, a fallback po 400/413 opisz jako ryzyko szczątkowe (albo pomiń go owijką).
  - Strength: Fallback zawsze zdąży przed końcem biegu.
  - Tradeoff: Mutowanie błędu dostawcy; dodatkowa logika w stosie.
  - Confidence: LOW — nie sprawdzono, gdzie `modelRetryMiddleware` czyta `retryAfterMs`.
  - Blind spot: Zachowanie OpenRouter przy 429 (`Retry-After`).
- **Decision**: FIXED (odmiennie) — `retryAfterMs` dostawcy obcięty do `initialDelayMs` (500 ms), nie do `maxDelayMs`, bo inaczej budżet `worstCaseModelCallMs` przestaje działać; fallback po 400/413 i wcześniejsze ponowienie przy długim `Retry-After` jako ryzyka szczątkowe.

### F10 — sprawdzenia ręczne czekają

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/agent-guardrails/plan.md (Progress 1.3, 2.3, 3.4, 4.3)
- **Detail**: Według `context/foundation/lessons.md` wiersze Manual robi Claude na gałęzi zmiany przed przeglądem i PR. Lokalny `.env` ma `MODEL_TIMEOUT_MS=60000` i `RECURSION_LIMIT=25`, które po zmianie blokują start albo każde wywołanie narzędzia.
- **Fix**: Po triage wykonaj Manual Testing Steps planu, zapisz wyniki w `context/changes/agent-guardrails/reviews/manual-checks.md` i odhacz wiersze przed PR.
- **Decision**: FIXED — sprawdzenia ręczne 1.3, 2.3, 3.4 i 4.3 wykonane, wyniki w `reviews/manual-checks.md`.
