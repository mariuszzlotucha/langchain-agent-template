<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Testy mutacyjne kluczowych modułów jako check PR

- **Plan**: context/changes/mutation-testing/plan.md
- **Mode**: Deep
- **Date**: 2026-12-10
- **Verdict**: REVISE (po poprawkach: SOUND)
- **Findings**: 2 critical, 5 warnings, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | WARNING |
| Plan Completeness | FAIL |

## Grounding

11/11 paths ✓, 23/23 module entries ✓, 5/5 Stryker options ✓ (`ignoreStatic`, `disableBail`, `--mutate` list, json reporter path, default-export config), brief↔plan ✓

## Findings

### F1 — Test .ts importujący .mjs psuje typecheck

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1, zmiany 4 i 6
- **Detail**: Test w `tests/unit/scripts/` importuje `stryker.config.mjs` i parser listy. Próba na tsc 7.0.2 z tsconfig repo kończy się błędem TS7016 „Could not find a declaration file”, exit 1. Kryterium 1.1 by nie przeszło. Ścieżka parsera była nieokreślona.
- **Fix**: Parser w `scripts/mutation-modules.mjs`. Obok niego i obok `stryker.config.mjs` pliki `.d.mts` z typami eksportów (próba: exit 0).
- **Decision**: FIXED

### F2 — Kryterium 2.4 nie może przejść: PR tej zmiany pomija job mutation

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Completeness
- **Location**: Faza 2, Manual 2.4; Performance Considerations
- **Detail**: PR implementacji nie zmienia żadnego pliku z `mutation-modules.txt`. Job `changes` da więc `run=false`, a `mutation` będzie miał status `skipped`, bez podsumowania. Plan nie miał też sposobu na zmierzenie czasu na runnerze GitHuba, z którego mają wyjść `timeout-minutes`.
- **Fix**: 2.4 jako szkicowy PR z gałęzi od `mutation-testing`, który dotyka komentarzem wszystkich wpisów listy. Pełny przebieg w CI daje `timeout-minutes` (czas × 1,5) i tabelę w podsumowaniu. PR zostaje zamknięty bez merge'a.
  - Strength: Jeden przebieg daje dowód dla 2.4 i realny czas runnera.
  - Tradeoff: Jeden długi przebieg CI.
  - Confidence: HIGH — `if:` na jobie z planu daje `skipped` przy pustym przecięciu.
  - Blind spot: Czas pełnego przebiegu na runnerze jest nieznany.
- **Decision**: FIXED

### F3 — Globalny break nie łapie spadku w mocnym pliku

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: End-State Alignment
- **Location**: Faza 1, zmiana 4; Desired End State
- **Detail**: Stryker porównuje `break` z łącznym wynikiem przebiegu (`core/src/reporters/mutation-test-report-helper.ts:205-210`). Przy `break` równym najniższemu wynikowi pliku spadek `approvals.service.ts` z 90% do 75% przechodzi przy progu 60. Outcome S-32 działałby tylko dla najsłabszego pliku.
- **Fix A ⭐ Recommended**: Próg per plik z ratchetem w `mutation-baseline.json` (wynik bazowy minus 5 pkt), sprawdzany w kroku Strykera; globalny `break` jako bezpiecznik.
  - Strength: Spadek w każdym pliku daje czerwony check.
  - Tradeoff: Plik bazowy do utrzymania, a nowy plik na liście wymaga wpisu.
  - Confidence: MED — format `mutation.json` jest standardem, ale nie był uruchomiony.
  - Blind spot: Migotanie przy wąskim marginesie per plik.
- **Fix B**: Zostawić globalny `break` i opisać ograniczenie.
  - Strength: Najprostsze.
  - Tradeoff: Outcome S-32 spełniony tylko częściowo.
  - Confidence: HIGH.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F4 — Dwie implementacje dopasowania listy (JS i bash)

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architectural Fitness
- **Location**: Faza 1, zmiany 2 i 4; Faza 2, zmiana 1
- **Detail**: Reguły listy byłyby zapisane dwa razy: w parserze dla Strykera i w bashu w kroku `changes`. Zmiana reguły w jednym miejscu rozjedzie przebieg lokalny z CI. `runStep` ma prawdziwy `node` na PATH (`workflow-steps.ts:39,313`).
- **Fix A ⭐ Recommended**: Krok `changes` przekazuje diff do `node scripts/mutation-modules.mjs --filter`, a job `changes` dostaje setup-node z pinem.
  - Strength: Jedna implementacja reguł.
  - Tradeoff: Testy muszą przekazać skrypt do katalogu tymczasowego; job `changes` jest wolniejszy o setup-node.
  - Confidence: MED.
  - Blind spot: `files` w `runStep` nie tworzy katalogów.
- **Fix B**: Zostawić bash i dodać wspólną tabelę przypadków.
  - Strength: Prostszy workflow.
  - Tradeoff: Dwie implementacje dalej istnieją.
  - Confidence: HIGH.
  - Blind spot: Przypadki spoza tabeli.
- **Decision**: FIXED (Fix A)

### F5 — Krok podsumowania: sprzeczny kontrakt i zagnieżdżona ścieżka raportu

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, zmiany 1 i 2
- **Detail**: Plan wymieniał osobny krok podsumowania, a jednocześnie kazał połączyć go z krokiem Strykera. Bez `if:` osobny krok nie ruszy po czerwonym Strykerze. `runStep.files` nie tworzy katalogów (`workflow-steps.ts:303-304`).
- **Fix**: Jeden krok: stryker, zapis kodu wyjścia, `--check`, podsumowanie, wyjście z kodem błędu. Helper dostaje tworzenie katalogów nadrzędnych.
- **Decision**: FIXED

### F6 — vitest.stryker.config.ts poza typecheckiem i kopiuje ustawienia unit

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Faza 1, zmiana 3
- **Detail**: `include` w tsconfig obejmuje tylko `vitest.config.ts`. Kopia env z wyłączonym tracingiem LangSmith może się rozjechać, a wtedy testy wyślą dane do LangSmith (`vitest.config.ts:8-9`).
- **Fix**: Dopisać `vitest.stryker.config.ts` do `include`. Wspólne ustawienia brać z `vitest.config.ts`.
- **Decision**: FIXED

### F7 — Kolejność próbnych PR względem merge'a i reguły „Manual przed PR”

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 3, Manual 3.2–3.4
- **Detail**: Plan nie mówił, z jakiej gałęzi idą próbne PR; z `main` przed merge'em nie mają workflow. Nie wskazywał też, gdzie zapisać wynik 3.4, który powstaje dopiero po merge'u.
- **Fix**: 3.2 i 3.3 jako szkicowe PR z gałęzi od `mutation-testing`, przed impl-review. 3.4 po merge'u, z zapisem w commicie archiwizacji.
- **Decision**: FIXED

### F8 — CodeQL skanuje nowy workflow

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2, Success Criteria
- **Detail**: `security.yml:297` skanuje język `actions`, więc `mutation.yml` przechodzi przez `sast`.
- **Fix**: Dopisać do Manual 2.4 „`sast` zielony na PR tej zmiany”.
- **Decision**: FIXED
