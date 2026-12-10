# Testy mutacyjne kluczowych modułów jako check PR — plan implementacji

## Overview

Dodajemy StrykerJS z runnerem vitest i nowy workflow `mutation.yml`. Na każdym PR do `main` workflow mutuje zmienione pliki z listy kluczowych modułów: domena, zatwierdzenia, metryki, budżety. PR, którego testy nie wykrywają mutacji tych plików (mutation score < `break`), dostaje czerwony check `mutation`. Po merge'u check `mutation` staje się wymagany w rulesecie `main`. Realizuje to wycinek S-32 z `context/foundation/roadmap.md:370-381`.

## Current State Analysis

- Repo nie ma żadnego narzędzia mutacyjnego. Jakość testów sprawdzały dotąd ręczne próby mutacji recenzentów: `context/archive/2026-12-07-prompt-versions/reviews/impl-review.md:55` i `context/archive/2026-12-09-security-scans-in-ci/reviews/impl-review.md:123-135`.
- `vitest.config.ts` ma dwa projekty, `unit` i `integration`. `integration` ma `globalSetup` z testcontainers, więc wymaga Dockera. Runner vitest Strykera ładuje wszystkie projekty i nie pozwala wybrać jednego (research §3).
- `typescript` jest w wersji 7.0.2 (`package.json:68`). Checker TypeScript Strykera nie działa z TS 7 (research, Summary pkt 3).
- `npx vitest run --project unit` trwa 44,69 s: 115 plików, 1597 testów (research, Summary).
- Wzorzec checku PR z jobem `changes` i bezpiecznym `if:` na jobie: `.github/workflows/security.yml:47-87`, `:270-271`. Wzorzec testów workflow: `tools/code-reviewer/tests/security-workflow.test.ts:77-372` z helperami `loadSteps` i `runStep` (`tools/code-reviewer/tests/helpers/workflow-steps.ts:247,276`).
- Ruleset `main` (id `28815750`) wymaga dziś checków `check`, `integration` i `ai-review`. `README.md:537` podaje błędnie tylko `check` i `ai-review`. `CODE_REVIEW.md:93` jest zgodny z rulesetem (research §4, Open Questions).

## Desired End State

- `npm run test:mutation` uruchamia lokalnie Strykera na całej liście kluczowych modułów, bez Dockera i bez sieci. Z flagą `-- --mutate <pliki>` mutuje tylko podane pliki.
- Workflow `Mutation` biegnie na każdym PR do `main`. Gdy PR nie zmienia żadnego pliku z listy, job `mutation` ma status `skipped`. Gdy zmienia taki plik, Stryker mutuje tylko te pliki. Check jest czerwony, gdy wynik któregoś mutowanego pliku spada więcej niż 5 punktów poniżej jego wyniku bazowego z `mutation-baseline.json`. Jest też czerwony, gdy łączny wynik przebiegu jest poniżej globalnego `break`.
- Testy w `tools/code-reviewer/tests/mutation-workflow.test.ts` pilnują niezmienników workflow. Wykonują też krok wyboru plików na atrapie `git`.
- `mutation` jest wymaganym checkiem rulesetu `main`. Próbny PR z przeżywającym mutantem jest udokumentowany jako czerwony.

Sprawdzenie: bramka `npm run typecheck && npm run lint && npm test && npm run review:check`, przebieg `npm run test:mutation` z kodem 0 oraz wpisy w `reviews/manual-checks.md`.

### Key Discoveries:

- Wymagana wersja `@stryker-mutator/vitest-runner` to co najmniej 10.1.1. Starszy runner z vitest 5 oznacza każdego pokrytego mutanta jako Survived (PR #6214, research §3 i Summary).
- Runner zawsze używa analizy perTest i sam ustawia `bail: 1`. Otwarte błędy #6335, #6213 i #6146 mogą oznaczyć wykrytego mutanta jako Survived. Obejścia: `disableBail: true` i config Vitest bez `projects` (research §3).
- `thresholds` wymaga wszystkich trzech wartości. PR jest czerwony, gdy `mutationScore < break`. Wynik liczony jest łącznie ze wszystkich mutowanych plików, a nie per plik (`core/src/reporters/mutation-test-report-helper.ts:205-210`). Bez osobnego progu per plik spadek w mocnym pliku przechodzi (plan-review F3).
- `--mutate` z CLI przyjmuje listę po przecinku i zastępuje `mutate` z configu (`core/src/stryker-cli.ts:196-198`, `util/src/deep-merge.ts:17-23`).
- Test `.ts` importujący plik `.mjs` bez `.d.mts` kończy `tsc` błędem TS7016 (próba na tsc 7.0.2 z tsconfig repo, plan-review F1).
- `runStep` uruchamia krok w pustym katalogu tymczasowym i ma prawdziwy `node` na PATH. `npm` jest zastąpiony atrapą, a `files` nie tworzy katalogów (`tools/code-reviewer/tests/helpers/workflow-steps.ts:39,282,288,303-304,313`).
- CodeQL skanuje język `actions` (`.github/workflows/security.yml:297`), więc nowy workflow przechodzi przez `sast`.
- Stryker nie ma trybu diff. Zakresy linii w `--mutate` gubią mutanty, które leżą częściowo poza zakresem (issue #6357), więc mutujemy całe pliki.
- `tests/unit/architecture.test.ts:253` czyta `src/` z dysku, a `tests/unit/hooks/agent-hooks.test.ts:22` kopiuje `.claude/` i uruchamia procesy. Oba wychodzą z configu Strykera (research §2).
- Required check: nie dajemy `paths` na trigger. Pomijamy job przez `if: !cancelled() && needs.changes.outputs.X != 'false'` (`ci.yml:18-20`, `security.yml:270-271`).
- Nowy check trafia do rulesetu dopiero po merge'u workflow na `main`, z `integration_id: 15368` (`context/archive/2026-12-09-security-scans-in-ci/plan.md:87-89,137`).

## What We're NOT Doing

- Nie mutujemy `src/adapters/pg-usage-ledger.ts`, który pokrywają tylko testy integracyjne, ani `src/ports/*`, które zawierają same typy. `test:integration` zostaje poza mutacjami.
- Nie uruchamiamy mutacji na `push` do `main` i nie dodajemy `workflow_dispatch`. Workflow ma tylko trigger PR.
- Nie mutujemy modułu, gdy PR zmienia tylko jego test. Mutujemy wyłącznie zmienione pliki z listy w `src/`.
- Nie używamy `@stryker-mutator/typescript-checker` (TS 7), trybu `incremental`, reportera `dashboard` (wysyła wyniki na zewnątrz) ani `upload-artifact` z raportem HTML.
- Nie dopisujemy testów, które podniosłyby wynik słabych plików. Próg wychodzi z pomiaru. Słaby wynik pliku trafia do `reviews/mutation-baseline.md` jako punkt do późniejszej poprawy.
- Nie zmieniamy `vitest.config.ts` ani projektów `unit` i `integration`.

## Implementation Approach

Lista kluczowych modułów jest jedynym źródłem prawdy, w pliku tekstowym. Jej reguły implementuje jeden moduł `scripts/mutation-modules.mjs`, którego używają `stryker.config.mjs`, krok `changes` workflow i sprawdzenie progów per plik. Faza 1 uruchamia Strykera lokalnie i mierzy pełną listę. Z pomiaru wychodzą `mutation-baseline.json` (wynik bazowy każdego pliku) i globalny `break`. Faza 2 dokłada workflow według wzorca `security.yml` i testy według wzorca `security-workflow.test.ts`. Szkicowy PR z pełnym przebiegiem w CI ustala `timeout-minutes`. Faza 3 aktualizuje dokumentację i wdraża check: próbne PR, merge, ruleset.

## Critical Implementation Details

- **Kolejność wdrożenia.** `mutation` trafia do rulesetu dopiero po merge'u workflow na `main` i po potwierdzeniu właściciela. Wcześniejsze dodanie zablokuje każdy PR, który jeszcze nie ma tego workflow. PR otwarte przed merge'em muszą najpierw zmergować `main`.
- **Fail closed.** Gdy job `mutation` biegnie, a lista plików jest pusta albo nie ma raportu `reports/mutation/mutation.json`, krok kończy się błędem. Przy pustej liście Stryker sam zwróciłby 0 (wynik NaN, research §3), więc zielony check nie dowodziłby niczego.

## Phase 1: Stryker lokalnie i pierwszy pomiar

### Overview

Stryker działa lokalnie na liście kluczowych modułów, bez Dockera. Pełny przebieg ustala próg `break` i czas na plik.

### Changes Required:

#### 1. Zależności i skrypt

**File**: `package.json`, `package-lock.json`

**Intent**: Dodaj Strykera z runnerem vitest jako przypięte devDependencies i skrypt do uruchamiania lokalnie i w CI.

**Contract**: `devDependencies` dostają `"@stryker-mutator/core": "10.1.1"` i `"@stryker-mutator/vitest-runner": "10.1.1"`, bez `^`. `scripts` dostaje `"test:mutation": "stryker run"`. Zmiana wersji to zmiana planu (`CLAUDE.md`, Stos i wersje). Dopisz obie wersje do Tech Stack w `docs/plan-implementacji/README.md`.

#### 2. Lista kluczowych modułów

**File**: `mutation-modules.txt` (korzeń repo)

**Intent**: Jedno miejsce z listą plików i katalogów, które mutujemy. Czyta je tylko moduł z punktu 2a.

**Contract**: Każdy wiersz zawiera jedną ścieżkę względem korzenia. Wiersz kończący się `/` oznacza katalog z plikami `*.ts` na dowolnej głębokości. Puste wiersze i wiersze od `#` są pomijane. Plik `*.test.ts` nigdy nie pasuje. Początkowa zawartość, pogrupowana komentarzami w obszary:

- domena: `src/domain/`
- zatwierdzenia:
  - `src/config/refund-policy.ts`
  - `src/workflows/refund.workflow.ts`
  - `src/agents/support/approval-ttl.ts`
  - `src/agents/support/approval-policy.ts`
  - `src/agents/support/approvals.ts`
  - `src/agents/support/approval-description.ts`
  - `src/agents/support/refund-approval.ts`
  - `src/tools/request-refund.tool.ts`
  - `src/api/conversations/approvals.service.ts`
- metryki i zużycie:
  - `src/adapters/prometheus-metrics.ts`
  - `src/api/metrics/metrics.controller.ts`
  - `src/api/common/metrics/`
  - `src/observability/run-usage.ts`
  - `src/observability/model-usage.ts`
  - `src/observability/model-prices.ts`
  - `src/observability/token-estimate.ts`
  - `src/agents/support/turn-usage.ts`
  - `src/agents/support/turn-stats.ts`
- budżety:
  - `src/middleware/run-token-budget.ts`
  - `src/middleware/run-limit-reset.ts`
  - `src/api/common/budget/`
  - `src/tools/context-budget.ts`
  - `src/adapters/in-memory-usage-ledger.ts`

#### 2a. Moduł reguł listy i progów

**File**: `scripts/mutation-modules.mjs`, `scripts/mutation-modules.d.mts`

**Intent**: Jedyna implementacja reguł listy i progów per plik. Używają jej config Strykera, krok `changes` workflow, krok Strykera w workflow i testy. Zwykły JS bez zależności, żeby działał w jobie `changes` bez `npm ci`. Plik `.d.mts` jest potrzebny, bo bez niego test `.ts` kończy `tsc` błędem TS7016.

**Contract**:
- Eksport `readModules(path)` zwraca wpisy listy.
- Eksport `mutateGlobs(entries)` zwraca globy dla Strykera. Katalog daje `<dir>**/*.ts`, a do listy dochodzi `!**/*.test.ts`.
- Eksport `selectChanged(entries, changedPaths)` zwraca zmienione pliki z listy. Katalog pasuje tylko z granicą `/`, `*.test.ts` nigdy nie pasuje.
- Eksport `checkScores(report, baseline, margin)` zwraca wiersze tabeli i listę plików poniżej `baseline − margin`. Plik bez wpisu w baseline nie ma progu per plik, więc obowiązuje go tylko globalny `break`.
- CLI `node scripts/mutation-modules.mjs --filter` czyta ścieżki ze stdin i wypisuje pasujące pliki po przecinku.
- CLI `node scripts/mutation-modules.mjs --check <mutation.json>` wypisuje tabelę Markdown na stdout. Kończy się kodem 1, gdy któryś plik jest poniżej progu albo brakuje raportu.
- Margines to 5 punktów, stała w module.

#### 2b. Wyniki bazowe per plik

**File**: `mutation-baseline.json` (korzeń repo)

**Intent**: Wynik bazowy każdego pliku z pomiaru fazy 1. Próg per plik to wynik bazowy minus 5 punktów, podnoszony tylko w górę.

**Contract**: Obiekt `{ "<ścieżka pliku>": <mutation score 0–100> }` z jednym kluczem dla każdego pliku z listy. Podniesienie wartości to zwykły commit w PR, który poprawia testy. Obniżenie wymaga uzasadnienia w PR.

#### 3. Config Vitest dla Strykera

**File**: `vitest.stryker.config.ts`, `vitest.config.ts`, `tsconfig.json`

**Intent**: Config bez `projects`, z samymi testami jednostkowymi. Omija Dockera i błąd #6213. Wspólne ustawienia biorą się z `vitest.config.ts`, żeby wyłączony tracing LangSmith nie rozjechał się między configami (plan-review F6).

**Contract**:
- `vitest.config.ts` eksportuje wspólne ustawienia `test` (`environment`, `testTimeout`, `env`) jako nazwaną stałą i używa jej sam, bez zmiany zachowania.
- `vitest.stryker.config.ts` bierze te ustawienia i dokłada `include: ["tests/**/*.test.ts"]`. `exclude` obejmuje `tests/integration/**`, `tests/unit/architecture.test.ts`, `tests/unit/hooks/**` i `tests/unit/evals/**`, z komentarzem przy każdym wykluczeniu (research §2). Plik nie ma `projects` ani `globalSetup`.
- `tsconfig.json`: `include` dostaje `vitest.stryker.config.ts`.

#### 4. Config Strykera

**File**: `stryker.config.mjs`, `stryker.config.d.mts`

**Intent**: Stryker czyta listę modułów przez moduł z punktu 2a i używa runnera vitest z configiem z punktu 3.

**Contract**:
- Domyślny eksport to obiekt: Stryker odrzuca funkcję. Plik `.d.mts` opisuje go dla testu.
- `testRunner: "vitest"`, `vitest: { configFile: "vitest.stryker.config.ts" }`.
- `mutate` to `mutateGlobs(readModules("mutation-modules.txt"))`.
- `checkers: []`, `ignoreStatic: true`, `disableBail: true`.
- `reporters: ["clear-text", "progress", "json"]`. JSON trafia do `reports/mutation/mutation.json`.
- `thresholds: { high: 80, low: 60, break: <z pomiaru> }`. Globalny `break` to dolny bezpiecznik: najniższy wynik pliku z pomiaru zaokrąglony w dół do pełnych 5 punktów, z komentarzem: „tylko w górę, źródło: `reviews/mutation-baseline.md`”. Właściwą bramką są progi per plik z punktu 2b.
- `timeoutMS` i `concurrency` ustaw z pomiaru, gdy domyślne wartości dają Timeout na testach HTTP.

#### 5. Pliki ignorowane

**File**: `.gitignore`, `biome.json` (jeśli Biome nie bierze ignorów z `.gitignore` dla tych ścieżek)

**Intent**: Raporty i sandbox Strykera nie trafiają do repo ani do lintu.

**Contract**: Ignorowane są `reports/` i `.stryker-tmp/`.

#### 6. Test listy i configu

**File**: `tests/unit/scripts/mutation-modules.test.ts`

**Intent**: Lista nie może wskazywać nieistniejących plików ani plików, których test jednostkowy nie wykona. Reguły modułu z punktu 2a są testowane tutaj, a workflow tylko je wywołuje.

**Contract**: Testy sprawdzają:
- każdy wpis z `mutation-modules.txt` istnieje: plik albo katalog z co najmniej jednym `*.ts`;
- żaden wpis nie wskazuje `src/ports/`, `src/adapters/pg-*` ani `tests/`;
- `readModules` pomija komentarze i puste wiersze, a `mutateGlobs` zamienia katalog na glob i dodaje wykluczenie `*.test.ts`;
- `selectChanged`:
  - plik z listy pasuje, plik spoza listy nie;
  - plik na głębszym poziomie katalogu z listy pasuje;
  - podobny prefiks (`src/domain-extra.ts`) nie pasuje;
  - `*.test.ts` nie pasuje, a pusta lista daje pusty wynik;
- `checkScores`:
  - plik poniżej `baseline − 5` jest odrzucony, a plik równy progowi przechodzi;
  - plik bez wpisu w baseline nie jest odrzucony;
  - tabela zawiera każdy mutowany plik;
- `mutation-baseline.json` ma klucz dla każdego pliku z listy (po rozwinięciu katalogów) i nie ma kluczy spoza listy;
- `stryker.config.mjs` ma `mutate` z modułu i `thresholds.break` z przedziału 0–100.

Najpierw test FAIL na brakującym pliku z listą, potem implementacja.

#### 7. Pomiar bazowy

**File**: `context/changes/mutation-testing/reviews/mutation-baseline.md`

**Intent**: Zapis pierwszego pełnego przebiegu. Z niego wychodzą `mutation-baseline.json`, globalny `break` i `timeoutMS`. `timeout-minutes` joba ustala przebieg w CI z fazy 2.

**Contract**: Tabela per plik: liczba mutantów, Killed, Survived, Timeout, NoCoverage, mutation score i czas. Pod tabelą: łączny czas, maszyna, liczba workerów, wybrany `break` z uzasadnieniem i pliki z najniższym wynikiem. Dodaj też obserwacje: migające testy, wyciek `collectDefaultMetrics` (research §2) i zachowanie `--mutate` z pustą listą.

### Success Criteria:

#### Automated Verification:

- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`
- Test listy przechodzi: `npx vitest run --project unit tests/unit/scripts/mutation-modules.test.ts`
- Mutacja jednego pliku kończy się kodem 0 i raportem: `npm run test:mutation -- --mutate src/domain/usage-day.ts` tworzy `reports/mutation/mutation.json`
- Pełny przebieg `npm run test:mutation` kończy się kodem 0 przy ustawionym `break`, a `node scripts/mutation-modules.mjs --check reports/mutation/mutation.json` kończy się kodem 0

#### Manual Verification:

- `reviews/mutation-baseline.md` ma wynik każdego pliku z listy, łączny czas i uzasadnienie `break`
- Celowe osłabienie testu, na przykład usunięcie asercji w `tests/unit/domain/usage-day.test.ts`, daje Survived w raporcie i kod 1 z `--check` dla tego pliku. Test potem przywróć.

---

## Phase 2: Workflow `mutation.yml` i jego testy

### Overview

Nowy workflow `Mutation` z jobami `changes` i `mutation`, zbudowany według konwencji `security.yml`. Pilnują go testy w pakiecie `tools/code-reviewer`.

### Changes Required:

#### 1. Workflow

**File**: `.github/workflows/mutation.yml`

**Intent**: Check `mutation` mutuje zmienione kluczowe moduły w PR. Jest czerwony, gdy któryś plik spada poniżej progu per plik albo przebieg poniżej globalnego `break`. Gdy PR nie zmienia żadnego kluczowego modułu, check ma status `skipped`.

**Contract**:
- Komentarz nagłówkowy wyjaśnia cel, listę modułów (`mutation-modules.txt`) i regułę fail safe.
- `name: Mutation`. `on: pull_request: branches: [main]`, bez `paths` i `paths-ignore`.
- `permissions: contents: read`.
- `concurrency: group: mutation-${{ github.event.pull_request.number || github.ref }}`, `cancel-in-progress: true`.
- Job `changes` (`timeout-minutes: 5`):
  - checkout przypięty tym samym SHA co w `ci.yml`, z `fetch-depth: 0` i `persist-credentials: false`. Po nim setup-node z pinem z `ci.yml` i `node-version-file: .nvmrc`, bez `cache` i bez `npm ci`, bo moduł z fazy 1 (2a) nie ma zależności;
  - nazwany krok `Select changed key modules` (`id: select`) dostaje `BASE_REF` przez `env`. Uruchamia `git diff --name-only --diff-filter=d "origin/$BASE_REF...HEAD"` i przekazuje wynik do `node scripts/mutation-modules.mjs --filter`. Krok nie ma własnych reguł dopasowania (plan-review F4). Ustaw `set -o pipefail`, żeby błąd `git` nie zginął w potoku;
  - outputy: `files` to lista po przecinku, `run` to `true` albo `false`. `run=false` tylko wtedy, gdy `git diff` się udał i przecięcie jest puste. Błąd `git` albo `node` kończy krok błędem.
- Job `mutation`:
  - `needs: changes`, `if: ${{ !cancelled() && needs.changes.outputs.run != 'false' }}`. `timeout-minutes` na start 60, po pełnym przebiegu w CI (Manual 2.4) czas tego przebiegu × 1,5;
  - kroki: checkout (pin z `ci.yml`, `persist-credentials: false`), setup-node (pin z `ci.yml`, `node-version-file: .nvmrc`, `cache: npm`), `npm ci`;
  - jeden nazwany krok `Run Stryker on the changed key modules`, bo testy zakazują `if:` na krokach, a osobny krok podsumowania nie ruszyłby po czerwonym Strykerze (plan-review F5):
    - dostaje `FILES` przez `env`; gdy `FILES` jest puste, kończy się błędem (fail closed);
    - uruchamia `npm run test:mutation -- --mutate "$FILES"` i zapisuje kod wyjścia, bez przerywania kroku;
    - uruchamia `node scripts/mutation-modules.mjs --check reports/mutation/mutation.json` i dopisuje jego tabelę do `$GITHUB_STEP_SUMMARY`; brak raportu daje kod 1;
    - kończy się kodem 1, gdy Stryker albo `--check` zwróciły coś innego niż 0.
- Brak `continue-on-error` i `if:` na krokach. Brak `${{` w `run`. Każdy krok `run` jest nazwany.

#### 2. Testy workflow

**File**: `tools/code-reviewer/tests/mutation-workflow.test.ts`

**Intent**: Testy łapią szkodliwe edycje workflow, w tym te z F8 w impl-review `security-scans-in-ci`, i wykonują logikę kroków na atrapach.

**Contract**: Niezmienniki według wzorca `security-workflow.test.ts:77-184`:
- trigger tylko `pull_request` na `main`, bez filtrów ścieżek;
- dokładny zbiór jobów `["changes", "mutation"]` i `timeout-minutes` na każdym jobie;
- `if` tylko na `mutation`, sprawdzany dokładnym wzorcem;
- brak `continue-on-error`, brak `if` na krokach i dokładne concurrency;
- `permissions` równe `{contents: read}`, piny SHA, checkout i setup-node równe pinom z `ci.yml`;
- brak `${{` w `run`, nazwane i unikalne kroki.

Testy `runStep` dostają przez `files` prawdziwe `scripts/mutation-modules.mjs` i `mutation-modules.txt` z repo, więc wykonują ten sam moduł co CI. Szczegółowe reguły dopasowania i progów testuje faza 1, tutaj tylko podłączenie.

`runStep` dla `Select changed key modules` sprawdza przypadki:
- sam kluczowy plik: `run=true`, a `files` zawiera tylko ten plik;
- sam niekluczowy plik albo pusty diff: `run=false`;
- zmiana mieszana: `files` tylko z kluczowymi;
- błąd `git`: krok kończy się kodem różnym od 0;
- komenda `git` to `diff --name-only --diff-filter=d origin/main...HEAD`.

`runStep` dla kroku Strykera, z atrapą `npm`, z `mutation.json` i `mutation-baseline.json` podanymi przez `files`:
- puste `FILES` daje kod 1;
- `npm` z kodem 1 daje kod 1, a podsumowanie i tak zawiera tabelę;
- `npm` z kodem 0 i plik poniżej progu daje kod 1;
- `npm` z kodem 0 i pliki w progu dają kod 0 i tabelę w `summary`;
- brak `mutation.json` daje kod 1;
- `npm` dostaje `--mutate` z listą.

Rozszerz `tools/code-reviewer/tests/helpers/workflow-steps.ts`, żeby `files` tworzył katalogi nadrzędne (`scripts/`, `reports/mutation/`; dziś `:303-304` tego nie robi). Stare testy przechodzą bez zmian.

#### 3. Zasady repo

**File**: `CLAUDE.md`

**Intent**: Zmiana `mutation.yml`, `mutation-modules.txt` albo `scripts/mutation-modules.mjs` uruchamia `npm run review:check`. Testy tego pakietu wykonują te pliki.

**Contract**: Dopisz trzy pliki do listy w wierszu bramki przed commitem (`CLAUDE.md:12`).

### Success Criteria:

#### Automated Verification:

- Testy workflow przechodzą: `npm run review:check`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`
- Testy wykrywają celowe zepsucie: dopisanie `continue-on-error: true` do joba `mutation` albo zmiana `!= 'false'` na `== 'true'` w `if` daje czerwony `npm run review:check`, a po cofnięciu zmiany znów zielony

#### Manual Verification:

- PR tej zmiany nie dotyka listy modułów, więc ma `mutation` w stanie `skipped`, a `sast` zielony. Szkicowy PR z gałęzi od `mutation-testing`, który dotyka komentarzem każdego wpisu listy, ma pełny przebieg w CI: wybór plików w logu `changes` odpowiada diffowi, a podsumowanie zawiera tabelę. Czas tego przebiegu × 1,5 trafia do `timeout-minutes`. PR zostaje zamknięty bez merge'a, wynik trafia do `reviews/manual-checks.md`

---

## Phase 3: Dokumentacja i wdrożenie checku

### Overview

Dokumentacja opisuje nowy check. Próbny PR potwierdza, że bramka może być czerwona. Po merge'u `mutation` staje się wymaganym checkiem.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Opis workflow i procedury na czerwony check. Przy okazji poprawka nieaktualnych zdań z §5.1.

**Contract**:
- §5.1: wpis `mutation.yml` (trigger, joby, pomijanie przez `if:`).
- Zdanie o rulesecie zgodne ze stanem po wdrożeniu: `check`, `integration`, `ai-review`, `mutation` oraz `sast` i `secret-scan`, jeśli krok 4.3 `security-scans-in-ci` jest już zrobiony. Sprawdź to w `gh api repos/{owner}/{repo}/rulesets/28815750` przed zapisem.
- Usuń nieaktualne „bez `if:` na jobach” przy `security.yml` i „`evals` to na razie zaślepka”.
- Nowa §5.5 „Testy mutacyjne”:
  - co to mutation score;
  - lista modułów w `mutation-modules.txt`;
  - uruchomienie lokalne `npm run test:mutation` i `-- --mutate <plik>`;
  - progi: per plik w `mutation-baseline.json` (wynik bazowy minus 5 punktów) i globalny `break` jako bezpiecznik; podnoszenie wyniku bazowego w PR, który poprawia testy; nowy plik na liście dostaje wpis bazowy w tym samym PR;
  - procedura na czerwony check: dopisz test, który zabija mutanta, a progu nie obniżaj;
  - znane fałszywe Survived (#6335, #6146) i co wtedy zrobić.

#### 2. Przegląd kodu

**File**: `CODE_REVIEW.md`

**Intent**: Lista wymaganych checków zgodna z rulesetem.

**Contract**: W punkcie „Ruleset `main`” (`CODE_REVIEW.md:93`) dopisz `mutation` z plikiem `.github/workflows/mutation.yml` i datą wejścia: od zmiany rulesetu po merge'u.

#### 3. Ruleset

**File**: ruleset `28815750` (GitHub, poza repo)

**Intent**: `mutation` staje się wymaganym checkiem.

**Contract**: Po merge'u i za potwierdzeniem właściciela dopisz kontekst `mutation` z `integration_id: 15368` przez `gh api repos/{owner}/{repo}/rulesets/28815750`, nie ruszając pozostałych kontekstów. Przed zmianą i po niej zapisz JSON reguły `required_status_checks` w `reviews/manual-checks.md`.

### Success Criteria:

#### Automated Verification:

- Bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run review:check`

#### Manual Verification:

- Próbny PR z gałęzi od `mutation-testing`, przed impl-review, zmienia `src/domain/usage-day.ts` tak, że testy nie wykrywają mutacji, na przykład dodaje nieprzetestowaną gałąź. Check `mutation` jest na nim czerwony, a podsumowanie pokazuje plik poniżej progu. PR zostaje zamknięty bez merge'a, wynik trafia do `reviews/manual-checks.md`
- Próbny PR z gałęzi od `mutation-testing`, przed impl-review, zmienia sam plik `.md`. Check `mutation` ma status `skipped`, wynik trafia do `reviews/manual-checks.md`
- Po merge'u ruleset `main` wymaga `mutation`, co potwierdza JSON z `gh api`. Ten wynik trafia do `reviews/manual-checks.md` w commicie archiwizacji, jak krok 4.3 w `security-scans-in-ci`

---

## Testing Strategy

### Unit Tests:

- `tests/unit/scripts/mutation-modules.test.ts`: lista istnieje i wskazuje tylko pliki z testami jednostkowymi. Sprawdza też reguły `scripts/mutation-modules.mjs` (lista, wybór zmienionych plików, progi per plik), zgodność `mutation-baseline.json` z listą i `thresholds` configu.
- `tools/code-reviewer/tests/mutation-workflow.test.ts`: niezmienniki YAML i wykonanie dwóch kroków `run` na atrapach `git` i `npm`, z prawdziwym modułem reguł.

### Integration Tests:

- Brak nowych. `test:integration` zostaje poza Strykerem.

### Manual Testing Steps:

1. `npm run test:mutation` na całej liście: zapisz wyniki w `reviews/mutation-baseline.md` i `mutation-baseline.json`, ustal `break`.
2. Usuń asercję w `tests/unit/domain/usage-day.test.ts`, uruchom `npm run test:mutation -- --mutate src/domain/usage-day.ts`, a potem `node scripts/mutation-modules.mjs --check reports/mutation/mutation.json`. Oczekiwany kod to 1. Potem przywróć test.
3. Na PR tej zmiany: `mutation` w stanie `skipped`, `sast` zielony. Szkicowy PR dotykający wszystkich wpisów listy: log `changes`, tabela w podsumowaniu, czas przebiegu dla `timeout-minutes`.
4. Próbne PR z gałęzi od `mutation-testing`: z przeżywającym mutantem ma dać czerwony check, z samym `.md` check `skipped`.
5. Po merge'u, za potwierdzeniem właściciela, zmień ruleset i zapisz JSON przed zmianą i po niej w commicie archiwizacji.

## Performance Considerations

- Stryker uruchamia dla mutanta tylko testy, które go pokrywają. Najdroższe są pliki z `src/api/**`, zabijane testami HTTP (`approvals.service.ts`, 444 linie). `timeoutMS` ustal z pomiaru fazy 1. `timeout-minutes` joba ustal z pełnego przebiegu na runnerze GitHuba (Manual 2.4), czyli z najgorszego przypadku: PR, który dotyka całej listy.
- `appendWithRetry` (`src/workflows/refund.workflow.ts:193-205`) może dawać Timeout zamiast Killed. Timeout liczy się jako wykryty, a kosztuje tylko czas.

## Migration Notes

- PR otwarte przed merge'em tej zmiany nie mają workflow `Mutation`. Po dodaniu `mutation` do rulesetu muszą zmergować `main`, żeby check się pojawił.
- Wycofanie: najpierw usuń `mutation` z rulesetu, potem workflow (`README.md:561`, break-glass).

## References

- Research: `context/changes/mutation-testing/research.md`
- Wycinek: `context/foundation/roadmap.md:370-381`
- Wzorzec workflow: `.github/workflows/security.yml:47-87`, `:270-271`
- Wzorzec testów: `tools/code-reviewer/tests/security-workflow.test.ts:77-372`
- Wcześniejsze wdrożenie checku: `context/archive/2026-12-09-security-scans-in-ci/plan.md`
- StrykerJS: https://stryker-mutator.io/docs/stryker-js/vitest-runner/ , https://github.com/stryker-mutator/stryker-js/releases/tag/v10.1.1

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Stryker lokalnie i pierwszy pomiar

#### Automated

- [x] 1.1 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 8e7c6be
- [x] 1.2 Test listy przechodzi: `npx vitest run --project unit tests/unit/scripts/mutation-modules.test.ts` — 8e7c6be
- [x] 1.3 Mutacja jednego pliku kończy się kodem 0 i raportem: `npm run test:mutation -- --mutate src/domain/usage-day.ts` tworzy `reports/mutation/mutation.json` — 8e7c6be
- [x] 1.4 Pełny przebieg `npm run test:mutation` kończy się kodem 0 przy ustawionym `break`, a `--check` na jego raporcie kończy się kodem 0 — 8e7c6be

#### Manual

- [x] 1.5 `reviews/mutation-baseline.md` ma wynik każdego pliku z listy, łączny czas i uzasadnienie `break` — `reviews/manual-checks.md`
- [x] 1.6 Celowe osłabienie testu daje Survived w raporcie i kod 1 z `--check`; test przywrócony — `reviews/manual-checks.md`

### Phase 2: Workflow `mutation.yml` i jego testy

#### Automated

- [x] 2.1 Testy workflow przechodzą: `npm run review:check` — 25a3b3d
- [x] 2.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 25a3b3d
- [x] 2.3 Testy wykrywają celowe zepsucie: `continue-on-error: true` na jobie `mutation` albo `== 'true'` w `if` daje czerwony `npm run review:check`; po cofnięciu zielony — 25a3b3d

#### Manual

- [x] 2.4 PR tej zmiany ma `mutation` w stanie `skipped` i zielony `sast`; szkicowy PR dotykający całej listy ma pełny przebieg w CI z tabelą w podsumowaniu, a jego czas × 1,5 ustala `timeout-minutes` — `reviews/manual-checks.md`

### Phase 3: Dokumentacja i wdrożenie checku

#### Automated

- [x] 3.1 Bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run review:check` — 931a06a

#### Manual

- [x] 3.2 Próbny PR z gałęzi od `mutation-testing` z nieprzetestowaną zmianą w `src/domain/usage-day.ts` ma czerwony check `mutation` z plikiem poniżej progu; zamknięty bez merge'a — `reviews/manual-checks.md`
- [x] 3.3 Próbny PR z gałęzi od `mutation-testing` z samym `.md` ma check `mutation` w stanie `skipped` — `reviews/manual-checks.md`
- [x] 3.4 Po merge'u ruleset `main` wymaga `mutation`, potwierdzone JSON-em z `gh api` w commicie archiwizacji — `reviews/manual-checks.md`
