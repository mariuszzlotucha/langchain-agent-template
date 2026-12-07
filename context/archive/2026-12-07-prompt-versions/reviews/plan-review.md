<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Wersje promptów i metadane biegów

- **Plan**: context/changes/prompt-versions/plan.md
- **Mode**: Deep
- **Date**: 2026-12-07
- **Verdict**: REVISE
- **Verdict after triage**: SOUND (9 z 9 ustaleń naprawionych w planie)
- **Findings**: 0 critical, 6 warnings, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

Grounding: 16/16 paths ✓, 7/7 symbols ✓, brief↔plan ✓, Progress↔fazy ✓

Potwierdzone w kodzie bez uwag: pięć promptów systemowych to komplet wywołań modelu, `evaluate` z `langsmith` 0.12.0 przyjmuje `metadata`, testy w `tests/unit/` mogą importować `evals/` i `scripts/`, tekst multi-query trafia do modelu jako zwykła wiadomość (bez `ChatPromptTemplate`), a obecne wartości metadanych przechodzą przez anonimizator bez zmian.

## Findings

### F1 — Triage też używa multi-query, a jego promptVersion go pomija

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Desired End State, Faza 2 #1 (`triageRunVersions`)
- **Detail**: Węzeł `draft_reply` woła ten sam `core.retriever` z multi-query (`src/graphs/ticket-triage/nodes/draft-reply.ts:40`, `src/composition.ts:431`). Plan uzasadnia `support@1,multi_query@1` regułą: prompt działający w biegu musi być w metadanych. Wartość triage `triage_classify@1,triage_draft@1` łamie tę regułę.
- **Fix A ⭐ Recommended**: triage dostaje `triage_classify@1,triage_draft@1,multi_query@1`
  - Strength: Jedna reguła dla obu biegów. Zmiana multi-query jest widoczna także w triage.
  - Tradeoff: Kolejne odstępstwo od litery 11.5 (`:526`).
  - Confidence: HIGH — ta sama decyzja co dla agenta.
  - Blind spot: Bieg eskalowany regułą pomija `draft_reply`, wartość jest wtedy nominalna.
- **Fix B**: Zostawić wartość z 11.5 i opisać lukę w planie
  - Strength: Zgodność ze specyfikacją.
  - Tradeoff: Zmiana multi-query przesuwa szkice triage bez śladu w metadanych.
  - Confidence: MEDIUM — niespójne z decyzją dla agenta.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F2 — metadata.model nie mówi prawdy przy fallbacku i przy sędzi

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Faza 2 #1, #4
- **Detail**: Z `FALLBACK_MODEL` odpowiada `modelFallbackMiddleware` (`src/middleware/stack.ts:257`), a metadane nadal pokażą `env.MODEL`. Sędzia używa `JUDGE_MODEL` (`evals/run-evals.ts:106-113`), a metadane eksperymentu mają tylko `model`. Plan wersjonuje prompt sędziego, bo zmiana sędziego przesuwa wyniki. Model sędziego robi to samo.
- **Fix A ⭐ Recommended**: `model` to model skonfigurowany, a evale dostają `judgeModel`
  - Strength: `RunVersions` bez zmian, zgodne z 11.16 (`:1301`). Faktyczny model jest w `ls_model_name` biegu LLM.
  - Tradeoff: Filtr po `model` nie odróżni biegów z fallbacku.
  - Confidence: HIGH — LangSmith już zapisuje `ls_model_name`.
  - Blind spot: None significant.
- **Fix B**: Dodać `fallbackModel` do `RunVersions` i metadanych
  - Strength: Widać pełną konfigurację wariantu.
  - Tradeoff: Zmienia kontrakt `RunVersions` z 11.5 i 11.16. Nadal nie mówi, który model odpowiedział.
  - Confidence: MEDIUM — wymaga zmian w kolejnych zadaniach etapu 11.
  - Blind spot: Triage nie ma fallbacku.
- **Decision**: FIXED (Fix A)

### F3 — Lista testów do zmiany jest mglista

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2 #5
- **Detail**: Plan mówi „testy `ask`, `stream` i serwisów, gdy wymagają nowego pola”. Wymagane `versions` psuje typecheck w 6 plikach spoza listy: `tests/unit/agents/ask.test.ts` (7 miejsc), `tests/unit/agents/support-stream.test.ts:104`, `tests/unit/models/provider-timeouts.test.ts:83`, `tests/graph/support-agent.test.ts:566`, `tests/integration/core-persistence.test.ts:35`, `tests/integration/refund-approval-postgres.test.ts:85`. Asercje `toEqual` pękną w `tests/unit/agents/run-config.test.ts:17,35-37` i `tests/unit/graphs/triage-run-config.test.ts:10-26`.
- **Fix**: Wypisać te pliki w Fazie 2 #5.
- **Decision**: FIXED

### F4 — Skrypt z „main tylko z CLI” to nowy wzorzec

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Faza 1 #4
- **Detail**: Żaden skrypt nie ma strażnika `import.meta.url`. Wszystkie kończą się gołym `await main()`. Wzorzec repozytorium to czysty moduł plus osobny runner (`evals/sync-plan.ts`, `scripts/redact-keys.ts`). Komunikat odmowy przy wersji niższej niż w pliku nie jest zdefiniowany, a komunikat 3 z 11.5 radzi wtedy „uruchom npm run prompts:lock”, czyli źle.
- **Fix**: Logika w czystej funkcji `buildPromptLock(prompts, lock)` w `src/prompts/registry.ts`, a `scripts/prompts-lock.ts` jako runner. Dopisać tekst odmowy dla niższej wersji.
- **Decision**: FIXED

### F5 — Drobne nieścisłości wykonawcze

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1 kryteria, Faza 2 #4, References
- **Detail**: (1) Wiersz 1.1 (testy przechodzą) wymaga pliku blokady, który powstaje dopiero w 1.2. (2) `datasetSha256(path: string)`, a `DATASET_FILE` to `URL` (`evals/run-evals.ts:41`). (3) „Ustalenie 44” nie jest w `ustalenia.md`, tylko w `etap-11-uzupelnienia-ogloszenia.md:40`. (4) Polecenie 2.1 uruchamia 2 z 5 zmienianych plików testów.
- **Fix**: Zdanie o generowaniu blokady przed etapem PASS, typ `string | URL`, poprawny odnośnik, notka że resztę testów pokrywa bramka 2.2.
- **Decision**: FIXED

### F6 — Poprawka opisu 11.5 nie ma wpisu w Changes Required

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, wiersz 2.6
- **Detail**: Edycja dokumentu to zmiana, a jest tylko wierszem Manual. Przebieg `/goal` jej nie wykona. Lista poprawek jest niepełna: 11.5 pomija `chat.service.ts`, `ask.ts` i `stream.ts`, oczekuje `support@1` w teście (`:537,543`) i `Object.values(PROMPTS)` w evalach (`:538`).
- **Fix**: Dodać Fazie 2 punkt #6 z pełną listą edycji 11.5. Wiersz 2.6 zostaje jako sprawdzenie.
- **Decision**: FIXED

### F7 — Nic nie sprawdza biegu multi-query

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2 #5, wiersz 2.4
- **Detail**: Test z `RecordingCallbackHandler` obejmie tylko bieg modelu agenta. `fakeModel().structuredResponse()` nie wywołuje `handleChatModelStart`, a przy `tracingClient` zwykły handler nie widzi biegu multi-query. Próba z `LangChainTracer` potwierdza dziedziczenie: bieg LLM multi-query ma `promptVersion` i tag, a bieg `retrieve` ma metadane bez tagów. Sprawdzenie ręczne 2.4 tego biegu nie wymienia.
- **Fix**: Dopisać do kroku ręcznego bieg LLM multi-query i notkę, że `retrieve` nie ma tagu.
- **Decision**: FIXED

### F8 — Anonimizator może zamaskować indexVersion

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Key Discoveries, Faza 2 #2
- **Detail**: Metadane przechodzą przez `redactText` poza `requestId`, `tenantId` i `userIdHash` (`src/observability/langsmith.ts:31-34`). Obecne wartości przechodzą bez zmian. `INDEX_VERSION` z 9 albo 13+ cyfr stanie się `[PHONE]` albo `[CARD]`, tylko w metadanych, nie w tagu.
- **Fix**: Dodać `model`, `promptVersion` i `indexVersion` do listy kluczy pomijanych przez anonimizator, z testem.
- **Decision**: FIXED

### F9 — Plan nie mówi, czego wersja nie obejmuje

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: What We're NOT Doing
- **Detail**: Skrót pokrywa tylko prompt systemowy. Poza nim zostają: szablon `judgeInput`, opisy `.describe()` schematów, opisy narzędzi i stałe komunikaty middleware. Przy `PERSISTENCE=memory` (zawsze w evalach, `evals/run-evals.ts:97`) indeks ignoruje `INDEX_VERSION`, więc `indexVersion` jest nominalne.
- **Fix**: Dwa punkty w „What We're NOT Doing”.
- **Decision**: FIXED
