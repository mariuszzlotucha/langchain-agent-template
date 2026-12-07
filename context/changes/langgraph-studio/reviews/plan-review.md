<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Grafy agenta i triage w LangGraph Studio

- **Plan**: context/changes/langgraph-studio/plan.md
- **Mode**: Deep
- **Date**: 2026-12-07
- **Verdict**: REVISE (po poprawkach z triage: SOUND)
- **Findings**: 1 critical, 4 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | FAIL |
| Plan Completeness | WARNING |

## Grounding

Grounding: 12/12 paths ✓, 5/5 symbols ✓, brief↔plan ✓

Potwierdzone w kodzie: serwer dev woła `stream` na tej samej instancji grafu (ścieżki `v2`, `v3` i awaryjna; `langgraph-api/dist/stream.mjs:152-172,359,449`) i nigdzie jej nie klonuje (`graph/load.mjs:45-60`). Zmiana typów `persistence` dotyka tylko `src/composition.ts:419,440` i testy. Trasy z kroków ręcznych istnieją (`api/assistants.mjs:50`, `api/threads.mjs:20,66`, `api/runs.mjs:284`).

## Findings

### F1 — Kontekst biegu wyłącza zatwierdzenie zwrotu

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2, zmiana 1 (scalanie kontekstu)
- **Detail**: Plan scala `{ ...domyślny, ...kontekst biegu }` bez parsowania. `humanInTheLoopMiddleware` nakłada `runtime.context` na swoje opcje (`node_modules/langchain/dist/agents/middleware/hitl.js:564-567`), a walidacja grafu zwraca kontekst niesparsowany (`node_modules/@langchain/langgraph/dist/graph/state.js:761-765`). Próba: kontekst `{ roles: ["support:agent"], interruptOn: { request_refund: false } }` wykonał zwrot 150 zł bez przerwania, z `approvedBy: "human"` w audycie. API jest bezpieczne, bo `toolContextFor` parsuje kontekst (`src/tools/tool-context.ts:24-34`).
- **Fix**: Scalony kontekst przechodzi `ToolContextSchema.parse(...)`, który usuwa nieznane klucze; test z `interruptOn` w kontekście biegu sprawdza, że przerwanie nadal następuje.
- **Decision**: FIXED

### F2 — Ścieżka zwrotu opisana błędnie w teście i krokach ręcznych

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, zmiana 4; kryterium 2.8; krok ręczny 4
- **Detail**: (a) Wartość wznowienia `{"resume":{"decisions":[{"type":"approve"}]}}` jest zła: agent używa trybu `per_call` (`src/middleware/stack.ts:69`); próba dała `ZodError`, a przerwanie czeka dalej. Działa `{"resume":{"type":"approve"}}`. (b) „Kwota poniżej limitu → FORBIDDEN bez przerwania” zachodzi tylko, gdy wiadomość pracownika ma kwotę w zł i numer ticketu (`src/agents/support/refund-approval.ts:39-69`); inaczej jest przerwanie, a FORBIDDEN dopiero po zatwierdzeniu. (c) Rdzeń testowy z nadpisanym `tickets` bez audytu daje `TOOL_ERROR`.
- **Fix**: Poprawić wartość wznowienia; w teście i kroku 4 podać wiadomość „Zwróć 50 zł za T-1001” i `amountMinor: 5000`; dopisać, że testy Studio zostawiają domyślne `tickets` rdzenia.
- **Decision**: FIXED

### F3 — Fragment z `stream` nie przechodzi `tsc`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, zmiana 1; Critical Implementation Details
- **Detail**: Przypisanie z `perRun(options): Options` daje TS2322 dla obu grafów (typ zwracany gubi `StreamOutputMap`). Biome ma `noExplicitAny: error`. Przeszły dwa warianty bez `any`: `perRun<T extends RunOptions | undefined>(options: T): T` albo pomocnik z rzutowaniem `as G["stream"]`. Osobno: każde późniejsze `withConfig` na grafie gubi nadpisanie (`node_modules/@langchain/langgraph/dist/pregel/index.js:314-322`), czego plan nie mówi.
- **Fix**: Dopisać do kontraktu wariant generyczny i zdanie „po nadpisaniu `stream` nie wołaj `withConfig`”.
- **Decision**: FIXED

### F4 — „Krok po kroku” sprawdzane tylko w przeglądarce

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: End-State Alignment
- **Location**: Faza 2, kryterium 2.11
- **Detail**: Wynik S-27 to przejście biegu krok po kroku. Sprawdza go tylko 2.11, a Studio w przeglądarce może wymagać logowania do LangSmith; wtedy cel zostaje niesprawdzony. Serwer przyjmuje `interrupt_before` (`langgraph-api/dist/schemas.mjs:187`).
- **Fix**: Dodać kryterium ręczne przez API: bieg z `interrupt_before`, stan wątku pokazuje następny węzeł, bieg z `input: null` idzie dalej.
- **Decision**: FIXED

### F5 — Model zagrożeń nie zna Studio

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2, zmiany 6–7
- **Detail**: Serwer na `localhost:2024` nie ma uwierzytelniania. Rola jest deklarowana w kontekście biegu, zatwierdza ta sama osoba, a TTL i audyt decyzji z API nie działają. Plan opisuje to w README, ale `docs/THREAT-MODEL.md` ma wiersz „Nieuprawniony zwrot” i sekcję „Ryzyka szczątkowe” bez tej ścieżki.
- **Fix**: Dopisać do zmiany 7 wpis w „Ryzyka szczątkowe” `docs/THREAT-MODEL.md`.
- **Decision**: FIXED

### F6 — Etykiety biegu budowane drugi raz

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architectural Fitness
- **Location**: Faza 2, zmiana 1
- **Detail**: `runName`, tagi i metadane wersji powstają już w `buildSupportRunConfig` i `buildTriageRunConfig`. Studio składa je ręcznie, więc zmiana etykiet w API nie dotrze do Studio. Buildery nie nadają się wprost: `buildTriageRunConfig` ustawia `thread_id` (`src/graphs/ticket-triage/run-config.ts:31`), oba wymagają `signal`.
- **Fix A ⭐ Recommended**: Zostawić ręczne etykiety, dodać test równości z wynikiem `buildSupportRunConfig`
  - Strength: Zero zmian w kodzie API; precedens ręcznych etykiet w `src/tools/request-refund.tool.ts:116-122`.
  - Tradeoff: Dwa miejsca do zmiany; test tylko wykrywa rozjazd.
  - Confidence: HIGH — test porównuje z wynikiem `buildSupportRunConfig`.
  - Blind spot: Triage nie ma z czym porównać `tenantId` i `ticketId`.
- **Fix B**: Wydzielić funkcje etykiet z obu builderów
  - Strength: Jedno źródło etykiet dla API, evali i Studio.
  - Tradeoff: Zmiana dwóch plików API i ich testów w wycinku Studio.
  - Confidence: MED — refaktor prosty, ale poza zakresem 9.1.
  - Blind spot: Wpływ na `evals/target.ts` niesprawdzony.
- **Decision**: FIXED (Fixed via Fix A)

### F7 — Drobne nieścisłości

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, zmiana 6; kroki ręczne 1 i 6; Key Discoveries
- **Detail**: README i krok 1 wymieniają tylko `db:up`; bez `db:setup`, `db:seed` i `ingest` Studio nie ma ticketów ani bazy wiedzy. Krok 6: odbiornik musi odpowiadać na `GET /info` i `POST /runs/multipart`; prawdziwy LangSmith dostaje treść skompresowaną. Atrapa jest w `tests/unit/composition.test.ts:48`, nie `:49`.
- **Fix**: Dopisać trzy poprawki w tekście planu.
- **Decision**: FIXED
