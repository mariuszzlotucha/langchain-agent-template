# Plan implementacji: langchain-agent-template

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Działający szablon agenta na NestJS 12, LangChain v1, LangGraph i LangSmith. Zawiera przykładową domenę obsługi zgłoszeń: czat ze strumieniowaniem SSE, RAG z walidacją cytowań, zwroty z zatwierdzaniem przez człowieka, graf triage z przerwaniem, pamięć w Postgres i ewaluacje jako bramkę w CI.

**Architecture:** Rdzeń bez frameworka (`src/` poza `src/api/`) składa jedna funkcja `createCore(env, overrides)`. NestJS w `src/api/` to cienka warstwa HTTP, która opakowuje rdzeń jednym providerem (ADR 0001, ADR 0002). Domena jest czysta (`src/domain/`). Infrastruktura jest za portami (`src/ports/`, `src/adapters/`). LangChain i LangGraph żyją w `agents/`, `graphs/`, `workflows/`, `tools/`, `middleware/` i `retrieval/`.

**Tech Stack:** Node ≥ 22.22, TypeScript 7.0.2 (ESM, NodeNext), NestJS 12.6.3 (Express), `langchain` 1.6.10, `@langchain/core` 1.5.2, `@langchain/langgraph` 1.7.7, `@langchain/langgraph-checkpoint-postgres` 1.2.0, `@langchain/openai` 1.8.6, `@langchain/anthropic` 1.6.7, `@langchain/openrouter` 0.4.27, `@langchain/textsplitters` 1.0.2, `langsmith` 0.12.0, Zod 4.6.7, `pg` 8.23.1 + pgvector (obraz `pgvector/pgvector:pg17`), `pino` 10.4.0 + `nestjs-pino` 5.3.2, `helmet` 9.0.0 (nagłówki bezpieczeństwa, dodany 2026-12-09 w S-29), Vitest 5.1.2, `@stryker-mutator/core` 10.1.1 + `@stryker-mutator/vitest-runner` 10.1.1 (testy mutacyjne, dodane 2026-12-10 w S-32), Biome 2.6.10, Testcontainers 12.2.2. Wersje podbite 2026-12-03; ustalenia w `ustalenia.md` sprawdzano na wersjach podanych w wierszu.

**Spec:** `README.md` (struktura i zasady), `docs/adr/0001-nestjs-opcja-prostsza.md`. Pierwotna analiza NestJS (`docs/archive/NESTJS.md`) jest w archiwum: jej treść, z poprawkami, przejęły ustalenia 9–13 i zadanie 7.1. Uzasadnienia praktyk: `docs/archive/OCENA-I-DOBRE-PRAKTYKI.md` (sekcje 8–11), `docs/LANGGRAPH-I-LANGSMITH.md`, `docs/PORÓWNANIE-TRZECH-REPO.md` (sekcja 7).

Data planu: 2026-11-20. Wszystko oznaczone jako „sprawdzone” zweryfikowano na pakietach zainstalowanych w tym repozytorium albo w osobnym katalogu próbnym z tymi samymi wersjami.

## Rozdziały

| Plik | Zawartość |
|---|---|
| [`zasady.md`](zasady.md) | Global Constraints, Review Focus |
| [`ustalenia.md`](ustalenia.md) | Ustalenia z weryfikacji (2026-11-20), odstępstwa od specyfikacji |
| [`mapa-plikow.md`](mapa-plikow.md) | Mapa plików (stan docelowy) |
| [`etap-00-fundament.md`](etap-00-fundament.md) | Etap 0. Fundament |
| [`etap-01-modele-obserwowalnosc-kompozycja.md`](etap-01-modele-obserwowalnosc-kompozycja.md) | Etap 1. Modele, obserwowalność, kompozycja |
| [`etap-02-domena-porty-watki.md`](etap-02-domena-porty-watki.md) | Etap 2. Domena, porty, identyfikatory wątków |
| [`etap-03-retrieval-ingestion.md`](etap-03-retrieval-ingestion.md) | Etap 3. Retrieval i ingestion |
| [`etap-04-postgres.md`](etap-04-postgres.md) | Etap 4. Postgres |
| [`etap-05-agent.md`](etap-05-agent.md) | Etap 5. Agent |
| [`etap-06-graf-triage.md`](etap-06-graf-triage.md) | Etap 6. Graf triage i time travel |
| [`etap-07-api-nestjs.md`](etap-07-api-nestjs.md) | Etap 7. API NestJS |
| [`etap-08-ewaluacje-ci.md`](etap-08-ewaluacje-ci.md) | Etap 8. Ewaluacje i CI |
| [`etap-09-studio-dokumentacja.md`](etap-09-studio-dokumentacja.md) | Etap 9. Studio i dokumentacja |
| [`etap-10-uzupelnienia-po-przegladzie.md`](etap-10-uzupelnienia-po-przegladzie.md) | Etap 10. Uzupełnienia po przeglądzie (2026-11-21) |
| [`rerank.md`](rerank.md) | Rerank: dlaczego nie ma go w planie (2026-11-21) |
| [`etap-11-uzupelnienia-ogloszenia.md`](etap-11-uzupelnienia-ogloszenia.md) | Etap 11. Uzupełnienia względem ogłoszeń o pracę (2026-11-27) |

Numery zadań (np. 7.2) i ustaleń (np. ustalenie 37) są wspólne dla całego planu. Zadanie `N.M` jest w pliku etapu `N`, a ustalenie w `ustalenia.md`.

## Etapy

| Etap | Zakres | Po etapie działa |
|---|---|---|
| 0 | Fundament: test architektury, env, błędy | `npm test` z regułami granic |
| 1 | Modele, obserwowalność, kompozycja | `createCore` z modelami i tracingiem |
| 2 | Domena, porty, identyfikatory wątków | czysta logika zwrotów |
| 3 | Retrieval i ingestion | RAG na fałszywym indeksie |
| 4 | Postgres: migracje, checkpointer, store, pgvector, lease, idempotencja | `npm run db:setup`, `npm run ingest`, testy integracyjne |
| 5 | Workflow, narzędzia, middleware, agent | agent z HITL w testach grafu |
| 6 | Graf triage i time travel | graf z przerwaniem i forkiem |
| 7 | API NestJS | `npm run dev`, SSE, zatwierdzanie, triage przez HTTP |
| 8 | Ewaluacje i CI | `npm run evals` jako bramka |
| 9 | Studio i dokumentacja | `npm run langgraph:dev`, zaktualizowany README |

Każdy etap kończy się zielonym `npm run typecheck && npm run lint && npm test`. Od etapu 4 dochodzi `npm run test:integration`, który wymaga Dockera.
