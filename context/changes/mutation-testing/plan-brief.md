# Testy mutacyjne kluczowych modułów jako check PR — Plan Brief

> Full plan: `context/changes/mutation-testing/plan.md`
> Research: `context/changes/mutation-testing/research.md`

## What & Why

PR, którego testy nie wykrywają zmian w kluczowym module (domena, zatwierdzenia, metryki, budżety), nie przechodzi CI (wycinek S-32, MS-20). Testy mutacyjne wprowadzają do kodu drobne zmiany, czyli mutanty, i sprawdzają, czy testy je wykrywają. Pokrycie kodu tego nie mierzy. Dziś robią to ręcznie recenzenci w impl-review.

## Starting Point

Repo nie ma narzędzia mutacyjnego. `vitest.config.ts` ma projekty `unit` i `integration`, a ten drugi wymaga Dockera. TypeScript jest w wersji 7.0.2, a Vitest w wersji 5.1.2. Wzorzec checku PR z jobem `changes` i pomijaniem przez `if:` istnieje w `security.yml`, a wzorzec testów workflow w `tools/code-reviewer/tests/`.

## Desired End State

Na każdym PR do `main` workflow `Mutation` mutuje tylko zmienione pliki z `mutation-modules.txt`. Czerwony wymagany check `mutation` daje plik, który spada więcej niż 5 punktów poniżej swojego wyniku bazowego, albo łączny wynik poniżej `break`. PR bez zmian w kluczowych modułach dostaje check w stanie `skipped`. Lokalnie `npm run test:mutation` działa bez Dockera.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Narzędzie | StrykerJS 10.1.1 z `vitest-runner`, przypięty dokładnie | Od 10.1.0 działa z Vitest 5; innego utrzymywanego narzędzia nie ma | Research |
| Testy pod mutacją | `vitest.stryker.config.ts` bez `projects`, bez testów architektury, hooków i evali | Runner ładuje wszystkie projekty (Docker) i ma błąd #6213 przy projektach | Research |
| Checker typów | Bez checkera | TS 7.0.2 nie ma API kompilatora, którego checker potrzebuje | Research |
| Lista modułów | Całe 4 obszary, z plikami Nest; bez `pg-usage-ledger.ts` i `src/ports/*` | Zgodne z outcome S-32; PR mutuje tylko zmienione pliki, więc drogie pliki kosztują rzadko | Plan |
| Źródło listy | Jeden plik `mutation-modules.txt` i jedna implementacja reguł `scripts/mutation-modules.mjs` (z `.d.mts`) dla configu, workflow i progów | Lokalny przebieg i CI mutują ten sam zbiór; reguły testowane w jednym miejscu | Plan, plan-review F1, F4 |
| Próg per plik | `mutation-baseline.json`: wynik bazowy każdego pliku z pomiaru; czerwony, gdy plik spada o więcej niż 5 pkt | `break` Strykera liczy łączny wynik, więc spadek w mocnym pliku by przeszedł | Plan-review F3 |
| Globalny `break` | Najniższy wynik pliku z pierwszego pomiaru zaokrąglony w dół do 5 pkt, tylko w górę; dolny bezpiecznik | Zgodne z roadmapą; margines na fałszywe Survived (#6335, #6146) | Plan |
| Config Vitest | Wspólne ustawienia z `vitest.config.ts`, nowy config w `tsconfig` include | Kopia wyłączonego tracingu LangSmith mogłaby się rozjechać | Plan-review F6 |
| Czas joba | `timeout-minutes` z pełnego przebiegu na runnerze (szkicowy PR dotykający całej listy) × 1,5 | PR tej zmiany nie dotyka listy, więc job by się nie uruchomił | Plan-review F2 |
| Trigger | Tylko `pull_request` do `main` | Bramka działa tam, gdzie decyduje o merge'u | Plan |
| Zmiana samego testu | Nie mutuje modułu | Prosta reguła „mutuj zmienione pliki z listy” | Plan |
| Zakres mutacji | Całe zmienione pliki, nie zakresy linii | Zakres linii gubi mutanty leżące częściowo poza nim (#6357) | Research |
| Wymagany check | W tej zmianie, po merge'u i próbnym czerwonym PR, za potwierdzeniem właściciela | Spełnia outcome S-32; wzorzec z `security-scans-in-ci` | Plan |

## Scope

**In scope:**
- pakiety Strykera, `stryker.config.mjs`, `vitest.stryker.config.ts`, `mutation-modules.txt`, `scripts/mutation-modules.mjs`, `mutation-baseline.json`, `npm run test:mutation`;
- rozszerzenie helpera `runStep` o tworzenie katalogów;
- test listy w `tests/unit/scripts/`;
- `.github/workflows/mutation.yml` z testami w `tools/code-reviewer/tests/`;
- README §5.1 i nowa §5.5, `CODE_REVIEW.md`, `CLAUDE.md`, ruleset `main`;
- pomiar bazowy w `reviews/mutation-baseline.md`.

**Out of scope:**
- mutacje na push do `main` i `workflow_dispatch`;
- `pg-usage-ledger.ts` i `test:integration`;
- `typescript-checker`, tryb `incremental`, reporter `dashboard` i artefakt HTML;
- dopisywanie testów, które podniosłyby wynik słabych plików (zostają zapisane w pomiarze bazowym).

## Architecture / Approach

`mutation-modules.txt` czyta tylko `scripts/mutation-modules.mjs`. `stryker.config.mjs` bierze z niego `mutate`, a Stryker uruchamia testy z `vitest.stryker.config.ts` (perTest, bez Dockera). W CI job `changes` przepuszcza `git diff` PR przez `--filter` tego modułu i podaje pliki do `--mutate`. Gdy przecięcie jest puste, job `mutation` ma status `skipped`, co spełnia required check. Gdy job biegnie, jeden krok uruchamia Strykera, potem `--check` z progami per plik z `mutation-baseline.json`, pisze tabelę do podsumowania i kończy się błędem przy brakujących plikach, brakującym raporcie albo pliku poniżej progu.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Stryker lokalnie i pierwszy pomiar | Działający `npm run test:mutation`, moduł reguł z testami, `mutation-baseline.json` i `break` z pomiaru | Pełny przebieg może trwać długo; migające testy HTTP i timery |
| 2. Workflow `mutation.yml` i testy | Check `mutation` na PR, testy niezmienników i kroków na atrapach, `timeout-minutes` z pełnego przebiegu w CI | Czas pełnego przebiegu na runnerze GitHuba |
| 3. Dokumentacja i wdrożenie | README, CODE_REVIEW.md, próbne PR z gałęzi zmiany, `mutation` w rulesecie | Fałszywe Survived blokują PR, dopóki błędy Strykera są otwarte |

**Prerequisites:** S-13 zrobiony (zarchiwizowany). Docker niepotrzebny. Zmiana rulesetu wymaga potwierdzenia właściciela po merge'u.
**Estimated effort:** ~2–3 sesje w 3 fazach. Faza 1 zależy od czasu pełnego przebiegu.

## Open Risks & Assumptions

- Otwarte błędy Strykera #6335, #6213 i #6146 mogą oznaczyć wykrytego mutanta jako Survived. Ograniczają to `disableBail: true`, config bez `projects` i margines 5 punktów. Przy progu per plik margines jest węższy niż przy globalnym `break`, więc migotanie może dać czerwony check.
- Czas pełnego przebiegu i czas na plik są nieznane do fazy 1. `timeout-minutes` joba wynika z przebiegu w CI w fazie 2.
- `collectDefaultMetrics` w `prometheus-metrics.ts` może zostawiać timery w workerze Strykera. Obserwacja trafi do pomiaru bazowego.

## Success Criteria (Summary)

- Próbny PR z nieprzetestowaną zmianą w module domeny ma czerwony check `mutation`, bo plik spada poniżej swojego progu. PR z samą dokumentacją ma check w stanie `skipped`.
- Ruleset `main` wymaga `mutation`.
- `npm run review:check` łapie szkodliwe edycje workflow.
