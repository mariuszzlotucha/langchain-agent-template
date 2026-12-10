<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Mapa OWASP LLM Top 10 w modelu zagrożeń

- **Plan**: `context/changes/llm-threat-model/plan.md`
- **Mode**: Deep
- **Date**: 2026-12-10
- **Verdict**: REVISE → SOUND po poprawkach
- **Findings**: 0 critical, 3 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | PASS |
| Plan Completeness | WARNING |

## Grounding

13/13 paths ✓, 4/4 symbols ✓ (`REPO_ROOT`, `APPROVAL_POLICY`, `SourceRef.url`, `loadSteps`), brief↔plan ✓. Prototyp reguły cytatów na obecnym `docs/THREAT-MODEL.md`: wszystkie ścieżki istnieją (także `evals/`, `tools/`, `.github/`), 1 rozjazd cytatu (linia 62).

## Findings

### F1 — Odsyłacze do wierszy w „…” złamią regułę cytatów

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 3 — Sekcja mapy; Critical Implementation Details
- **Detail**: Kolumna „Zabezpieczenie” mapy odsyłała do wierszy nazwami w „…”, a w tym samym wierszu tabeli stoi ścieżka `.test.ts`. Reguła z fazy 1 przypisałaby nazwy wierszy do pliku testu i test padłby na każdym wierszu mapy. Kryterium 3.5 sprawdzało odsyłacze ręcznie.
- **Fix**: Odsyłacze pogrubieniem, reguła w teście: każde pogrubienie w kolumnie „Zabezpieczenie” to nazwa wiersza tabeli zagrożeń albo granicy. Kryterium przechodzi do Automated.
- **Decision**: FIXED

### F2 — „Celowe zepsucie w kopii dokumentu” nie jest uruchamialne

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1 (1.2), Phase 3 (3.2)
- **Detail**: Test czyta prawdziwy dokument; „kopia” nie miała mechanizmu, a ręczna edycja i cofnięcie nie są kryterium automatycznym.
- **Fix**: Funkcje sprawdzające w `tests/support/threat-model-doc.ts` przyjmują tekst i czytnik plików; testy na próbkach z błędem sprawdzają komunikaty.
- **Decision**: FIXED

### F3 — Blokada ingestion w 11.29 nie zadziała jak opisano

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architectural Fitness
- **Location**: Phase 2 — Zadanie 11.29, część LLM04
- **Detail**: `pg_advisory_xact_lock` w adapterze zwalnia się po każdej operacji, bo każda ma własne `withTransaction` (`src/adapters/pg-vector-index.ts`), więc nie obejmuje całej ingestion. Równoległa ingestion to niezawodność, nie LLM04.
- **Fix A ⭐ Recommended**: Usunąć blokadę z 11.29, zostawić audyt `ingestion.completed`, wyścig opisać jako ryzyko szczątkowe.
  - Strength: 11.29 bez zmiany portu; audyt daje pochodzenie danych.
  - Tradeoff: wyścig zostaje.
  - Confidence: HIGH — `withTransaction` per operacja potwierdzony w adapterze.
  - Blind spot: None significant.
- **Fix B**: Metoda portu `withIngestLock(tenantId, fn)` z `pg_advisory_lock` na dedykowanym kliencie i testem kontraktu.
  - Strength: zamyka wyścig.
  - Tradeoff: zmiana portu i obu adapterów.
  - Confidence: MED — zachowanie puli przy długiej ingestion niesprawdzone.
  - Blind spot: interakcja ze `statement_timeout` (11.27).
- **Decision**: FIXED (Fix A)

### F4 — Zły `url` odrzuci cały artefakt źródeł tury

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 2 — Zadanie 11.29, część LLM05
- **Detail**: `src/retrieval/citations.ts:37-39` parsuje cały artefakt; `z.url()` w schemacie sprawiłby, że jeden zły adres usuwa wszystkie źródła i cytaty tury.
- **Fix**: Zły albo nie-http(s) `url` jest pomijany, źródło zostaje; test z `javascript:alert(1)`.
- **Decision**: FIXED

### F5 — Jeden znany rozjazd cytatu w obecnym dokumencie

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1 — Poprawki cytatów
- **Detail**: Prototyp reguły przypisał kwotę „100 000 000 zł” (linia 62) do `tests/unit/middleware/pii-redaction.test.ts`.
- **Fix**: W fazie 1 zapisać kwotę bez cudzysłowu.
- **Decision**: FIXED
