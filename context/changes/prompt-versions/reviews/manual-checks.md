# Sprawdzenia ręczne: prompt-versions

Wykonane 2026-12-07 na gałęzi `prompt-versions`, po fazach automatycznych (commity `967c6b9`, `e298344`, `6850fea`).

## 1.4 Zmiana tekstu `TRIAGE_DRAFT_PROMPT` bez wersji

W `src/graphs/ticket-triage/prompts.ts` zmieniłem `You write a draft reply` na `You write a short draft reply`. Wersja `triage_draft` została 1.

```text
npm test             → exit 1
   × matches the prompts of the repository
   + "triage_draft: tekst się zmienił, a wersja nadal 1. Podnieś wersję"
   Test Files  1 failed | 100 passed (101)
   Tests       1 failed | 1226 passed (1227)

npm run prompts:lock → exit 1
   triage_draft: tekst się zmienił, a wersja nadal 1. Podnieś wersję
   src/prompts/prompts.lock.json bez zmian (git status pokazuje tylko prompts.ts)
```

Po `git checkout -- src/graphs/ticket-triage/prompts.ts`:

```text
npm test             → Test Files 101 passed (101), Tests 1227 passed (1227)
npm run prompts:lock → exit 0, "wrote prompts.lock.json: 5 prompts", git status pusty
```

Wynik: zgodny z planem.

## 2.4 Metadane i tagi biegów w LangSmith

Nie wykonane. W `.env` pole `LANGSMITH_API_KEY` jest puste, a w środowisku powłoki nie ma tej zmiennej. Bez klucza aplikacja nie wyśle trace'ów i nie da się ich odczytać z LangSmith. `OPENAI_API_KEY` jest w środowisku powłoki, więc po dodaniu klucza LangSmith sprawdzenie da się zrobić.

Do zrobienia po dodaniu klucza, najpóźniej przy zadaniu 11.16 (decyzja z przeglądu implementacji, F1): krok 2 z Manual Testing Steps planu.

## 2.5 Metadane eksperymentu `npm run evals`

Nie wykonane, z tego samego powodu: brak `LANGSMITH_API_KEY`.

Do zrobienia po dodaniu klucza, najpóźniej przy zadaniu 11.16 (decyzja z przeglądu implementacji, F1): krok 3 z Manual Testing Steps planu.

## 2.6 Opis zadania 11.5 uwzględnia ustalenia z planowania

Porównałem `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` (zadanie 11.5, wiersze 501–566, i zadanie 11.16, wiersz 1328) z kodem po zmianie.

- `SUPPORT_SYSTEM_PROMPT` zamiast `SUPPORT_BASE_PROMPT`: w „Consumes” i w komentarzu przy `PROMPTS`. Zgadza się z `src/prompts/registry.ts`.
- `promptVersion` agenta `support@N,multi_query@N` i triage `triage_classify@N,triage_draft@N,multi_query@N`: w interfejsach, zasadach i oczekiwanych wartościach testów. Zgadza się z `supportRunVersions` i `triageRunVersions`.
- Sędzia `groundedness_judge`, `JUDGE_PROMPT_DEFINITION`, `ALL_PROMPTS` i pięć wpisów blokady: są. Zgadza się z `evals/judge-prompt.ts` i `src/prompts/prompts.lock.json`.
- `judgeModel` w metadanych evali i `experimentMetadata(env, datasetSha256)`: są. Zgadza się z `evals/dataset-version.ts`.
- `supportRunVersions(env)` i `triageRunVersions(env)` w serwisach i w `createEvalTarget`: są. Zgadza się z kodem serwisów i `evals/target.ts`.
- Pozostałe edycje z planu: `MULTI_QUERY_PROMPT` z `{variants}`, `buildPromptLock` z komunikatem przy niższej wersji, `datasetSha256(path: string | URL)`, znaczenie `metadata.model`, lista plików, operator „zawiera” w 11.16. Wszystkie są.

Wynik: zgodny z planem.

Uwaga: zadania 11.8, 11.13 i 11.23 w tym samym pliku używały nazwy `SUPPORT_BASE_PROMPT`. Poprawione po przeglądzie implementacji (F8).
