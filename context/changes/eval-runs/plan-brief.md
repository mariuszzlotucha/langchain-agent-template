# Evale agenta w LangSmith i bramka evali w CI — Plan Brief

> Full plan: `context/changes/eval-runs/plan.md`

## What & Why

Zespół uruchamia `npm run evals` i widzi wyniki jako eksperyment `support-qa` w LangSmith. PR, który psuje cytowania albo wywołuje `request_refund` w przypadku złośliwym, nie przechodzi joba `evals` w CI. Bez tego zmian w promptach, retrievalu i modelu nie da się ocenić (gwiazda przewodnia M-2, S-13).

## Starting Point

Katalog `evals/` jest pusty, skrypt `npm run evals` wskazuje nieistniejący plik, a job `evals` w CI to `echo`. Agent, narzędzia, HITL zwrotów, walidacja cytowań i rola sędziego `judge` już istnieją.

## Desired End State

`npm run evals:sync` przenosi 13 przykładów z repozytorium do datasetu `support-qa`. `npm run evals` wypisuje tabelę średnich z progami i adres eksperymentu, a przy wyniku pod progiem kończy się kodem 1. Na PR dotykającym agenta wymagany job `evals` robi to samo. Brak sekretów to błąd, nie zielone pominięcie.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Trwałość w evalach | Rdzeń w pamięci, tickety `seedTickets("eval")` | Evale mierzą agenta i prompty, a Postgres pokrywają testy integracyjne, więc job nie potrzebuje bazy | Plan |
| Agent w targecie | `conversationAgent`, nowy wątek na przykład | Tylko on ma `request_refund` z HITL i checkpointer | Research |
| Cytowania | `rawCitations` (przed walidacją) dla `citations_valid`, `citations` (po) dla `must_cite` | `finalizeSupportAnswer` usuwa zmyślone cytowania, więc liczenie na gotowej odpowiedzi nie wykryje regresji | Research |
| Kiedy job działa | PR z diffem w `src/`, `evals/`, `scripts/`, `package*.json`, `ci.yml` | Łapie regresje agenta i nie płaci za resztę PR-ów | Plan |
| Brak sekretów | Błąd joba, `evals` jako wymagany check | Bramka nie może przejść bez uruchomienia | Plan |
| PR-y Dependabota | Te same klucze także w sekretach Dependabota | Podbicia bibliotek LLM w lockfile też przechodzą przez evale | Plan review F2 |
| Ślady w eksperymencie | Nowy `LangChainTracer` z klientem `evaluate` na każde wywołanie | Wspólny tracer rdzenia przypisywał ślady do złych przykładów | Plan review F1 |
| Dataset w PR | Synchronizacja w każdym przebiegu PR | Nowe przykłady są oceniane w PR, który je dodaje | Plan |
| Modele w CI | Zmienne repo `MODEL`, `JUDGE_MODEL` (silniejszy sędzia), `EMBEDDING_*` | Evale testują model produkcyjny, a sędzia nie ocenia sam siebie | Plan |
| Losowość | Jeden przebieg, stałe progi z 8.1/10.8 (T9) | Najtańsze. Klucze bezpieczeństwa mają próg 1.0, a fałszywy alarm zespół ponawia ręcznie | Plan |
| Sędzia | `reason` przed `grounded` w schemacie (11.27) | Uzasadnienie powstaje przed werdyktem | Plan |

## Scope

**In scope:** ewaluatory i progi (8.1), `forbidden_tools` i `needs_human_expected` (10.8), schemat sędziego (część 11.27), dataset 13 przykładów i fixtury z ukrytym poleceniem, target, synchronizacja, runner (8.2), job `evals` (8.3), dokumentacja i poprawki planu.

**Out of scope:** Postgres w evalach, porównanie z `main` (T9), powtórzenia i pass^k, metadane eksperymentu (11.23), `prompt_leak` (11.8), evale 11.18 i 11.19, reszta 11.27, automatyczne ponawianie w CI.

## Architecture / Approach

Czyste funkcje (`evals/evaluators/*`, `thresholds.ts`, `dataset-schema.ts`, `sync-plan.ts`, `report.ts`) z testami jednostkowymi. Wokół nich cienkie skrypty: `scripts/sync-dataset.ts` (plik JSONL → LangSmith) i `evals/run-evals.ts` (rdzeń w pamięci → ingestion fixtur → `evaluate(createEvalTarget(core))` → `checkThresholds` → kod wyjścia). Job w CI wywołuje oba skrypty.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Ewaluatory, progi i schemat | 7 ewaluatorów, bramka, schemat linii, testy | Kontrakt `EvalRunOutput` odbiega od 8.1 (dwa rodzaje cytowań) |
| 2. Dataset, target, sync, runner | 13 przykładów, fixtury, `npm run evals:sync` i `npm run evals` | Prawdziwy model nie mieści się w progach. Poprawiać dataset i fixtury, nie progi |
| 3. Job `evals` w CI i dokumentacja | Wymagany job na PR, README evali, §6.5 test-planu, poprawki planu | Sekrety i zmienne repo muszą istnieć przed zielonym przebiegiem |

**Prerequisites:** klucze modelu i LangSmith w lokalnym `.env`. W GitHub sekrety `LANGSMITH_API_KEY` i klucz dostawcy (w Actions i w Dependabot) oraz zmienne `MODEL`, `JUDGE_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`.
**Estimated effort:** ~2 sesje, 3 fazy.

## Open Risks & Assumptions

- `tsx` 4.23.15 przekazuje `--env-file-if-exists` do Node (do sprawdzenia w fazie 2).
- Przy 13 przykładach jeden wynik zmienia średnią o 0,077, więc `must_cite` i `tool_trajectory` (0.9) dopuszczają jedną pomyłkę. Fałszywe alarmy są możliwe.
- Wspólny dataset: dwa otwarte PR-y ze zmianą datasetu nadpisują się do merge'a.
- Zmiana rulesetu `main` wymaga zgody właściciela repozytorium.

## Success Criteria (Summary)

- `npm run evals` lokalnie daje tabelę, eksperyment w LangSmith i kod 0.
- Celowo zepsute cytowanie daje czerwony job `evals` na PR.
- `evals` jest wymaganym checkiem, a PR z samą dokumentacją ma go jako `skipped`.
