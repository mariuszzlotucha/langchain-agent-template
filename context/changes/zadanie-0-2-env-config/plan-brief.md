# Konfiguracja środowiska z walidacją Zod (zadanie 0.2) — Plan Brief

> Full plan: `context/changes/zadanie-0-2-env-config/plan.md`

## What & Why

Aplikacja potrzebuje jednej, typowanej konfiguracji sprawdzanej przy starcie. Zła albo brakująca zmienna ma zatrzymać start czytelnym błędem, który nie zdradza sekretów. Każde kolejne zadanie (modele, tracing, kompozycja rdzenia, API) korzysta z typu `Env` i z helperów testowych, więc to fundament etapu 0.

## Starting Point

`src/` jest pusty (same `.gitkeep`), więc `npm run build` dziś się nie udaje. `.env.example` ma 12 z 27 zmiennych. Jedyny kod to test architektury z zadania 0.1.

## Desired End State

`loadEnv(process.env)` zwraca `Env` z wartościami domyślnymi albo rzuca `ConfigError` z listą problemów bez wartości. `buildStartupSummary` daje bezpieczny wpis do logów. Testy mają `testEnvSource()` i `testEnv(overrides)`. `.env.example` wymienia wszystkie zmienne, a CI sprawdza build.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
|---|---|---|
| Zakres zadania | Dokładnie według planu, bez zmian z etapów 10 i 11 | Testy tych etapów zakładają stan po zadaniu 0.2 opisanym w planie. |
| Commity | Faza 1 = jeden commit zadania, faza 2 = commit `ci:` | `/10x-implement` commituje po każdej fazie, a plan wymaga jednego commita na zadanie. |
| Krok build w CI | W tej zmianie, osobna faza i osobny commit `ci:` | To pierwszy kod w `src/`; `tsconfig.build.json` ma inne `include` i `rootDir` niż typecheck. |
| Pusta wartość `""` | Traktowana jak brak: domyślna, `undefined` albo błąd „wymagane” | Tak mówi plan; pozwala zostawić puste linie w `.env`. |
| Komunikaty błędów | Budowane z kodu problemu i ograniczeń, nigdy z `issue.message` ani wejścia | Reguła „bez wartości” ma obowiązywać z konstrukcji, a test sprawdza jeden przypadek. |
| `testEnv(overrides)` | Scalenie po walidacji, bez ponownej walidacji | Nadpisania są już typu `Env` (np. boolean), więc schemat ich nie przyjmie. |
| `DATABASE_URL` w podsumowaniu | `protocol//***@host/path`, bez `***@`, gdy URL nie ma danych logowania | Format z testu planu, bez fałszywego sygnału, że są dane logowania. |
| Puste pole niejawne w podsumowaniu | `"none"`; klucze z `envSchema.shape` | Typ wyniku nie dopuszcza `undefined`, a puste pole opcjonalne znika z obiektu po parsowaniu. |
| Query w `DATABASE_URL` | Zostaje, chyba że ma `password` | `sslmode` to przydatna informacja, hasło w query nie może trafić do logów. |

## Scope

**In scope:**
- `src/config/env.ts`, `src/config/startup-summary.ts`
- `tests/support/test-env.ts`, `tests/unit/config/env.test.ts` (8 testów z planu + test helpera)
- `.env.example` z 27 zmiennymi
- `npm run build` w jobie `check` CI, poprawka 6 w `health-check.md`

**Out of scope:**
- Reguły z zadań 10.1, 10.4 i 11.22
- Ładowanie `.env` (robi to `node --env-file`) i wywołanie `loadEnv` w punkcie wejścia (zadania 1.3 i 7.1)
- README (zadanie 9.2)

## Architecture / Approach

Jeden `z.object` w kolejności tabeli z zadania. Każde pole przechodzi przez preprocess `"" → undefined`. Liczby: `z.coerce.number()`, booleany: `z.enum(["true","false"])` z transformacją. Reguły między zmiennymi (`OPENAI_API_KEY` poza testami, `LANGSMITH_API_KEY` przy tracingu, limit auto-zatwierdzenia ≤ maksimum) są w jednym `superRefine`. `loadEnv` robi `safeParse` i zamienia problemy na `ConfigError`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Moduł konfiguracji (TDD) | `env.ts`, `startup-summary.ts`, helpery, testy i `.env.example`; commit `feat(config)` | Komunikat błędu, który przypadkiem zawiera wartość; rozjazd kluczy schematu i `.env.example` |
| 2. Build w CI | `npm run build` w CI; commit `ci:` | Build lokalnie zielony, w CI inny Node (22 vs 24 lokalnie) |

**Prerequisites:** zadanie 0.1 (zrobione), Node 22.12+ (`nvm use`).
**Estimated effort:** jedna sesja, 2 fazy.

## Open Risks & Assumptions

- `superRefine` w Zod 4.6.7 nie uruchamia się, gdy pole ma błąd (sprawdzone). Przy kilku błędach naraz `ConfigError` pokaże najpierw błędy pól, a reguły między zmiennymi przy kolejnym starcie. Przyjęte świadomie.
- Osoby z istniejącym `.env` muszą dopisać `API_KEY`, bo jest wymagany.

## Success Criteria (Summary)

- `npm run typecheck && npm run build && npm run lint && npm test` przechodzi.
- Zła konfiguracja daje `ConfigError` bez żadnej wartości wejściowej.
- Job `check` w CI buduje aplikację.
