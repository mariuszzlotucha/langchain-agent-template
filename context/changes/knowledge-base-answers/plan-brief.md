# Odpowiedzi z bazy wiedzy z cytowanym źródłem — Plan Brief

> Full plan: `context/changes/knowledge-base-answers/plan.md`
> Research: `context/changes/knowledge-base-answers/research.md`

## What & Why

Pracownik pyta agenta o treść z bazy wiedzy (zwroty, dostawa) i dostaje odpowiedź z identyfikatorem cytowanego źródła, który kod sprawdził. Instancja z indeksem niepasującym do ustawień embeddingów nie przyjmuje ruchu. To wycinek S-05 (MS-07): RAG razem z jego ochronami, czyli wersją indeksu, dokumentami jako danymi i walidacją cytowań.

## Starting Point

S-04 dał Postgresa z tabelą `kb_chunks` (kolumna `vector(N)`, jeden HNSW, bez wersji), `Core.embeddings` i `/v1/ready` z `SELECT 1`. Agent ma tylko `get_ticket`, a pole `citations` w schemacie odpowiedzi czeka nieużywane. Retrieval, ingestion i fałszywki testowe nie istnieją.

## Desired End State

`npm run ingest` ładuje katalog Markdown do wersji indeksu z manifestem i własnym indeksem HNSW. `POST /v1/chat` i SSE `final` zwracają `citations: SourceRef[]` i `warnings`. Nieznane cytowanie albo brak kontekstu ustawia `needsHuman: true`. Zmiana modelu embeddingów bez ponownej indeksacji daje `503 INDEX_NOT_READY`. Wersje o różnych wymiarach współistnieją w jednej tabeli.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Wymiar wektora w wersji | Kolumna `vector` bez wymiaru, indeks częściowy HNSW na wyrażeniu dla każdej wersji | Zachowuje kształt 11.4 (jedna tabela, wersja w PK) i jest wzorcem z FAQ pgvector | Plan |
| Powyżej 2000 wymiarów | `EMBEDDING_DIMENSIONS` ≤ 2000 | Jedna ścieżka SQL i błąd już przy starcie zamiast `halfvec` | Plan |
| Numer migracji | `002_index_versions` | Numery idą w kolejności stosowania; S-06 i S-10 biorą kolejne | Plan |
| Tryb `PERSISTENCE=memory` | Produkcyjny `InMemoryVectorIndex` ze wspólnym kontraktem | Ten sam wzorzec co lease i idempotencja w pamięci | Plan |
| Cytowania w API | `citations` i `warnings` w `ChatResponse` i SSE `final` | Outcome S-05 wymaga, żeby klient dostał id źródła | Plan |
| Usunięty plik źródłowy | Ingestion usuwa jego fragmenty, `sourcesDeleted`; pusty katalog to błąd | Zamyka lukę z audytu 7.2, 7.3 w tym samym wycinku | Plan |
| Format wyniku narzędzia | `formatDocumentsForModel` z 11.8 zamiast nagłówka z 5.2 | Etap 11 wygrywa z wcześniejszymi zadaniami | Research |
| Wersja i wymiar w SQL | Literały po walidacji, nie parametry | Planer dopasowuje indeks częściowy tylko do dokładnego predykatu i wyrażenia | Plan |
| Fałszywe embeddingi | Własne `CountingEmbeddings` | Moduł z `SyntheticEmbeddings` eksportuje zakazane fałszywe modele | Research |

## Scope

**In scope:**
- Zadania 3.1, 3.2, 4.2, 10.6, 11.2, 11.4; `search_knowledge_base` z 5.2; cytowania z 5.4; dokumenty jako dane z 11.8
- Migracja `002_index_versions`, `PgVectorIndex`, `PgIndexVersions`, `InMemoryVectorIndex`
- CLI `ingest` i `index-versions`, `INDEX_VERSION`, ADR 0003, README „Wersje indeksu”

**Out of scope:**
- Canary i wyciek promptu (reszta 11.8), evale, podział po nagłówkach, hybryda, rerank
- `halfvec`, `CREATE INDEX CONCURRENTLY`, smoke test CI
- Zwroty i HITL z 5.4 (S-06)

## Architecture / Approach

Porty `VectorIndex`, `Retriever`, `IndexVersions` w `src/ports/`; adaptery pg i w pamięci w `src/adapters/`. Pipeline retrieval (multi-query, RRF, bramka jakości) i ingestion są w `src/retrieval/` i `src/ingestion/`. Narzędzie formatuje fragmenty jako bloki `<document>` z unikalnymi `S{n}` w turze. `finalizeSupportAnswer` zbiera źródła tury z `ToolMessage` i sprawdza cytowania. Rdzeń buduje indeks po puli: pg z wersją z env albo w pamięci. Oba agenty powstają po persystencji. `/v1/ready` porównuje manifest aktywnej wersji z env.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Retrieval i ingestion bez bazy | Porty, adapter w pamięci, pipeline, ingestion z `sourcesDeleted`, ADR 0003 | Splitter `@langchain/textsplitters` 1.0.2 sprawdzony tylko w planie, nie na typach |
| 2. Indeks w Postgresie z wersjami | Migracja `002`, adapter pg, manifest z indeksem częściowym, CLI | Zapytanie bez dokładnego wyrażenia i predykatu omija indeks; sprawdza to `EXPLAIN` |
| 3. Narzędzie, cytowania i API | `search_knowledge_base`, walidacja cytowań, strumień, `citations` w API | Kolejność budowy rdzenia i źródła w ścieżce strumienia |
| 4. Gotowość i dokumentacja | `INDEX_NOT_READY`, `/v1/ready`, README, wpisy decyzji | Baza z S-04 daje 503, dopóki operator nie zrobi `record` dla `v1` |

**Prerequisites:** S-04 (zrobione), Docker do testów integracyjnych, klucz dostawcy embeddingów do sprawdzenia ręcznego.

**Estimated effort:** 4 fazy, każda kończy się commitem na gałęzi `knowledge-base-answers` i bramką `npm run typecheck && npm run lint && npm test && npm run test:integration` (faza 1 bez integracyjnych).
