# Wymienny dostawca modelu (F-02) — Plan Brief

> Full plan: `context/changes/swappable-model-provider/plan.md`

## What & Why

Model czatu i embeddingów wybiera `.env` w formacie `<dostawca>:<model>` (`openai`, `anthropic`, `openrouter`). Kod poza `src/models/` nie zna dostawcy. Dziś `env.ts` zakłada OpenAI: ma domyślne `openai:…` i zawsze wymaga `OPENAI_API_KEY`. Trzeba to zmienić przed pierwszym wywołaniem modelu w S-01, bo inaczej założenie rozejdzie się po kodzie.

## Starting Point

`src/models/` jest pusty, a `Core` ma tylko `env` i `logger`. `EMBEDDING_MODEL` to goła nazwa `text-embedding-3-small`. Zainstalowany jest tylko `@langchain/openai` 1.8.6 (LangChain podbity 2026-12-03, `@langchain/core` 1.5.2). `initChatModel` zna `openai` i `anthropic`, ale nie `openrouter`.

## Desired End State

Zmiana dostawcy to zmiana `MODEL` w `.env`. `loadEnv` wymaga klucza tylko dla użytych dostawców. Odrzuca nieznanego dostawcę i dostawcę embeddingów bez API embeddingów. `createCore` udostępnia `models` (agent, utility, summary, fallback) i `embeddings`. `npm run model:check` potwierdza na prawdziwym dostawcy, że model odpowiada, a wektor ma wymiar `EMBEDDING_DIMENSIONS`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Dostawcy w tej zmianie | `openai`, `anthropic`, `openrouter` | Wybór użytkownika. Kolejny dostawca to jeden wpis w rejestrze. |
| Wartości domyślne modeli | `MODEL` wymagany. `SUMMARY_MODEL` i `JUDGE_MODEL` puste = `MODEL` | Jedna zmienna przełącza całą aplikację, a w kodzie nie ma nazwy dostawcy. |
| Embeddingi | `EMBEDDING_MODEL=<dostawca>:<model>` i `EMBEDDING_DIMENSIONS` wymagane, bez wartości domyślnej | Wymiar zawsze świadomie pasuje do modelu. Zamyka otwarte pytanie z roadmapy. |
| OpenRouter, czat | Pakiet `@langchain/openrouter@0.4.27` (`ChatOpenRouter`) | Wybór użytkownika. Wersja 0.4.27 używa przypiętego `@langchain/openai` 1.8.6, więc nie ma drugiej kopii. |
| OpenRouter, embeddingi | `OpenAIEmbeddings` z `baseURL` OpenRoutera | Pakiet nie ma embeddingów, a API OpenRoutera jest zgodne z OpenAI. |
| Wersje pakietów | Najpierw podbicie LangChain (`@langchain/core` 1.5.2), potem `@langchain/anthropic@1.6.7` | Decyzja użytkownika: najnowsze wersje dostawców zamiast starszych zgodnych z core 1.4.1. |
| Rejestr dostawców | `src/models/providers.ts`, czyste dane (klucz, embeddingi) | Jedno źródło listy dostawców dla `env.ts` i fabryk, bez importów pakietów. |
| Sprawdzenie ręczne | `scripts/model-check.ts` (`npm run model:check`) | Endpoint czatu przychodzi dopiero w S-01. Skrypt przyda się przy każdej zmianie dostawcy. |
| Fazy | 2 zamiast 3 | Użytkownik ocenił podział na 3 fazy jako zbyt drobny. |

## Scope

**In scope:**
- rejestr dostawców, walidacja `.env` i podsumowanie startu z nowymi kluczami;
- `createChatModel`, `createEmbeddings`, `Core.models` i `Core.embeddings`;
- reguła w `ARCHITECTURE_RULES`: pakiety dostawców tylko w `src/models`;
- zmiany w `.env.example`, Tech Stack, etapie 2 planu alternatywnego i pytaniu w roadmapie;
- skrypt `model:check` i przebieg ręczny.

**Out of scope:**
- testy, także poprawki istniejących testów konfiguracji;
- sprawdzanie drugiego dostawcy;
- Google i Ollama;
- fallback w middleware (S-10);
- endpoint czatu (S-01);
- migracje wektorów (S-05);
- routing i nagłówki OpenRoutera.

## Architecture / Approach

`src/models/providers.ts` mapuje dostawcę na zmienną klucza i obsługę embeddingów. `env.ts` korzysta z niego w `superRefine`. Fabryki czatu działają tak: `openai` i `anthropic` idą przez `initChatModel`, a `openrouter` przez `new ChatOpenRouter`. Embeddingi: `openai` przez `OpenAIEmbeddings`, `openrouter` tak samo z `baseURL`. `createCore` składa modele według zadania 1.3 głównego planu. Model agenta ma `maxRetries: 0`, pozostałe mają `MODEL_MAX_RETRIES`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Konfiguracja, fabryki modeli i core | `.env` wybiera dostawcę, a `core` ma modele i embeddingi | `ChatOpenRouter` nie przyjmuje `timeout`. U Anthropic droga timeoutu do sprawdzenia w d.ts. |
| 2. Sprawdzenie na prawdziwym dostawcy | `npm run model:check` i wyniki w planie | Wymaga prawdziwego klucza i kosztuje jedno wywołanie. |

**Prerequisites:** `nvm use`, klucz do co najmniej jednego dostawcy, aktualizacja własnego `.env` po fazie 1.
**Estimated effort:** ~1 sesja, 2 fazy.

## Open Risks & Assumptions

- Bez timeoutu na próbę u OpenRoutera do czasu S-10 bieg ogranicza tylko `RUN_TIMEOUT_MS`.
- Istniejące `tests/unit/config/*.test.ts` rozjadą się z nowym schematem. To świadome, bo testy są wstrzymane.
- Własny `.env` przestanie działać po fazie 1, dopóki nie dostanie `MODEL`, `EMBEDDING_MODEL` z prefiksem i `EMBEDDING_DIMENSIONS`.

## Success Criteria (Summary)

- Zmiana `MODEL` w `.env` przełącza dostawcę bez zmiany kodu, a klucz jest wymagany tylko dla użytego dostawcy.
- `npm run model:check` dostaje odpowiedź modelu i wektor o wymiarze `EMBEDDING_DIMENSIONS`.
- W `src/` poza `src/models/` nie ma importu pakietów dostawców. `npm run typecheck && npm run lint` przechodzi.
