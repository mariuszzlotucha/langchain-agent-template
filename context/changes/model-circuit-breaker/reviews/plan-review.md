<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Wyłącznik obwodu modelu przy dłuższej awarii dostawcy

- **Plan**: `context/changes/model-circuit-breaker/plan.md`
- **Mode**: Deep
- **Date**: 2026-12-08
- **Verdict**: REVISE → SOUND po poprawkach z triage
- **Findings**: 0 critical, 5 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

Grounding: 12/12 paths ✓, 5/5 symbols ✓, brief↔plan ✓

Weryfikacja w kodzie (próba na tymczasowym teście z lokalnym serwerem, plik usunięty po próbie; langchain 1.6.10, @langchain/langgraph 1.7.7, @langchain/openai 1.8.6):

- `request.model` w middleware między fallbackiem a ponawianiem to ta sama instancja, którą dostał agent, a przy próbie zapasowej ta sama, którą dostał `modelFallbackMiddleware` (`node_modules/langchain/dist/agents/nodes/AgentNode.js:116-120, 354-355`, `middleware/modelFallback.js:50-55`). Dotyczy też `ConfigurableModel` z `initChatModel`. Narzędzia i format odpowiedzi są wiązane dopiero po łańcuchu middleware.
- `request.runtime.signal` to sygnał pochodny LangGraph, a nie ten sam obiekt co sygnał z `invoke`. `aborted` jest `true` po przerwaniu biegu i `false`, gdy minął tylko timeout modelu.
- Błąd rzucony przez middleware jest opakowany w `MiddlewareError` z zachowaną nazwą i oryginałem w `cause` (`agents/errors.js:70-89`); błąd z warstwy niżej dociera bez opakowania.
- Timeout modelu przy nieprzerwanym biegu: OpenAI `TimeoutError` (1 próba), Anthropic `APIConnectionTimeoutError` (3 próby), OpenRouter `TimeoutError` (1 próba). `toAppError` daje `RUN_TIMEOUT` we wszystkich trzech.
- Reguły architektury (`tests/support/import-graph.ts:15-48`) nie są naruszone.
- `OPENAI_BASE_URL` działa mimo jawnego `apiKey` (`node_modules/@langchain/openai/dist/chat_models/base.js:234`); przy 503 jeden bieg to 3 żądania do atrapy.
- Nie sprawdzono próbą: ścieżki strumieniowej (`streamSupportAgent`) i pełnego startu zbudowanej aplikacji. Pokrywają je test API i kroki ręczne z planu.

## Findings

### F1 — „3 × MODEL_TIMEOUT_MS” przy wiszącym dostawcy jest prawdą tylko dla Anthropic

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Current State Analysis, faza 2 (`.env.example`), Manual Testing Steps krok 5, brief (What & Why, Open Risks)
- **Detail**: Timeout modelu u OpenAI i OpenRoutera daje błąd o nazwie `TimeoutError`, którego `isAbortError` (`src/middleware/stack.ts:105-107`) nie ponawia: jeden bieg to 1 próba i 30 s, nie 92 s. Trzy próby robi tylko Anthropic. Kod `RUN_TIMEOUT` zgadza się u wszystkich trzech, więc predykat porażki działa. Błędne były liczby: „ok. 92 s”, „próg 3 = 9 prób” i „trzecia próba” w kroku 5. Pytanie „Timeouty” w wywiadzie planu też podawało 92 s; decyzja „timeout liczy się jako porażka” zostaje.
- **Fix**: Poprawić liczby w planie i briefie: liczba prób na bieg zależy od dostawcy i rodzaju błędu; próg liczy wywołania, nie próby.
- **Decision**: FIXED — liczby poprawione w Current State, Key Discoveries, komentarzu `.env.example`, kroku ręcznym 5, ustaleniu 113 i w briefie.

### F2 — Wspólne aplikacje w testach API stoją 1 porażkę od otwarcia obwodu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Faza 2, punkt 6 (testy API)
- **Detail**: `tests/unit/api/chat.test.ts:55-74` i `tests/unit/api/conversations.test.ts:60-62` mają jedną aplikację na `describe`. Po podłączeniu breakera w `createCore` dostają domyślny próg 3 i mają do 2 porażek modelu z rzędu (`chat.test.ts:212-228`). Nowy test z błędem modelu w tym samym `describe` otworzyłby obwód i zostawił w kolejce odpowiedzi `respond()` dla kolejnych testów.
- **Fix A ⭐ Recommended**: Własny `startTestApp` dla testów breakera i `CIRCUIT_FAILURE_THRESHOLD: "20"` w `testEnvSource()`
  - Strength: Pozostałe zestawy nie zależą od kolejności porażek; testy breakera ustawiają próg jawnie.
  - Tradeoff: Testy spoza breakera biegną z progiem innym niż domyślny; test wartości domyślnych musi czytać `loadEnv` bez tej zmiennej.
  - Confidence: HIGH — `testEnvSource` to jedno miejsce (`tests/support/test-env.ts:4-18`).
  - Blind spot: Nie każdy test w obu plikach przeczytano w całości.
- **Fix B**: Tylko własny `startTestApp` dla nowych testów
  - Strength: Najmniejsza zmiana, testy biegną z domyślnym progiem.
  - Tradeoff: Kolejny test z błędem modelu w istniejącym `describe` zepsuje sąsiednie testy.
  - Confidence: MEDIUM — działa dziś, zapas to jedna porażka.
  - Blind spot: Przyszłe testy w tych plikach.
- **Decision**: FIXED via Fix A — faza 2 punkt 6 i tabela decyzji w briefie.

### F3 — Próg w teście kompozycji podany jako string

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, punkt 6 (kompozycja)
- **Detail**: Plan pisał `CIRCUIT_FAILURE_THRESHOLD: "1"`. `testEnv(overrides)` przyjmuje `Partial<Env>` po walidacji (`tests/support/test-env.ts:21-23`), więc string to błąd `npm run typecheck`. String jest poprawny tylko w `startTestApp({ env })`.
- **Fix**: Kompozycja: liczba `1` przez `testEnv`; API: string przez `startTestApp`.
- **Decision**: FIXED

### F4 — Faza 3 pomija listy kolejności stosu w README i w etapie 5

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 3, punkty 1–3; kryterium 3.2
- **Detail**: `README.md:379-388` („Kolejność middleware w `stack.ts`”) i `:394` („Stan w kodzie”) wymieniają stos bez breakera, a plan zmieniał tylko punkt 4. To samo `docs/plan-implementacji/etap-05-agent.md:167-168, 201, 248`. Kryterium 3.2 wymaga `CIRCUIT_FAILURE_THRESHOLD` w `docs/THREAT-MODEL.md`, a kontrakt tego pliku o zmiennej nie mówił.
- **Fix**: Dopisać do fazy 3 README punkt 5 i „Stan w kodzie”, trzy miejsca w `etap-05-agent.md` i nazwy zmiennych w wierszu `THREAT-MODEL.md`.
- **Decision**: FIXED

### F5 — Sprawdzenie ręczne nie uruchomi /metrics i może wysłać ślady

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Manual Testing Steps, krok 2
- **Detail**: `/metrics` odpowiada 404 bez `METRICS_TOKEN` (`src/api/metrics/metrics.controller.ts:14-16`). `npm start` ładuje `.env` z niepustym wierszem `LANGSMITH_TRACING*`, więc ślady testu mogłyby iść do LangSmith. `FALLBACK_MODEL` z powłoki zmieniłby wynik kroków 3–5.
- **Fix**: Krok 2 dostaje `METRICS_TOKEN`, `LANGSMITH_TRACING=false` i pusty `FALLBACK_MODEL`.
- **Decision**: FIXED

### F6 — „Stan, w którym wywołanie się zaczęło” nie rozstrzyga powrotu do closed

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details — Kolejność zmian stanu
- **Detail**: Wywołanie zaczęte w `closed` może skończyć się po cyklu `closed` → `open` → `half_open` → `closed`. Porównanie po nazwie stanu policzyłoby jego porażkę w nowym okresie `closed`. Plan zostawiał to kodowi.
- **Fix**: Reguła na numer okresu: każde przejście go zwiększa, wynik liczy się tylko przy tym samym numerze; jeden test.
- **Decision**: FIXED

### F7 — Evale i Studio dostają breaker bez wzmianki w planie

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Migration Notes
- **Detail**: `evals/run-evals.ts:99` i `src/studio.ts:11` wołają `createCore`. Po trzech nieudanych wywołaniach z rzędu kolejne przykłady evali przez 30 s kończą się od razu błędem, więc jedna awaria dostawcy daje więcej nieudanych przykładów niż dziś.
- **Fix**: Zdanie w Migration Notes i w `evals/README.md`.
- **Decision**: FIXED — Migration Notes, faza 3 punkt 4, Open Risks w briefie.
