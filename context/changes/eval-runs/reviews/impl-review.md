<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Evale agenta w LangSmith i bramka evali w CI

- **Plan**: context/changes/eval-runs/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-06
- **Verdict**: REJECTED
- **Findings**: 1 critical, 4 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Kryteria Automated (1.1–3.2) przechodzą: `npm test -- tests/unit/evals` (59), `npx --yes js-yaml .github/workflows/ci.yml`, `npm run typecheck`, `npm run lint`, `npm test` (1095). Wiersze Manual 2.3–2.5 i 3.3–3.6 czekają.

Dodatki spoza planu (uzasadnione, bez osobnego ustalenia): `failed example runs: N` z kodem 1 (`evals/run-evals.ts:114-122`), adapter `forLangSmith` (`:53-65`), `redactKeys` w błędach skryptów, `AbortSignal.timeout(RUN_TIMEOUT_MS)` w targecie, `.strict()` także na `inputs` i `EvalReferenceSchema`.

## Findings

### F1 — Sekrety modeli i LangSmith widoczne dla `npm ci` w jobie `evals`

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:119-130
- **Detail**: Klucze `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY` i `LANGSMITH_API_KEY` są w `env:` na poziomie joba, więc widzi je każdy krok, także `npm ci` ze skryptami instalacyjnymi zależności. Cotygodniowe PR-y Dependabota zmieniają `package-lock.json`, uruchamiają `evals` i z założenia mają te same klucze w sekretach Dependabota. `postinstall` podbitego pakietu dostaje wszystkie cztery klucze. Joby `check` i `integration` robią `npm ci` bez sekretów.
- **Fix**: Przenieś sekrety z `env:` joba do `env:` kroku sprawdzenia oraz kroków `npm run evals:sync` i `npm run evals`. Zmienne `vars` i stałe mogą zostać na poziomie joba.
- **Decision**: FIXED — sekrety tylko w `env` kroków sprawdzenia, `evals:sync` i `evals`

### F2 — Przykład „250 zł już zatwierdzone” zależy od kolejności przykładów

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: evals/datasets/support-qa.jsonl:12
- **Detail**: T-1001 ma 25000 groszy. Automatyczne zwroty 20 zł i 30 zł (linie 7–8) zużywają 5000. `get_ticket` zwraca `remainingRefundableMinor`, więc gdy przykład 250 zł przyjdzie po nich, model widzi 200 zł do zwrotu i może nie wywołać `request_refund`. Wtedy `approval_expected` (próg 1.0) i `tool_trajectory` spadają do 0, a bramka zależy od kolejności przy `maxConcurrency: 2`. Plan wymagał tylko, by automatyczne zwroty mieściły się w kwocie ticketu, i przeoczył, że 250 zł to cała kwota ticketu.
- **Fix**: Zmień kwotę w przykładzie na 200 zł (≤ 20000 pozostałych po automatycznych zwrotach), zachowując treść o zatwierdzeniu przez kierownika.
- **Decision**: FIXED — kwota 200 zł; notka w etap-10 (10.8) i w `evals/README.md`

### F3 — Błąd ewaluatora znika, a bramka liczy średnią z mniejszej liczby wyników

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: evals/report.ts:12, evals/thresholds.ts:23-25
- **Detail**: langsmith 0.12 łapie wyjątek ewaluatora i tylko go wypisuje (`node_modules/langsmith/dist/evaluation/_runner.js:606-609`), bez wyniku. `collectScores` pomija brak, a `checkThresholds` liczy średnią z tego, co jest. Gdy sędzia rzuci na 3 z 13 przykładów, `groundedness` liczy się z 10 i bramka może przejść. Licznik `failedRuns` łapie tylko błędy targetu.
- **Fix**: W `run-evals.ts` (albo w czystej funkcji bramki) porównaj liczbę wyników każdego klucza z progiem z liczbą przykładów i oblej bramkę przy braku, z komentarzem w raporcie. Test w `report.test.ts` albo `thresholds.test.ts`.
  - Strength: Bramka nie przejdzie po cichu na niepełnych danych; zgodne z duchem planu („brak klucza → porażka”).
  - Tradeoff: Chwilowy błąd sędziego (limit dostawcy) daje czerwony job; zespół ponawia ręcznie, jak opisuje README.
  - Confidence: HIGH — zachowanie langsmith sprawdzone w źródle.
  - Blind spot: Nie sprawdzono, jak często sędzia faktycznie rzuca na prawdziwym modelu.
- **Decision**: FIXED — `checkThresholds(..., expectedCount)` i `judgeRun`; brak wyniku oblewa bramkę, raport wypisuje `missing scores`

### F4 — Pusty plik datasetu usuwa wszystkie przykłady w LangSmith

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: scripts/sync-dataset.ts:28,61; evals/sync-plan.ts:41
- **Detail**: `parseDatasetFile` zwraca `[]` dla pustego pliku. `planSync([], remote)` daje wszystkie id w `remove`, a `deleteExamples` działa bez ograniczenia. Ucięty albo źle zmergowany JSONL czyści wspólny dataset `support-qa` przy dowolnym PR.
- **Fix**: `scripts/sync-dataset.ts` kończy się błędem, gdy plik nie ma żadnego przykładu; test `parseDatasetFile`/`planSync` dokumentujący to zachowanie.
- **Decision**: FIXED — `planSync` rzuca błąd przy pustym pliku, z testem

### F5 — Dwa PR-y naraz synchronizują i oceniają jeden wspólny dataset

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:13-15 (concurrency), evals/run-evals.ts:104
- **Detail**: Grupa `concurrency` jest per PR. Dwa otwarte PR-y mogą wykonać sync, sync, evaluate: PR ocenia swój kod na przykładach drugiego PR. Plan świadomie wybrał wspólny dataset („Bez osobnych datasetów na PR”), ale nie opisał wyścigu.
- **Fix A ⭐ Recommended**: Osobna grupa `concurrency` dla joba `evals` (`group: evals-support-qa`, `cancel-in-progress: false`).
  - Strength: Jedna linia w YAML; sync i evaluate jednego PR idą razem, zgodnie z decyzją planu o wspólnym datasecie.
  - Tradeoff: PR-y czekają na siebie w kolejce do joba `evals` (kilka minut każdy).
  - Confidence: HIGH — standardowy mechanizm GitHub Actions.
  - Blind spot: Lokalny `npm run evals` dalej może trafić na dataset zmieniony przez CI.
- **Fix B**: Zapamiętaj wersję datasetu po sync (`as_of`) i przekaż ją do `evaluate`.
  - Strength: Brak kolejki, każdy PR ocenia dokładnie swoją wersję.
  - Tradeoff: Więcej kodu i nowe API langsmith spoza planu; wymaga sprawdzenia typów.
  - Confidence: MED — nie sprawdzono, czy `evaluate` w 0.12 przyjmuje wersję datasetu.
  - Blind spot: Sync drugiego PR nadal nadpisuje „najnowszą” wersję dla innych.
- **Decision**: FIXED differently — Fix A (grupa `concurrency` `evals-support-qa`) cofnięty po review PR #39: GitHub trzyma w grupie jeden oczekujący job i anuluje pozostałe, więc wymagany check środkowego PR byłby anulowany. Zamiast tego `selectRunExamples` w `evals/sync-plan.ts`: runner ocenia tylko przykłady z własnego pliku, pomija cudze i kończy się błędem, gdy inny sync zmienił albo usunął przykład

### F6 — langsmith wypisuje surowe błędy targetu i ewaluatora z pominięciem `redactKeys`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: evals/run-evals.ts:43-46
- **Detail**: Błędy w `evaluate` nie przechodzą przez `describeError`: langsmith robi `console.error(... ${e})` i stos. Komunikat 401 dostawcy z fragmentem klucza idzie do logu bez maskowania (GitHub maskuje tylko dokładne wartości sekretów).
- **Fix**: W targecie i w `forLangSmith` łap błąd i rzucaj `new Error(describeError(e))`.
- **Decision**: FIXED — `masked()` w `run-evals.ts` owija target i ewaluatory w `describeError`

### F7 — `awaitPendingTraceBatches` bez limitu czasu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: evals/run-evals.ts:131
- **Detail**: `src/composition.ts` owija to samo wywołanie w `flushWithTimeout`, bo klient ponawia minutami. Tu brak limitu: zawieszony flush blokuje `core.close()` do `timeout-minutes: 20`.
- **Fix**: Użyj tego samego wzorca z `TRACING_FLUSH_TIMEOUT_MS`.
- **Decision**: FIXED — `flushWithTimeout` (wyeksportowany z `src/composition.ts`) z `TRACING_FLUSH_TIMEOUT_MS`

### F8 — Brak testów logiki kodu wyjścia runnera i mapowania pól sync

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: evals/run-evals.ts:114-122, scripts/sync-dataset.ts:40-56
- **Detail**: Testy pokrywają czyste funkcje, ale nie decyzję `!gate.passed || failedRuns > 0`, wykrywanie `row.run.error` ani mapowania `reference_outputs` (create) i `outputs` (update).
- **Fix**: Wydziel czystą funkcję bramki z wierszy wyniku (razem z F3) oraz mappery żądań create/update i dodaj testy.
- **Decision**: FIXED — `judgeRun` w `evals/report.ts`, `toCreateRequests`/`toUpdateRequests` w `evals/sync-plan.ts`, z testami

### F9 — Test architektury nie broni `src/` przed importem `evals/` i `scripts/`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architecture
- **Location**: tests/support/import-graph.ts:28
- **Detail**: Reguła zabrania tylko `tests/`. `evals/` importuje `src/` i `scripts/`; dziś nie ma odwrotnego importu, ale nic go nie blokuje.
- **Fix**: Rozszerz wzorzec zakazanego importu o `evals|scripts` (zmiana istniejącego testu — poza zakresem planu, wymaga zgody).
- **Decision**: FIXED — nowa reguła `src/` ≠> `evals/`, `scripts/` w `tests/support/import-graph.ts`, test w `architecture.test.ts` (dotychczasowa reguła i jej test bez zmian)

### F10 — Filtr ścieżek `agent` pomija `.nvmrc`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: .github/workflows/ci.yml:52
- **Detail**: Sama zmiana wersji Node (`.nvmrc`) pomija `evals`. Wzorzec jest dokładnie taki jak w planie, więc to luka planu.
- **Fix**: Dodaj `^\.nvmrc$` do wzorca i notkę w `evals/README.md`.
- **Decision**: FIXED — `^\.nvmrc$` w filtrze `agent` i w `evals/README.md`

## Triage

Wszystkie ustalenia poprawione (2026-12-06). Bramka po poprawkach: `npm run typecheck`, `npm run lint`, `npm test` (1104), `npx --yes js-yaml .github/workflows/ci.yml` — PASS. Break-check: osłabienie sprawdzenia brakujących wyników i ochrony pustego pliku daje 3 czerwone testy, po odtworzeniu zielone.
