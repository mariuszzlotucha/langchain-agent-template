<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Budżety tokenów na bieg i na tenanta na dzień

- **Plan**: context/changes/token-budgets/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-08
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 4 observations

Zakres: `20f14c1..0aa64cf`, 67 plików. Wszystkie zmienione pliki są na listach planu (poza `context/foundation/roadmap.md`, które zmienia skill implementacji). Żaden punkt „What We're NOT Doing” nie jest naruszony. Istniejące testy dostały tylko zmiany z planu (nowe pola zależności, liczba kodów 19 → 20, tytuł testu migracji).

Bramka uruchomiona w przeglądzie na `0aa64cf`: `npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 112 plików / 1507 testów PASS, `npm run test:integration` 13 plików / 93 testy PASS. Wiersze Manual 4.2–4.6 mają wynik w `reviews/manual-checks.md`.

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Findings

### F1 — Niepełne `usage_metadata` zatrzymuje turę i blokuje tenanta

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/middleware/run-token-budget.ts:116, src/observability/run-usage.ts:203-204, src/adapters/in-memory-usage-ledger.ts:14
- **Detail**: `tokensOf` zwraca `usage.input_tokens + usage.output_tokens` bez sprawdzenia liczb. Gdy dostawca odda `usage_metadata` bez jednego pola (`@langchain/openai/dist/chat_models/completions.js:257` i `@langchain/openrouter/dist/converters/messages.js:105-106` przepisują `prompt_tokens` bez wartości domyślnej), suma to `NaN`. `NaN < maxTokens` jest fałszem, więc budżet biegu zatrzymuje turę tekstem o zbyt długiej rozmowie. W kolektorze `NaN <= 0` jest fałszem, więc `NaN` trafia do `ledger.add`: licznik w pamięci zostaje `NaN` do końca dnia, a `TenantBudgetGuard` odmawia tenantowi każdego żądania (429). Postgres odrzuca `NaN` dla `bigint`, zapis kończy się ostrzeżeniem. Ścieżka potwierdzona próbą recenzenta (`handler` niewywołany, `onExceeded` z `usedTokens: null`, licznik `10 → NaN`). Nie potwierdzono, że któryś dostawca faktycznie pomija pole.
- **Fix**: W `tokensOf` traktuj wartość nieskończoną albo ujemną jako 0 (`Number.isFinite`), a w `#addToLedger` wyjdź przy `!Number.isFinite(tokens) || tokens <= 0`. Po jednym teście na każde miejsce.
- **Decision**: FIXED — `countOf` w `tokensOf` (pole nieliczbowe, nieskończone albo ujemne liczy się jako 0) i `isTokenCount` w `#addToLedger` (brak zapisu); 4 testy middleware i 3 testy kolektora, czerwone przed poprawką

### F2 — Budżet dzienny blokuje ponowne pobranie `interruptId` czekającej eskalacji

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/tickets/triage.controller.ts:30, src/api/tickets/triage.service.ts:101-102
- **Detail**: `POST /v1/tickets/:ticketId/triage` ma `TenantBudgetGuard`. Dla zgłoszenia z czekającą eskalacją ta trasa nie woła modelu, tylko oddaje ponownie `awaiting_input` z `interruptId` (`pendingEscalation` → `awaitingInput`). Żadna inna trasa nie pokazuje stanu triage. Po przekroczeniu budżetu klient, który nie zachował `interruptId` z pierwszej odpowiedzi, dostaje 429 i nie może wywołać `…/triage/resume` do północy UTC. Plan chciał, żeby czekające decyzje dało się podjąć po wyczerpaniu budżetu; test `tests/unit/api/tenant-budget.test.ts:272` używa identyfikatora pobranego przed przekroczeniem. Rozmowy nie mają tego problemu (`GET :conversationId` nie ma guarda). To luka planu, nie odchylenie implementacji: plan kazał postawić guard na tej trasie.
- **Fix A ⭐ Recommended**: Opisać ograniczenie w README (ograniczenia budżetu dziennego) i w „Stan po S-12” w etapie 11; bez zmiany kodu.
  - Strength: Zgodne z planem (guard na 3 trasach, wzorzec `RateLimitGuard`). Budżet dzienny jest domyślnie wyłączony, a klient dostaje `interruptId` w pierwszej odpowiedzi triage.
  - Tradeoff: Luka zostaje do osobnego wycinka.
  - Confidence: HIGH — zmiana tylko w dokumentach.
  - Blind spot: Nie wiadomo, czy klienci API przechowują `interruptId`.
- **Fix B**: Zdjąć guard z trasy triage i sprawdzać budżet w `TriageService.triage` po `pendingEscalation`, przed `triageGraph.invoke`.
  - Strength: Czekającą eskalację da się odczytać i zamknąć także po przekroczeniu budżetu.
  - Tradeoff: Odmowa przychodzi po sprawdzeniu roli i po dzierżawie zgłoszenia, inaczej niż na dwóch pozostałych trasach; logika guarda trzeba wydzielić do wspólnej funkcji; README o kolejności odmowy wymaga wyjątku.
  - Confidence: MEDIUM — zmienia kontrakt planu (fazy 3.3 i 3.4) i testy `tenant-budget.test.ts`.
  - Blind spot: Zachowanie przy równoległych żądaniach triage tego samego zgłoszenia nie było sprawdzane w tym wariancie.
- **Decision**: FIXED via Fix A — ograniczenie opisane w README (ograniczenia budżetów) i w „Stan po S-12” w etapie 11; kod bez zmian

### F3 — Dokumenty: cztery nieścisłości wobec kodu

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:98-102, :1054; docs/plan-implementacji/ustalenia.md:93; docs/plan-implementacji/mapa-plikow.md
- **Detail**: (a) Lista stosu w etapie 11 ma `RunTokenBudget` na pozycji 10 i `HumanInTheLoopMiddleware` na 14, a notka przy pozycji 10 mówi, że w kodzie budżet stoi po HITL (`src/middleware/stack.ts:293-299`). (b) Wiersz 1054 mówi, że testy API mają własną aplikację „z `FixedClock` i licznikiem podanym w `core.usageLedger`”; oba warunki spełnia tylko `tests/unit/api/tenant-budget.test.ts`. (c) Ustalenie 116 podaje jako dowód dwa testy, które sprawdzają tylko, że znacznik `additional_kwargs` przetrwał; nadpisanie `name` nie ma asercji. (d) `mapa-plikow.md` nie ma nowych plików (`run-token-budget.ts`, `usage-ledger.ts`, adaptery, `tenant-budget.guard.ts`, `usage-day.ts`); plan nie wymieniał tego pliku, ale poprzednia zmiana (`model-circuit-breaker`) go uzupełniła.
- **Fix**: Dopisać w etapie 11 zdanie, że lista to kolejność docelowa, a HITL stoi w kodzie przed budżetem; zawęzić zdanie w wierszu 1054 do `tenant-budget.test.ts`; dodać `expect(last?.name).toBe("support")` w teście grafu budżetu; dopisać nowe pliki do `mapa-plikow.md`.
- **Decision**: FIXED — zdanie o kolejności docelowej w etapie 11, doprecyzowany opis testów API, asercja `name` w teście grafu i dopisek w ustaleniu 116, nowe pliki w `mapa-plikow.md`

### F4 — Log „tenant budget metric failed” bez asercji

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: src/api/common/budget/tenant-budget.guard.ts:55-59, tests/unit/api/tenant-budget.test.ts:216
- **Detail**: Guard loguje `warn` „tenant budget metric failed”, gdy zapis metryki rzuci. Plan mówił tylko, że błąd metryki nie zmienia decyzji. Test „keeps the 429 when the metrics sink fails” sprawdza 429, ale nie ten log. Dodatek jest nieszkodliwy i zgodny ze wzorcem `onExceeded` w `composition.ts`.
- **Fix**: Dodać do tego testu asercję jednego `warn` „tenant budget metric failed” z `requestId`.
- **Decision**: FIXED — asercja jednego `warn` „tenant budget metric failed” z `requestId`, bez stosu

### F5 — `usage.lastInputTokens` po zatrzymaniu budżetem opisuje multi-query

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/observability/run-usage.ts (pole `lastInputTokens`), context/changes/token-budgets/reviews/manual-checks.md (4.3)
- **Detail**: W turze zatrzymanej budżetem ostatnim wywołaniem modelu bywa multi-query w narzędziu, bo końcowe wywołanie agenta się nie odbyło. Sprawdzenie ręczne 4.3: `lastInputTokens: 108`, `contextUsedPercent: 1` przy 1561 tokenach wejścia tury. Klient, który pokazuje zajętość kontekstu, dostaje w tej turze zaniżoną wartość. Definicja pola (ostatnie wywołanie modelu) jest sprzed tej zmiany; zmiana odsłoniła przypadek, w którym ostatnie wywołanie nie należy do agenta.
- **Fix**: Dopisać zdanie do ograniczeń budżetu biegu w README: w turze zatrzymanej budżetem `lastInputTokens` i `contextUsedPercent` mogą opisywać wywołanie multi-query.
- **Decision**: FIXED — punkt w ograniczeniach budżetów w README

### F6 — Niski `RUN_TOKEN_BUDGET` daje tekst o zbyt długiej rozmowie w nowej rozmowie

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/middleware/run-token-budget.ts:82, src/config/env.ts:150
- **Detail**: Powód `"thread"` wynika z tego, że tura ma jedną odpowiedź modelu. Dolna granica zmiennej to 1000, a jedno wywołanie agenta ma ok. 700–900 tokenów wejścia (pomiar z 4.3 i 4.5) i więcej z kontekstem bazy wiedzy. Przy wartości zbliżonej do rozmiaru jednego wywołania pierwsze wywołanie nowej rozmowy przekracza budżet i pracownik dostaje „Ta rozmowa jest za długa…”, także na `POST /v1/chat`, gdzie nowa rozmowa nic nie zmienia. Przy domyślnym 60 000 przypadek nie występuje. Sprawdzenie 4.3 pokazało też, że przy 1000 zwykłe pytanie do bazy wiedzy nie uruchamia budżetu (2 wywołania agenta).
- **Fix**: Dopisać w `.env.example` i README, że wartości poniżej kilku tysięcy są tylko do testów: jedno wywołanie agenta to ok. 700–1000 tokenów, a przekroczenie budżetu przez pierwsze wywołanie daje tekst o zbyt długiej rozmowie.
- **Decision**: FIXED — uwaga w README i `.env.example`; w dokumentach podano zakres 700–1000 tokenów (pomiary 699–1111)

## Sprawdzone bez uwag

- Odchylenia od planu: 20 pozycji „Changes Required” w fazach 1–4 zgodnych z kontraktem, w tym każdy punkt kontraktów testów.
- Bezpieczeństwo: zapytania `PgUsageLedger` są parametryzowane; `tenantId` pochodzi z `request.identity` tak jak w `RateLimitGuard`; ciało 429 nie ma `details`; etykieta metryki to tylko `scope`.
- Kolejność w `handleLLMEnd`: część synchroniczna przed jedynym `await`; brak podwójnego liczenia i nieobsłużonych odrzuceń.
- Granice `<` / `>=` w middleware i guardzie, `utcDay` i `secondsUntilNextUtcDay` o północy, `bigint` ponad `int32`.
- Migracja `007_usage_daily` jest addytywna i idempotentna.
- Granice modułów: `src/domain/usage-day.ts` bez importów; `@nestjs/*` tylko w `src/api/**`.
- Ryzyka przyjęte w planie i opisane w README: zapis licznika w ścieżce wywołania modelu (do ok. 20 s przy zawieszonej bazie, także przy budżecie 0), wdrożenie bez `npm run db:setup`, limit miękki.

## Triage

Wykonany 2026-12-08. Fixed: F1, F2 (Fix A), F3, F4, F5, F6. Bramka po poprawkach: `npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 112 plików / 1514 testów PASS, `npm run test:integration` 13 plików / 93 testy PASS.
