<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Grafy agenta i triage w LangGraph Studio

- **Plan**: context/changes/langgraph-studio/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-07
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success Criteria: `npm run typecheck`, `npm run lint`, `npm test` (1278), `npm run test:integration` (85) i `npm test -- tests/unit/architecture.test.ts` (28) przechodzą. Wiersze Manual 2.6–2.10, 2.12 i 2.13 są odhaczone i mają wyniki w `reviews/manual-checks.md`. Wiersz 2.11 jest otwarty, bo widok Studio w przeglądarce wymaga logowania do LangSmith.

Plan Adherence: każdy punkt kontraktu fazy 1 i 2 jest zrealizowany, a każdy przypadek testowy z planu istnieje. Testy kompozycji z `72530ec` nie zostały osłabione. Ponad plan dodano testy metadanych z scalonego kontekstu, tracera rdzenia o nazwie `langchain_tracer` i błędu walidacji kontekstu oraz dwa wiersze drzewa w README. Wszystko w zakresie.

## Findings

### F1 — Metadane biegu omijają anonimizator śladów

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/studio/studio-graphs.ts:140-150
- **Detail**: `METADATA_ID_KEYS` (`src/observability/langsmith.ts:31-38`: `requestId`, `tenantId`, `userIdHash`, `model`, `promptVersion`, `indexVersion`) idą do LangSmith bez `redactText`. Serwer dev rozkłada `config.metadata` biegu na wywołanie, a `mergeConfigs` daje pierwszeństwo wywołaniu przed `withConfig`. W agencie trzy identyfikatory są nadpisywane ze sparsowanego kontekstu, ale `model`, `promptVersion` i `indexVersion` pochodzą z biegu. W triage wszystkie sześć kluczy pochodzi z biegu. Komentarz w kodzie mówi „never taken from the run's own metadata”, a żaden test nie podaje `metadata` w biegu (`RunExtras` go nie ma). Metadane kontroluje tylko ten, kto woła lokalny serwer, więc realne ryzyko jest niskie.
- **Fix**: W `perRun` obu grafów usuń z `options.metadata` klucze `METADATA_ID_KEYS` (wyeksportuj zbiór z `src/observability/langsmith.ts`) i dodaj test, w którym `metadata` biegu z tymi kluczami przegrywa.
- **Decision**: FIXED — `withoutUnmaskedKeys` usuwa klucze `METADATA_ID_KEYS` z `metadata` i z `configurable` biegu w obu grafach. `configurable` doszło w triage: `@langchain/core` kopiuje `configurable.model` do metadanych (ustalenie 111). Testy dla obu grafów i obu źródeł.

### F2 — Serwer Studio bez uwierzytelniania da się wystawić na zewnątrz

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/studio.ts:10, README.md (sekcja 1.5)
- **Detail**: Kontekst biegu ustawia dowolne `tenantId` i `roles`, a wznowienie `Command` zatwierdza zwrot bez `canDecide`. Plan to przyjmuje dla `localhost`. `langgraphjs dev` ma jednak `--host <string>` i `--tunnel` (Cloudflare) (`node_modules/@langchain/langgraph-cli/dist/cli/dev.mjs:20,25`), a README tego nie zabrania wprost. Blokada `NODE_ENV === "production"` w `src/studio.ts` nic nie da: CLI wymusza `NODE_ENV=development` (`langgraph-api/dist/cli/spawn.mjs:44`, ustalenie 110).
- **Fix A ⭐ Recommended**: Dopisz w README 1.5 i `THREAT-MODEL.md`: nigdy `--host` innego niż `localhost` ani `--tunnel`.
  - Strength: Zgodne z decyzją planu („tylko `localhost`, narzędzie deweloperskie”); jedna linia w dwóch dokumentach.
  - Tradeoff: Ochrona tylko przez dokumentację.
  - Confidence: HIGH — domyślny host to `localhost`, opcje wymagają świadomego użycia.
  - Blind spot: Nie wiadomo, czy ktoś w zespole używa `--tunnel` do pokazów.
- **Fix B**: W `src/studio.ts` odmów startu, gdy `PERSISTENCE=postgres` i host z `DATABASE_URL` nie jest lokalny (`localhost`, `127.0.0.1`, `::1`), plus dokumentacja jak w A.
  - Strength: Twarda blokada przed bazą współdzieloną lub produkcyjną, niezależna od `NODE_ENV`.
  - Tradeoff: Nowa logika i test poza planem; blokuje pracę z bazą dev w zdalnym kontenerze.
  - Confidence: MED — host w URL nie mówi wprost, czy baza jest produkcyjna.
  - Blind spot: Nie sprawdza `--host`/`--tunnel`, bo `src/studio.ts` nie widzi flag CLI.
- **Decision**: FIXED via Fix A — zakaz `--host` (innego niż `localhost`) i `--tunnel` w README 1.5 i `docs/THREAT-MODEL.md`.

### F3 — Filtr tracerów przepuszcza `callbacks` w innym kształcie niż tablica

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/studio/studio-graphs.ts:120-128
- **Detail**: Gdy `callbacks` biegu nie jest tablicą (np. `CallbackManager`), obcy `langchain_tracer` przechodzi. Plan tak to zapisał, a serwer dev zawsze podaje tablicę (`stream.mjs:134,171,445`), więc dziś ścieżka jest nieosiągalna.
- **Fix**: Bez zmiany; ewentualnie filtruj też `handlers` i `inheritableHandlers` obiektu `CallbackManager`.
- **Decision**: FIXED — filtr kopiuje `CallbackManager` i usuwa z kopii obce `langchain_tracer`; test dla obu grafów, `v2` i `v3`.

### F4 — Nieaktualny komentarz przy `refundIdFor`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/tools/request-refund.tool.ts:59-60
- **Detail**: Komentarz podaje Studio jako bieg bez wątku. Biegi Studio mają checkpointer platformy i `thread_id`, więc `refundId` to hash `rf_…`.
- **Fix**: Usuń „Studio or” z przykładu w komentarzu.
- **Decision**: FIXED — „Studio or” usunięte z komentarza przy `refundIdFor`.

### F5 — Test błędnego kontekstu nie sprawdza rodzaju błędu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: tests/unit/studio/studio-graphs.test.ts:309-318
- **Detail**: `.rejects.toThrow()` bez typu ani komunikatu. Test dowodzi, że bieg pada przed modelem, ale nie, że to błąd walidacji schematu.
- **Fix**: Sprawdź `ZodError` (`rejects.toBeInstanceOf(ZodError)`) albo ścieżkę pola w komunikacie.
- **Decision**: FIXED — test sprawdza `rejects.toBeInstanceOf(ZodError)`.

### F6 — `src/studio.ts` nie zamyka rdzenia

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/studio.ts:10
- **Detail**: Przy przeładowaniu CLI zabija proces potomny (`dev.mjs:121`), więc niewysłane paczki LangSmith mogą zginąć. Pula Postgresa znika z procesem. Plan („Bez innej logiki”) tego nie przewiduje.
- **Fix**: Bez zmiany; ewentualnie handler `SIGTERM` z `core.close()`.
- **Decision**: FIXED — `closeCoreOnSignal` (`src/studio/close-on-signal.ts`) zamyka rdzeń na `SIGTERM` i `SIGINT`; zakończenie procesu zostawia hakowi serwera dev (ustalenie 112). Testy w `tests/unit/studio/close-on-signal.test.ts`.
