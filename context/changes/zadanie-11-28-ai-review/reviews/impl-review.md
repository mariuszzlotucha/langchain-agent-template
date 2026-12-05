<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Agent-recenzent PR i wymagany check `ai-review`

- **Plan**: context/changes/zadanie-11-28-ai-review/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automatyczne kryteria 1.1–1.4, 2.1–2.3, 3.1–3.3, 4.1–4.2 uruchomione ponownie 2026-12-05: wszystkie PASS (pakiet 113 testów, korzeń 168, `validate` exit 0, pusty diff exit 2). Ręczne 1.5, 2.4–2.6, 3.4, 4.3 czekają (`- [ ]`), żadne nie jest odhaczone bez dowodu.

## Findings

### F1 — Schemat ma score przed rationale

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: tools/code-reviewer/schemas/review-result.ts (ReviewCriterion), tools/code-reviewer/agent.ts:252
- **Detail**: Plan (faza 1, Intent) i zadanie 11.27 wymagają `rationale` przed `score`. Port zachował kolejność ze streak-board: `{ score, rationale }`. Ten sam porządek trafia do JSON schema wysyłanego modelowi, więc model najpierw daje liczbę, potem uzasadnienie. Prompt, testy i asercje evali nie zależą od kolejności kluczy.
- **Fix A ⭐ Recommended**: Zamień kolejność pól na `rationale`, `score` i powtórz evale (3.4).
  - Strength: Zgodne z planem i regułą 11.27 (uzasadnienie przed werdyktem), zmiana w jednym pliku.
  - Tradeoff: Zachowanie GLM-5.1 dostrojone na evalach streak-board ze starą kolejnością; potrzebny płatny przebieg.
  - Confidence: MED — reguła sprawdza się u sędziów, ale nie zmierzono jej na tym modelu.
  - Blind spot: Czy GLM-5.1 przy innej kolejności częściej ucina JSON.
- **Fix B**: Zostaw kod, popraw tekst planu i 11.28 (score przed rationale, jak we wzorze).
  - Strength: Zero ryzyka dla dostrojonego zachowania; zgodne z kodem.
  - Tradeoff: Odstępstwo od reguły z 11.27 w repozytorium, które ją przyjęło.
  - Confidence: HIGH — kod działa i jest przetestowany.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A): rationale przed score w schemacie i prompcie; evale 3.4 do powtórzenia

### F2 — Etykieta `ai-cr:review` pozwala losować ponownie po `fail`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/review.yml:29, 61-73
- **Detail**: Komentarz mówi „not to re-roll a fail”, ale nic tego nie wymusza. Etykieta `ai-cr:review` zawsze uruchamia nowy przegląd tego samego commita. Model jest niedeterministyczny, więc kto może dodać etykietę, może powtarzać przegląd aż do `pass`.
- **Fix**: W trybie `review` przy zdarzeniu `labeled` odmów, gdy SHA głowy się nie zmienił, a PR ma `ai-cr:failed` (po `error` etykiety nie ma, więc ponowienie dalej działa). Test w `ai-review-workflow.test.ts`.
  - Strength: Zamienia regułę z komentarza w wymuszenie; testowalne na istniejącym helperze z atrapą `gh`.
  - Tradeoff: Ponowna ocena po zmianie promptu albo modelu wymaga nowego commita.
  - Confidence: HIGH — helper już obsługuje etykiety i atrapy `gh api`.
  - Blind spot: Odstępstwo od wzoru streak-board.
- **Decision**: FIXED: krok `reroll` w review.yml odmawia ai-cr:review po fail na tym samym SHA; 5 testów

### F3 — PR Dependabota z akcjami kończą się `error`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/dependabot.yml:49, .github/workflows/review.yml:161
- **Detail**: Przebiegi wywołane przez Dependabota nie dostają sekretów repozytorium. PR npm (tylko lockfile) przechodzą jako `skipped`. PR `github-actions` zmieniają `.github/workflows/*.yml`, więc mają niepusty diff, kończą się `error` i co miesiąc blokują wymagany check. README §5 tego nie opisuje.
- **Fix A ⭐ Recommended**: Dodaj `OPENROUTER_API_KEY` jako Dependabot secret i dopisz to w README §5 oraz `CODE_REVIEW.md` §5.
  - Strength: Podbicia akcji dostają prawdziwy przegląd, bez wyjątków w workflow.
  - Tradeoff: Klucz dostępny także dla przebiegów Dependabota; koszt kilku przeglądów miesięcznie.
  - Confidence: HIGH — mechanizm Dependabot secrets jest do tego przeznaczony.
  - Blind spot: None significant.
- **Fix B**: Opisz w README ścieżkę break-glass (ręczny merge przez właściciela) dla PR Dependabota.
  - Strength: Klucz zostaje tylko w sekretach Actions.
  - Tradeoff: Ręczna praca co miesiąc; check pozostaje czerwony.
  - Confidence: HIGH.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A): opis w README §5.1 i CODE_REVIEW §5; Dependabot secret ustawia właściciel w GitHubie

### F4 — PR może zmienić `review.yml` i bramkę

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/review.yml:7-8, 36
- **Detail**: Przy `pull_request` PR z gałęzi tego repozytorium może zmienić `review.yml` albo dodać job o nazwie `ai-review` i wypisać sekret albo dać zielony check. Ryzyko jest opisane w README i przyjęte we wzorze. Repozytorium jest prywatne z jednym właścicielem. Nie ma pliku CODEOWNERS.
- **Fix**: Dodaj CODEOWNERS z `.github/** @<właściciel>` i wymóg przeglądu właściciela w rulesecie `main`; utrzymaj limit kredytu klucza.
  - Strength: Zmiana bramki wymaga świadomej zgody właściciela.
  - Tradeoff: Przy jednym autorze to głównie formalność.
  - Confidence: MED — wartość rośnie dopiero z drugim współtwórcą.
  - Blind spot: Ustawienia rulesetu nie są w repozytorium.
- **Decision**: FIXED: .github/CODEOWNERS (/.github/, /tools/code-reviewer/); wymóg Code Owners w rulesecie ustawia właściciel

### F5 — Plan nie opisuje dwóch faktów z implementacji

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/zadanie-11-28-ai-review/plan.md (Desired End State, faza 2)
- **Detail**: `plan.md` wspomina `npm run review:test`, którego nie ma (jest `review:check`). Nie opisuje też pobierania głowy PR z `github.token` przez `GIT_CONFIG_*` (repo prywatne) ani `fetch-depth: 0` w `ci.yml`. Oba są w 11.28 i README.
- **Fix**: Popraw `review:test` na `review:check` i dopisz addendum o tokenie i `fetch-depth: 0` w `plan.md`.
- **Decision**: FIXED: review:check w Desired End State, addendum w plan.md

### F6 — `PR_BODY` w jednej zmiennej środowiska

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/review.yml:163-164, .github/actions/ai-reviewer/action.yml:431-432
- **Detail**: Linux ogranicza jedną zmienną do 128 KiB. Bardzo długi opis z wielobajtowymi znakami da `E2BIG` i `error` (fail closed).
- **Fix**: Opisz limit w README §5 (zmiana na plik wymaga zmian w CLI).
- **Decision**: FIXED: limit 128 KiB opisany w README §5.2

### F7 — Linie użycia w podsumowaniu kroku z niezaufanego stderr

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/actions/ai-reviewer/action.yml:477-503
- **Detail**: `usage_line` i `note_line` to pierwsze linie stderr zaczynające się od `model=` i `note: `. Wieloliniowy błąd dostawcy może je podrobić, a ``` rozbija blok kodu w podsumowaniu. Dotyczy tylko Markdownu podsumowania, nie komend workflow.
- **Fix**: Usuń backticki z obu linii przed zapisem do `GITHUB_STEP_SUMMARY`.
- **Decision**: FIXED: backticki usuwane z usage_line i note_line; test

### F8 — Zapytanie o check-runs bez paginacji

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/review.yml:85
- **Detail**: Ponowna ocena czyta jedną stronę 100 przebiegów. Przy ponad 100 przebiegach dla jednego SHA może pominąć najnowszy. Mało prawdopodobne.
- **Fix**: `gh api --paginate --slurp` i wybór najnowszego.
- **Decision**: FIXED: gh api --paginate --slurp + jq w obu zapytaniach o check-runs

### F9 — `git()` w providerze evali bez limitu czasu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: tools/code-reviewer/evals/provider.ts:189-196
- **Detail**: `tools.ts` używa limitu 15 s dla git, provider evali nie ma żadnego.
- **Fix**: Dodaj `timeout: 15_000` jak w `tools.ts`.
- **Decision**: FIXED: timeout 15_000 w git() providera

### F10 — Brakujący SHA przypadku historii daje nieczytelny błąd testu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: .github/workflows/ci.yml (check, `fetch-depth: 0`), tools/code-reviewer/tests/evals.test.ts
- **Detail**: Test evali buduje diffy z SHA `afb8122` i `a99fe6e`. Gdy SHA zniknie z historii (np. po przepisaniu `main`), test padnie bez wskazania przyczyny. `fetch-depth: 0` wydłuża też klon w jobie `check`.
- **Fix**: W teście sprawdź `git cat-file -e <sha>` i podaj w komunikacie brakujący SHA i nazwę przypadku.
- **Decision**: FIXED: assertCommitsPresent() z nazwą przypadku i SHA
