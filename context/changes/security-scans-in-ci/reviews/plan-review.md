<!-- PLAN-REVIEW-REPORT -->
# Plan Review: SAST i skan sekretów jako wymagane checki PR

- **Plan**: context/changes/security-scans-in-ci/plan.md
- **Mode**: Deep
- **Date**: 2026-12-09
- **Verdict**: REVISE (po triage: SOUND)
- **Findings**: 2 critical, 4 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | FAIL |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

Grounding: 10/10 paths ✓, 5/5 symbols ✓, brief↔plan ✓. Jedna błędna kotwica wiersza (F8).

Sprawdzone poza repo: źródła `github/codeql-action` v4.39.6 (flaga `DiffInformedQueries`) i Gitleaks 8.30.1 w Dockerze na próbnym repo z commitem scalającym.

## Findings

### F1 — CodeQL na PR zwraca tylko znaleziska z linii diffu

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Desired End State; Phase 2 pkt 3–4; wiersz 4.2
- **Detail**: Plan obiecuje bramkę na całe repo. `codeql-action` v4.39.6 ma flagę `DiffInformedQueries` z wartością domyślną `true` (`src/feature-flags.ts`). Na zdarzeniu `pull_request` akcja ogranicza zapytania do zakresów diffu (`restrictAlertsTo`, `src/analyze.ts:286`) i filtruje alerty (`src/upload-lib.ts:1078`). SARIF na PR zawiera więc tylko znaleziska z diffu. Skutki: podatność w niezmienionym pliku nie blokuje PR; wiersz 4.2 („dokładnie jeden wyjątek”) nie przejdzie; ostrzeżenie o niepasującym wyjątku pojawi się na każdym PR. Pełna analiza biegnie tylko na `push` do `main`.
- **Fix A ⭐ Recommended**: W `env` joba `sast` ustaw `CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false"`, dodaj test niezmiennika na tę zmienną, a wyjątek niepasujący do żadnego wyniku kończy krok kodem 1 zamiast ostrzeżenia.
  - Strength: Zgodne z decyzją „w dowolnym pliku repo”. Nadpisanie zmienną jest w kodzie akcji (`src/feature-flags.ts:452`).
  - Tradeoff: Pełna analiza przy każdym PR (zmierzone lokalnie: 16 s budowy bazy i 40 s analizy). PR, który naprawia wyjątkowany kod, musi usunąć wpis.
  - Confidence: HIGH — flaga i jej nadpisanie przeczytane w źródłach v4.39.6.
  - Blind spot: Zmienna to wewnętrzny przełącznik. Po zmianie nazwy wykryje to tylko błąd niepasującego wyjątku, dopóki lista wyjątków nie jest pusta.
- **Fix B**: Przyjmij tryb diffu na PR i zmień Desired End State: PR blokują znaleziska z diffu, pełny skan jest tylko na `main` i nie blokuje.
  - Strength: Domyślne zachowanie akcji, krótszy job.
  - Tradeoff: Sprzeczne z wyborem z wywiadu; nowy przepływ danych do starego kodu może przejść.
  - Confidence: MED — nie sprawdzono, które alerty przepływu danych tryb diffu zachowuje.
  - Blind spot: Zachowanie dla źródła w diffie i ujścia poza nim.
- **Decision**: FIXED via Fix A

### F2 — Sekret dodany w commicie scalającym nie jest skanowany

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: End-State Alignment
- **Location**: Phase 1 pkt 3 i 4
- **Detail**: Plan obiecuje „sekret w dowolnym commicie PR”. `git log -p` nie pokazuje diffu commitów scalających. Próba w Dockerze: gałąź scala `main` i w tym commicie dodaje `API_KEY`. Zakres `base..head` dał „1 commits scanned, no leaks found”. Z opcją `--diff-merges=first-parent`: „2 commits scanned, leaks found: 1”. README (5.2) zaleca scalanie `main` do gałęzi, więc takie commity są tu zwykłą praktyką. Autotest tego przypadku nie obejmuje.
- **Fix**: Dodaj `--diff-merges=first-parent` do `log_opts` (tabela w pkt 3) i trzeci przypadek w autoteście: klucz tylko w commicie scalającym. W README 5.4 dopisz, że diff scalenia `main` pokazuje też zmiany z `main`, więc wyjątki stałe idą do `gitleaks.toml`, a nie do odcisków commitów.
- **Decision**: FIXED

### F3 — Helper testów nie daje tego, co plan zakłada

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1 pkt 5–6; Phase 2 pkt 7
- **Detail**: `loadSteps` zwraca płaską listę bez identyfikatorów jobów, a `WorkflowStep` ma tylko `name`, `if`, `run`, `shell` (`tools/code-reviewer/tests/helpers/workflow-steps.ts:45-50`, `:172-179`), więc asercje o `uses`, `with`, `env` i uprawnieniach joba nie skompilują się. Opcja `files` przyjmuje tylko tekst i nie tworzy podkatalogów (`:223-224`). `runStep` bierze pierwszy krok o danej nazwie ze wszystkich jobów (`:202`) i uruchamia go jako `bash -e`, bez `pipefail` (`:255`).
- **Fix**: W planie zapisz: asercje na poziomie joba czytają YAML własnym `parse()` (wzór: `ai-review-workflow.test.ts:484`); SARIF to `JSON.stringify` zapisany płasko albo w `runner-temp/`; nazwy kroków `run:` są unikalne w całym pliku; krok bramki sam ustawia `set -o pipefail`.
- **Decision**: FIXED

### F4 — `cell` i `SECRET_FILE` są prywatne, a testy pokrywają 3 z 10 globów

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 2 pkt 5–7
- **Detail**: Plan podaje kontrakt `cell` wprost, ale funkcja nie jest eksportowana (`tools/code-reviewer/evals/report.ts:107`). Plan twierdzi też, że istniejące testy pilnują zbioru ścieżek `SECRET_FILE`. Jeden test (`tools/code-reviewer/tests/tools.test.ts:183-198`) sprawdza 5 ścieżek z 3 globów i nie ma przypadku negatywnego. `cell` ma 6 wywołań, z czego 3 w punktach listy, nie w tabeli (`report.ts:202`, `:226`, `:283`).
- **Fix**: Test `cell` przez `renderReport` w `evals.test.ts:564`; test `SECRET_FILE` przez `readFile.execute` dla wszystkich 10 globów plus ścieżka podobna, która ma przejść. Bez nowych eksportów.
- **Decision**: FIXED

### F5 — Poprawki kodu sprawdza dopiero CI i brak reguły na porażkę

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Phase 2 Success Criteria
- **Detail**: Kryteria 2.3 i 2.4 testują bramkę na SARIF zbudowanym ręcznie. Nic przed PR nie sprawdza, czy CodeQL przestał zgłaszać `report.ts:108` i `tools.ts:76` ani czy odcisk w `allowlist.json` nadal pasuje. Plan nie mówi, co robić, gdy poprawka nie gasi znaleziska.
- **Fix A ⭐ Recommended**: Lokalny przebieg CodeQL 2.27.6 jako kryterium fazy 2: paczka z sumą kontrolną do katalogu tymczasowego, analiza z konfiguracją z repo; oczekiwany wynik to jedno znalezisko (`safe-compare.ts`) z odciskiem zgodnym z wyjątkiem. Reguła: gdy poprawka nie gasi znaleziska, zmień poprawkę, bez nowego wyjątku.
  - Strength: Błąd widać przed PR; ten przebieg wykonano podczas planowania (pobranie 30 s, analiza poniżej minuty).
  - Tradeoff: 560 MB pobrania, 1,4 GB na dysku.
  - Confidence: HIGH — te same polecenia dały tabelę w planie.
  - Blind spot: Lokalny przebieg CLI podlega temu samemu pytaniu licencyjnemu co T31.
- **Fix B**: Tylko reguła w planie, weryfikacja w CI.
  - Strength: Bez pobierania.
  - Tradeoff: Każda nieudana poprawka to push i kilka minut CI.
  - Confidence: MED — reguła nie skraca pętli.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A

### F6 — Wiersze 4.2 i 4.3 nie mieszczą się w regule z lessons.md

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 4; Phase 3 pkt 1–2
- **Detail**: `context/foundation/lessons.md` wymaga sprawdzeń ręcznych przed impl-review i przed PR. 4.2 wymaga otwartego PR, a 4.3 merge'a. Plan nie mówi, gdzie trafia zapis 4.3 ani kiedy wolno archiwizować. README i `CODE_REVIEW.md` po merge'u nazwą checki wymaganymi, zanim ruleset się zmieni.
- **Fix**: W Phase 4 zapisz kolejność: 4.1 przed impl-review; 4.2 zaraz po otwarciu PR, zapis w tym samym PR; 4.3 po merge'u, zapis na gałęzi `chore/archive-security-scans-in-ci`, archiwizacja dopiero po nim. Zdania w dokumentach: „wymagane od kroku 4.3”.
- **Decision**: FIXED

### F7 — Alert w zakładce Security żyje obok bramki

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 2 pkt 3; Phase 3 pkt 1
- **Detail**: Wysyłka SARIF zostaje włączona. Wyjątek z `allowlist.json` nie zamyka alertu w GitHubie, a niewymagany check „CodeQL” GitHuba może być czerwony przy zielonym `sast`.
- **Fix**: Jedno zdanie w README 5.4, że o merge'u decyduje `sast`, oraz ręczne odrzucenie alertu `safe-compare.ts` jako krok fazy 4.
- **Decision**: FIXED

### F8 — Błędna kotwica i za szerokie twierdzenie w Current State

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Current State Analysis
- **Detail**: `npm audit` jest w `ci.yml:79-80`, nie `:82`. Test z `ai-review-workflow.test.ts:19` pilnuje `${{` tylko w `review.yml` i `action.yml`, nie w `ci.yml`.
- **Fix**: Popraw kotwicę i zawęź zdanie.
- **Decision**: FIXED
