# Wersje promptów i metadane biegów — plan w skrócie

> Pełny plan: `context/changes/prompt-versions/plan.md`

## Co i po co

Zespół widzi `promptVersion` i `indexVersion` w metadanych każdego biegu w LangSmith: agenta obsługi, triage i evali. Dzięki temu evale i feedback (S-23) rozróżniają warianty promptu. Plan realizuje zadanie 11.5 i wycinek S-14 roadmapy.

## Punkt wyjścia

Prompty leżą w swoich modułach bez wersji. Agent ma `SUPPORT_SYSTEM_PROMPT`, triage ma dwa nieeksportowane prompty, multi-query ma funkcję z liczbą wariantów, a evale mają `JUDGE_PROMPT`. Konfiguracje biegów niosą tylko identyfikatory: `requestId`, `tenantId` i `userIdHash`. `evaluate` nie dostaje metadanych.

## Stan docelowy

`src/prompts/registry.ts` nadaje każdemu promptowi id i wersję. `prompts.lock.json` przechowuje skrót tekstu, a test w `npm test` nie przechodzi, gdy tekst zmieni się bez podniesienia wersji. Biegi agenta i triage mają w metadanych `model`, `promptVersion` i `indexVersion` oraz tag `prompt:…`. Bieg triage ma `promptVersion` `triage_classify@1,triage_draft@1,multi_query@1`. Eksperyment evali ma model, model sędziego, pięć tagów promptów, wersję indeksu i skrót datasetu.

## Kluczowe decyzje

| Decyzja | Wybór | Dlaczego |
| --- | --- | --- |
| `promptVersion` agenta i triage | `support@1,multi_query@1` i `triage_classify@1,triage_draft@1,multi_query@1` | Oba biegi wołają ten sam retriever z multi-query. Bez niego zmiana tego promptu byłaby niewidoczna w metadanych. |
| Pole `model` | Model skonfigurowany w `MODEL`; evale mają też `judgeModel` | Przy fallbacku faktyczny model jest w `ls_model_name` biegu LLM. Kontrakt `RunVersions` z 11.5 i 11.16 zostaje. |
| Prompt sędziego | Wersjonowany jako `groundedness_judge@1`, w tej samej blokadzie | Zmiana sędziego przesuwa wyniki groundedness. Musi być widoczna w metadanych eksperymentu. |
| Miejsce definicji sędziego | `evals/judge-prompt.ts` | `src/` nie importuje `evals/` (test architektury). Skrypt i test łączą obie listy. |
| Tekst multi-query | Stała z placeholderem `{variants}` | Skrót liczymy z jednego stałego tekstu. Tekst wysyłany do modelu się nie zmienia. |
| Skąd wersje biegu | `supportRunVersions(env)` i `triageRunVersions(env)` | Pięć miejsc wywołania podaje to samo, tak jak dziś podają `spec: env.MODEL`. |
| Pilnowanie blokady | Test jednostkowy w `npm test` | Bramka przed commitem i CI już go uruchamiają. Osobny krok CI jest zbędny. |
| Nazwa promptu agenta | Zostaje `SUPPORT_SYSTEM_PROMPT` | Opis 11.5 używa `SUPPORT_BASE_PROMPT`, ale w kodzie ta stała nie istnieje. Opis 11.5 dostaje poprawkę. |

## Zakres

**W zakresie:** rejestr, blokada, `npm run prompts:lock`, wersje w metadanych i tagach biegów agenta i triage, metadane eksperymentu evali z `datasetSha256`, wyjątek anonimizatora dla pól `model`, `promptVersion` i `indexVersion`, testy, poprawka opisu 11.5.

**Poza zakresem:** zmiana treści promptów, prompty z 11.8, 11.9, 11.13 i 11.23, metadane biegu `refund-workflow`, LangSmith Hub, osobny krok CI, flagi rolloutu w metadanych, wersjonowanie tekstów poza promptem systemowym (szablon sędziego, opisy schematów i narzędzi, komunikaty middleware).

## Podejście

Rejestr eksportuje teksty z ich modułów z id i wersją. Zachowanie się nie zmienia. Konfiguracja biegu dostaje `versions: RunVersions`. Metadane i tagi biegu przechodzą do biegów potomnych (model, narzędzia, multi-query), więc filtr w LangSmith działa na każdym poziomie trace'u.

## Fazy

| Faza | Co dostarcza | Główne ryzyko |
| --- | --- | --- |
| 1. Rejestr promptów i blokada | `PROMPTS`, `promptTag`, `checkPromptLock`, `buildPromptLock`, sędzia, `prompts:lock`, plik blokady, testy | Szablon multi-query zmieni tekst wysyłany do modelu. Chroni przed tym test równości. |
| 2. Wersje w metadanych biegów | `RunVersions` w run-config, pięć miejsc wywołania, metadane `evaluate`, `datasetSha256`, testy, poprawiony opis 11.5 | Nowe wymagane pole w `deps` psuje typecheck w sześciu plikach testów. Plan je wymienia. |

**Warunki wstępne:** S-05, S-07, S-08 i S-13 (wszystkie gotowe). `INDEX_VERSION` jest już w `env`.
**Szacowany nakład:** jeden przebieg `/goal`, dwie fazy, dwa commity.

## Ryzyka i założenia

- Filtr `metadata.promptVersion` w 11.16 musi używać „zawiera”, bo wartość wymienia kilka promptów.
- Filtr po `metadata.model` nie odróżnia biegów, w których odpowiedział `FALLBACK_MODEL`.
- Sprawdzenia ręczne w LangSmith wymagają `LANGSMITH_API_KEY` i klucza modelu. Tylko one potwierdzają wersje na biegu LLM multi-query.
- Przy `PERSISTENCE=memory` (zawsze w evalach) `indexVersion` opisuje konfigurację, a nie stan indeksu.

## Kryteria sukcesu

- Bieg agenta i triage w LangSmith pokazuje model, wersję promptu i wersję indeksu.
- Eksperyment evali pokazuje wersje wszystkich pięciu promptów i skrót datasetu.
- Zmiana tekstu promptu bez podniesienia wersji zatrzymuje `npm test`.
