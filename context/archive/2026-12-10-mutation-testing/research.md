---
date: 2026-12-10T00:43:34+01:00
researcher: Mariusz Złotucha (z Claude)
git_commit: e86dfd6f3e0a9e183d38685c8d04a1b15e70c344
branch: main
repository: langchain-agent-template
topic: "Jak dodać testy mutacyjne kluczowych modułów (domena, zatwierdzenia, metryki) jako check PR, mutując tylko zmienione pliki?"
tags: [research, mutation-testing, stryker, vitest, ci, github-actions]
status: complete
last_updated: 2026-12-10
last_updated_by: Mariusz Złotucha (z Claude)
---

# Research: testy mutacyjne kluczowych modułów jako check PR

**Date**: 2026-12-10T00:43:34+01:00
**Researcher**: Mariusz Złotucha (z Claude)
**Git Commit**: e86dfd6f3e0a9e183d38685c8d04a1b15e70c344
**Branch**: main
**Repository**: langchain-agent-template

## Research Question

Jak dodać testy mutacyjne kluczowych modułów (domena, zatwierdzenia, metryki) jako check PR, mutując tylko zmienione pliki? Wycinek S-32 w `context/foundation/roadmap.md:370-381` dopisuje do listy budżety (po S-12) i każe trzymać `test:integration` poza mutacjami.

## Summary

Da się to zrobić StrykerJS 10.1.1 z `@stryker-mutator/vitest-runner` w nowym workflow `.github/workflows/mutation.yml`, zbudowanym według wzorca `security.yml`. Trzy warunki wynikają z wersji w repo:

1. **Wersja Strykera ≥ 10.1.1.** Runner ma peer `vitest: >=2.0.0` i `node: >=22.0.0` (sprawdzone `npm view`). Vitest 5 zmienił separator nazw testów; przed PR #6214 (wydanie 10.1.0) filtr testów nic nie trafiał i każdy pokryty mutant wychodził jako Survived.
2. **Osobny config Vitest bez `projects`.** Runner ładuje wszystkie projekty z `vitest.config.ts` (w tym `integration` z testcontainers) i nie ma opcji wyboru projektu (issue #6215, PR #6216 otwarty). Issue #6213 (otwarte) opisuje fałszywe Survived przy `projects`. Plik `vitest.stryker.config.ts` z `include` projektu `unit` i bez `projects` omija oba problemy.
3. **Bez `@stryker-mutator/typescript-checker`.** TypeScript 7.0.2 (`package.json:68`) nie ma klasycznego API kompilatora w eksporcie `"."`, a tryb `experimentalNativePreview` checkera wymaga TS 6 pod nazwą `typescript`. Tracimy tylko odsiewanie mutantów z błędem typu.

Stryker nie ma trybu „mutuj diff”. Listę zmienionych plików liczy job `changes` (`git diff --name-only --diff-filter=d origin/$BASE_REF...HEAD`), filtruje ją do listy kluczowych modułów i przekazuje do `--mutate`. Mutować trzeba całe pliki: zakresy linii łapią tylko mutanty leżące w całości w zakresie (issue #6357). Gdy lista jest pusta, job `mutation` jest pomijany przez `if:` na poziomie joba, co spełnia required check (`ci.yml:18-20`). Bramka to `thresholds.break`: wynik `< break` daje kod wyjścia 1, wynik liczony tylko z mutowanych plików.

Koszt: przebieg `npx vitest run --project unit` na tej maszynie trwa 44,69 s (115 plików, 1597 testów). Stryker uruchamia dla mutanta tylko testy, które go pokrywają (perTest, zawsze włączony w runnerze vitest), więc czas zależy od pliku. Najdroższe są pliki pokryte testami HTTP (`approvals.service.ts`, 444 linie).

## Detailed Findings

### 1. Kluczowe moduły i ich testy

Mapa z grepu importów w `tests/` (sprawdzone: bezpośrednie importy każdego pliku; nie sprawdzono pokrycia v8 per plik).

**Domena** (`src/domain/*`, bez frameworka): `identity.ts` (24 linie), `refund.ts` (73), `ticket.ts` (28), `triage.ts` (16), `usage-day.ts` (15). Każdy ma testy jednostkowe; `triage.ts` tylko pośrednio przez `tests/graph/ticket-triage.test.ts`.

**Zatwierdzenia**: `src/config/refund-policy.ts`, `src/workflows/refund.workflow.ts` (241), `src/agents/support/approval-ttl.ts`, `approval-policy.ts`, `approvals.ts`, `approval-description.ts`, `refund-approval.ts`, `src/tools/request-refund.tool.ts` (137), `src/api/conversations/approvals.service.ts` (444). Wszystkie mają testy w projekcie `unit` (w tym `tests/graph/**`). `approvals.service.ts` importuje bezpośrednio tylko `tests/integration/refund-approval-postgres.test.ts`, ale testy HTTP `tests/unit/api/approvals.test.ts` wykonują go przez aplikację Nest.

**Metryki i zużycie**: `src/adapters/prometheus-metrics.ts` (188), `src/api/metrics/metrics.controller.ts`, `src/api/common/metrics/http-metrics.middleware.ts`, `src/api/common/metrics/turn-metrics.ts` (tylko pośrednio), `src/observability/run-usage.ts` (379), `model-usage.ts`, `model-prices.ts`, `token-estimate.ts`, `src/agents/support/turn-usage.ts`, `turn-stats.ts`. `src/ports/metrics.ts` to same typy: nie ma czego mutować.

**Budżety** (S-12 `token-budgets` jest zarchiwizowany, więc warunek z roadmapy jest spełniony): `src/middleware/run-token-budget.ts` (126), `run-limit-reset.ts` (tylko pośrednio przez `src/middleware/stack.ts:32`), `src/api/common/budget/tenant-budget.guard.ts`, `src/tools/context-budget.ts`, `src/adapters/in-memory-usage-ledger.ts`, `src/adapters/pg-usage-ledger.ts`.

Jedyny plik z tych czterech obszarów pokryty tylko testami integracyjnymi: `src/adapters/pg-usage-ledger.ts` (`tests/integration/pg-usage-ledger.test.ts`, `core-persistence.test.ts`). Przebieg bez Dockera da mu same Survived/NoCoverage, więc nie trafia na listę.

Dekoratory występują w `src/` tylko pod `src/api/**`. Instrumenter Strykera 10 (Babel 8) ma `plugin-proposal-decorators` w trybie `legacy`, zgodnym z `experimentalDecorators` z `tsconfig.json`.

### 2. Testy ryzykowne pod Strykerem

- `tests/unit/architecture.test.ts:253` czyta `src/` z dysku (`tests/support/import-graph.ts:6,117`) i sprawdza reguły importów wyrażeniami regularnymi. W sandboksie przeczyta kod zinstrumentowany. Nie wykonuje kodu `src`, więc nie zabija mutantów: wykluczyć z configu Strykera.
- `tests/unit/hooks/agent-hooks.test.ts:22,51,74,99` kopiuje `.claude/` i uruchamia `git`/`bash`. Poza obszarami: wykluczyć.
- `tests/unit/prompts/registry.test.ts:25,50` haszuje teksty promptów w czasie działania, nie pliki. Instrumentacja nie zmienia haszy.
- Prawdziwe timery: `tests/unit/tools/request-refund.test.ts:239` (50 ms), `tests/graph/support-agent.test.ts:989` (100 ms), `tests/unit/api/conversations.service.test.ts:236`. Pod obciążeniem CPU mogą migać.
- Kod, który może wisieć pod mutacją: `appendWithRetry` w `src/workflows/refund.workflow.ts:193-205` (pętla `for(;;)` z `setTimeout`, domyślnie 500 ms). Mutant na warunku wyjścia skończy się Timeout, które Stryker liczy jako wykryte. Koszt to czas, nie fałszywy wynik.
- `src/adapters/prometheus-metrics.ts:34,51` woła `collectDefaultMetrics`, którego prom-client 15.1.3 nie umie zatrzymać (komentarz `:181`). W długo żyjącym workerze Strykera monitor pętli zdarzeń zostaje po każdej instancji. Do sprawdzenia przy pierwszym pomiarze.
- Testy HTTP (`tests/support/http-app.ts:63`) słuchają na `127.0.0.1:0`: współbieżność bezpieczna, ale to główny koszt na mutanta.
- `npx vitest list --project unit` kończy się błędem `No test suite found in file .../tests/unit/adapters/in-memory-usage-ledger.test.ts` (plik woła tylko `describeUsageLedgerContract`). `vitest run` działa. Runner Strykera nie używa `vitest list` [wniosek z dokumentacji, nie uruchamiano].

### 3. StrykerJS 10.1.1: ustawienia

Źródła: release v10.1.1 (2026-10-23), `npm view`, rozpakowane tarballe 10.1.1, dokumentacja stryker-mutator.io.

- Runner vitest zawsze używa analizy perTest, sam ustawia `coverage.enabled: false` i `bail: 1`. Opcje: `vitest.configFile`, `vitest.dir`, `vitest.related` (domyślnie `true`), `vitest.pool`.
- `thresholds: {high, low, break}`: trzeba podać wszystkie trzy albo żadnej. `break: null` (domyślne) nigdy nie psuje buildu. Warunek błędu: `mutationScore < break` (`core/dist/src/reporters/mutation-test-report-helper.js`, `determineExitCode`).
- Pusta lista `--mutate`: Stryker ostrzega `No files found for mutation...` i robi dry run. Przy 0 mutantach wynik to NaN, a `NaN < break` daje fałsz, więc kod 0 [wniosek z kodu, nie uruchamiano]. Workflow i tak pomija job przy pustej liście.
- `ignoreStatic: true` pomija mutanty statyczne (wykonywane tylko przy ładowaniu modułu). Skraca przebieg.
- Otwarte błędy, które mogą dać fałszywe Survived: #6335 (wyścig `bail` na vitest 5.1.0; obejście `disableBail: true`), #6213 (projekty; obejście: config bez `projects`), #6146 (otwarty PR: przebieg z 0 testów nie powinien dawać Survived). Wniosek: próg `break` ustawić z marginesem od pierwszego pomiaru.
- Raporty: `clear-text`, `json`, `html`. Nie ma reportera do podsumowania joba GitHuba: podsumowanie trzeba złożyć z `reports/mutation/mutation.json`. Reporter `dashboard` wysyła wyniki do stryker-mutator.io i wymaga klucza: nie używać.
- `incremental: true` przechowuje wyniki w `reports/stryker-incremental.json`. W CI wymaga cache między biegami, a issue #6004 opisuje niestabilne identyfikatory testów vitest. Przy mutowaniu samych zmienionych plików zysk jest mały.
- Alternatywa awaryjna: runner `command` (`npx vitest run --project unit` na każdego mutanta) jest wielokrotnie wolniejszy. Innego utrzymywanego narzędzia mutacyjnego dla JS/TS nie znaleziono (wyszukiwanie npm, niewyczerpujące).

### 4. Konwencje CI do skopiowania

- Każdy `uses:` przypięty pełnym SHA z komentarzem `# vX.Y.Z` (`ci.yml`, `security.yml`). Node: `actions/setup-node@949feb2… # v7.1.0`, `node-version-file: .nvmrc`, `cache: npm` (`ci.yml:70-76`), potem `npm ci`.
- Lista zmienionych plików: job `changes` z czystym `git`, bez akcji zewnętrznych (`security.yml:57-87`, `git diff --name-only "origin/$BASE_REF...HEAD"` w `:78`). Wartości trafiają do skryptu przez `env:`, nigdy `${{ }}` w `run`.
- Required check: bez `paths`/`paths-ignore` na triggerze; pomijanie przez `if:` na jobie, w formie bezpiecznej `!cancelled() && needs.changes.outputs.X != 'false'` (`ci.yml:18-20`, `security.yml:52-56`, `:270-271`).
- Testy workflow mieszkają w `tools/code-reviewer/tests/*-workflow.test.ts` i biegną w `npm run review:check`. `security-workflow.test.ts:77-184` sprawdza: triggery bez filtrów ścieżek, dokładny zbiór jobów, `timeout-minutes`, brak `continue-on-error` i `if` na krokach, concurrency, `permissions: {contents: read}`, piny SHA, brak `${{` w `run`, nazwane unikalne kroki. Krok `changes` jest wykonywany z atrapą `git` (`:315-372`, helper `tests/helpers/workflow-steps.ts`).
- `CLAUDE.md:12` wylicza pliki wymagające `npm run review:check`: nowy workflow trzeba dopisać.
- Dependabot (`.github/dependabot.yml`) podbija npm w trybie `lockfile-only` i pomija majory. Pakiety Strykera trzeba przypiąć dokładnie w `package.json` (zmiana wersji to zmiana planu).

## Code References

- `context/foundation/roadmap.md:370-381` - wycinek S-32: zakres, próg do ustalenia, poza `test:integration`
- `package.json:68` - `typescript: 7.0.2` (blokuje checker)
- `vitest.config.ts` - projekty `unit` i `integration` (integration z `globalSetup` testcontainers)
- `.github/workflows/ci.yml:18-20` - uzasadnienie pomijania jobów przez `if:`
- `.github/workflows/security.yml:57-87` - job `changes` do skopiowania
- `.github/workflows/security.yml:270-271` - `if:` bezpieczny dla required check
- `tools/code-reviewer/tests/security-workflow.test.ts:77-372` - wzór testu nowego workflow
- `tests/unit/architecture.test.ts:253` - czyta `src/` z dysku
- `tests/unit/hooks/agent-hooks.test.ts:22` - kopiuje `.claude/`, uruchamia procesy
- `src/workflows/refund.workflow.ts:193-205` - pętla ponowień z prawdziwym `setTimeout`
- `src/adapters/prometheus-metrics.ts:181` - `collectDefaultMetrics` bez zatrzymania

## Architecture Insights

- Stryker i jego config to narzędzie deweloperskie: `stryker.config.mjs`, `vitest.stryker.config.ts` w korzeniu repo, nie w `src/`. Granic z `tests/unit/architecture.test.ts` to nie dotyka.
- Listę kluczowych modułów warto trzymać w jednym miejscu (np. globy w `stryker.config.mjs` albo plik czytany przez krok `changes`), żeby lokalny `npx stryker run` na całości i CI na diffie mutowały ten sam zbiór. Krok `changes` bierze przecięcie diffu z tą listą.
- Plik testowy w diffie nie trafia do `--mutate`. Zmiana samego testu kluczowego modułu nie uruchamia mutacji, chyba że plan zdecyduje inaczej (np. mutuj moduł, gdy zmieniono jego test).

## Historical Context (from prior changes)

- `context/archive/2026-12-09-security-scans-in-ci/plan.md:79,87-89,137` - osobny plik workflow, bez filtrów ścieżek, id joba = nazwa checku w rulesecie; check dodawany do rulesetu `28815750` (`integration_id: 15368`) dopiero po merge'u workflow na `main`.
- `context/archive/2026-12-09-security-scans-in-ci/reviews/impl-review.md:123-135` (F8) - testy porównujące tekst przepuszczały `continue-on-error`, `if` na krokach i `cancel-in-progress: true`; poprawka: zakazać ich wprost i wykonywać kroki z atrapami.
- `context/archive/2026-12-07-prompt-versions/reviews/impl-review.md:55` i `security-scans-in-ci` F8 - recenzenci robili ręczne próby mutacji; ten wycinek je automatyzuje.

## Related Research

Nie dotyczy: żadna wcześniejsza zmiana nie badała testów mutacyjnych.

## Open Questions

- **Próg `break`**: roadmapa zostawia go zespołowi, start od pierwszego pomiaru i potem tylko w górę. Przez otwarte błędy #6335/#6213/#6146 warto zostawić margines.
- **Dokładna lista kluczowych modułów**: czy `approvals.service.ts`, `metrics.controller.ts` i `tenant-budget.guard.ts` (Nest, testy HTTP, drogie mutanty) wchodzą od razu, czy w drugim kroku.
- **Push na `main`**: tylko `pull_request` (jak `evals`) czy także push.
- **Kiedy check staje się wymagany**: po merge'u i próbnym PR z przeżywającym mutantem, z potwierdzeniem właściciela przy zmianie rulesetu.
- **Niezweryfikowane uruchomieniem**: pierwszy przebieg Strykera na tym repo (czas na plik, fałszywe Survived, wyciek `collectDefaultMetrics`) i zachowanie przy pustej liście. To pierwsza faza planu.
- Dokumentacja jest niespójna co do wymaganych checków: `README.md:537` (`check` + `ai-review`), `CODE_REVIEW.md:93` (`check`, `integration`, `ai-review`). Nowy check trzeba dopisać w obu, a niespójność poprawić przy okazji.
