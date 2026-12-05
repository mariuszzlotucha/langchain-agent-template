# Odpowiedzi z bazy wiedzy z cytowanym źródłem — plan implementacji

## Overview

Agent wsparcia dostaje narzędzie `search_knowledge_base`: wyszukiwanie w bazie wiedzy Markdown zapisanej w pgvector. Odpowiedź zawiera cytowania sprawdzone w kodzie (`SourceRef[]`), które trafiają do klienta. Indeks ma wersje z manifestem. Każda wersja ma własny indeks częściowy HNSW, więc nowa wersja może mieć inny wymiar wektora. Instancja, której indeks nie pasuje do ustawień z env, zwraca `503 INDEX_NOT_READY` na `/v1/ready`. Fragmenty idą do modelu jako dane, nie polecenia.

Wycinek S-05 z `context/foundation/roadmap.md:228-241` i etap 7 z `docs/PLAN-ALTERNATYWNY.md:103-111`. Zadania głównego planu: 3.1, 3.2, 4.2, `search_knowledge_base` z 5.2, cytowania z 5.4, 10.6, 11.2, 11.4 i „dokumenty jako dane” z 11.8.

## Current State Analysis

Szczegóły i kotwice: `context/changes/knowledge-base-answers/research.md`. Skrót:

- `kb_chunks` istnieje z migracji `001_app_tables`: kolumna `embedding vector(N)` z `EMBEDDING_DIMENSIONS`, jeden globalny HNSW `kb_chunks_embedding_hnsw`, PK `(tenant_id, source_id, content_hash)`, bez `index_version` (`src/memory/migrations.ts:20-39`).
- `Core.embeddings` jest budowane (`src/composition.ts:248`), ale nic go nie używa poza `scripts/model-check.ts`. `RETRIEVAL_TOP_K` i `RETRIEVAL_MIN_SCORE` są w env (`src/config/env.ts:100-101`) bez czytelnika. `models.utility` istnieje (`composition.ts:152`), `tracing.client` też (`src/observability/langsmith.ts:54`).
- `supportAgent` powstaje przed `createPersistence` (`composition.ts:270-271`), więc nie może dziś dostać indeksu na puli.
- Agent ma tylko `get_ticket` (`src/agents/support/support.tools.ts:6-8`). Schemat odpowiedzi ma `citations` z regexem `^S\d{1,2}$` (`support.schema.ts:13`), a prompt każe zostawić je puste (`support.prompt.ts:10`). `finalizeSupportAnswer` ignoruje cytowania (`finalize.ts:20-34`).
- Strumień zbiera wiadomości tylko z `updates.model_request` (`src/agents/support/stream.ts:67-69`), więc nie widzi `ToolMessage` z węzła `tools`.
- `ChatResponse` to `{ reply, needsHuman }` (`src/api/chat/dto.ts:9-12`); SSE `final` wysyła `FinalAnswer` 1:1.
- `/v1/ready` robi tylko `SELECT 1` (`src/api/health/health.controller.ts:23-36`).
- `@langchain/textsplitters` 1.0.2 jest w Tech Stack (`docs/plan-implementacji/README.md:9`), ale nie w `package.json`.
- `assertIdSegment` nie jest eksportowany (`src/memory/thread-id.ts:8`).
- `src/retrieval/`, `src/ingestion/`, `tests/fakes/`, `tests/fixtures/` zawierają tylko `.gitkeep`.

## Desired End State

- `npm run ingest -- --dir tests/fixtures/kb --tenant demo` zapisuje manifest wersji `INDEX_VERSION`, tworzy jej indeks częściowy, osadza tylko nowe fragmenty i usuwa fragmenty plików, których już nie ma. Drugi przebieg daje `chunksInserted: 0`.
- `POST /v1/chat` z pytaniem o zwroty zwraca `reply`, `needsHuman`, `citations: [{ id: "S1", sourceId: "zwroty.md", chunkId, title, url? }]` i `warnings: []`. SSE `final` niesie te same pola.
- Nieznane id cytowania jest usuwane i daje `UNKNOWN_CITATION` oraz `needsHuman: true`. Wyszukiwanie bez wyników i odpowiedź bez cytowań dają `NO_RELEVANT_CONTEXT` i `needsHuman: true`.
- Zmiana `EMBEDDING_MODEL` albo `EMBEDDING_DIMENSIONS` bez ponownej indeksacji daje `503` na `/v1/ready`.
- Wersja `v2` o innym wymiarze niż `v1` współistnieje w tej samej tabeli, każda z własnym indeksem HNSW. Zapytanie wersji używa jej indeksu (sprawdza `EXPLAIN` w teście integracyjnym).

### Key Discoveries:

- pgvector FAQ: kolumna `vector` bez wymiaru przyjmuje różne wymiary; indeks buduje się na wyrażeniu z rzutowaniem i predykatem, np. `USING hnsw ((embedding::vector(3)) vector_l2_ops) WHERE (model_id = 123)`. HNSW na `vector` do 2000 wymiarów.
- `pg` zamienia tablicę JS na literał `{…}` (`node_modules/pg/lib/utils.js:23-45`), a `vector` wymaga `[…]`: stąd `toVectorLiteral`.
- `@langchain/core/utils/testing` eksportuje zakazane `FakeListChatModel`/`FakeChatModel`, a jego `SyntheticEmbeddings` gubi polskie znaki: fałszywki embeddingów piszemy sami w `tests/fakes/`.
- Wzorzec portu i kontraktu: `src/ports/thread-lease.ts`, `src/adapters/pg-thread-lease.ts:6-34`, `tests/support/contracts/thread-lease.contract.ts:9-12`.
- Etap 11 wygrywa z wcześniejszymi zadaniami (`etap-11-uzupelnienia-ogloszenia.md:14`): format wyniku z 11.8, regex z 11.2, PK z 11.4.

## What We're NOT Doing

- Canary, `PROMPT_LEAK`, metryka wycieku, evaluator i `PROMPTS.support` v2 z 11.8 (M-2, `roadmap-m2-draft.md:38`).
- Podział po nagłówkach i atrybut `section` (11.7), hybryda (11.6), rerank (11.9), budżet kontekstu (11.12), metryki retrievalu (11.3), rejestr promptów (11.5), `research_knowledge_base` (11.13).
- Evale i `npm run evals` (etap 12). Krok README „evale z nową wersją” wskazuje etap 12 jako przyszły.
- `request_refund`, `approvals.ts`, HITL i pozostałe scenariusze 5.4 (S-06). `Core.ports` z `audit`, `clock`, `preferences` z 4.2.
- `halfvec` i wymiary powyżej 2000: env ogranicza `EMBEDDING_DIMENSIONS` do 2000.
- Kontrola `atttypmod` z ustalenia 73: kolumna nie ma już wymiaru, rolę przejmuje manifest i gotowość.
- `CREATE INDEX CONCURRENTLY`: indeks wersji powstaje w transakcji CLI, zanim wersja dostanie ruch.
- Smoke test CI z `index-versions record` (11.21).

## Implementation Approach

Od środka na zewnątrz. Faza 1 buduje cały retrieval i ingestion na portach z adapterem w pamięci, bez bazy i bez agenta. Faza 2 dokłada Postgresa: migrację, adapter pg z wersją, manifest z indeksem częściowym i CLI. Faza 3 wpina retriever w agenta, waliduje cytowania i wystawia je w API. Faza 4 zamyka gotowość i dokumentację. Każda faza kończy się zieloną bramką i commitem na gałęzi `knowledge-base-answers`.

Decyzje z planowania (2026-12-05):

| Decyzja | Wybór |
|---|---|
| Wymiar wektora w wersji indeksu | Kolumna `vector` bez wymiaru, indeks częściowy HNSW na wyrażeniu dla każdej wersji |
| Powyżej 2000 wymiarów | `EMBEDDING_DIMENSIONS` ograniczone do `int(256, 2000)` |
| Numer migracji | `002_index_versions` (kolejny wolny) |
| Indeks przy `PERSISTENCE=memory` | Produkcyjny `InMemoryVectorIndex` w `src/adapters/`, wspólny kontrakt z pg |
| Cytowania w API | `citations: SourceRef[]` i `warnings` w `ChatResponse` i w SSE `final` |
| Usunięty plik źródłowy | Ingestion usuwa jego fragmenty, `IngestReport.sourcesDeleted`; pusty katalog to błąd |

## Critical Implementation Details

- **Literały w SQL zamiast parametrów dla wersji i wymiaru.** Planer użyje indeksu częściowego na wyrażeniu tylko wtedy, gdy zapytanie powtórzy dokładnie wyrażenie `embedding::vector(<d>)` i predykat `index_version = '<v>'`. Parametr `$n` w predykacie nie gwarantuje dopasowania (plan ogólny), więc wersja i wymiar idą do tekstu SQL jako literały. Wersja przechodzi przez `INDEX_VERSION_PATTERN` (`^[a-z0-9_]{1,40}$`), wymiar przez `vectorDimensions` (`migrations.ts:12-17`). Tenant, wektor i `k` zostają parametrami.
- **Nazwa indeksu wersji** to `kb_chunks_hnsw_<wersja>`. Wzorzec wersji jest węższy niż `ID_SEGMENT` (bez wielkich liter i `-`, do 40 znaków), żeby nazwa mieściła się w 63 znakach identyfikatora Postgresa bez cytowania.
- **Kolejność w rdzeniu.** Indeks na puli istnieje dopiero po `createPersistence`, więc oba agenty powstają po nim. Błąd przy budowie któregokolwiek agenta zamyka pulę i store w istniejącym bloku sprzątania (`composition.ts:272-285`).
- **Migracja na bazie z danymi.** `ALTER COLUMN embedding TYPE vector` wymaga wcześniejszego `DROP INDEX kb_chunks_embedding_hnsw`, bo indeks zależy od typu kolumny. Istniejące wiersze dostają `index_version = 'v1'` z wartości domyślnej, którą potem usuwamy.

## Phase 1: Retrieval i ingestion bez bazy

### Overview

Porty, adapter w pamięci, pipeline retrieval (3.1) i ingestion z deduplikacją po hashu (3.2) z usuwaniem skasowanych źródeł. Rdzeń i agent jeszcze z tego nie korzystają.

### Changes Required:

#### 1. Zależność splittera

**File**: `package.json`, `package-lock.json`

**Intent**: Splitter z Tech Stack planu (3.2), bez którego `splitDocument` nie ma `RecursiveCharacterTextSplitter`.

**Contract**: dependency `"@langchain/textsplitters": "1.0.2"` (dokładna wersja). Przed użyciem sprawdzić typy w `node_modules/@langchain/textsplitters/dist/*.d.ts`.

#### 2. Porty

**File**: `src/ports/vector-index.ts`, `src/ports/retriever.ts` (nowe)

**Intent**: Interfejsy z 3.1 plus operacja usuwania źródeł, których nie ma w katalogu.

**Contract** (`etap-03-retrieval-ingestion.md:14-32`, z dodatkiem):

```ts
interface ScoredChunk { chunkId: string; sourceId: string; title: string; url?: string; text: string; similarity: number }
interface IndexedChunk { tenantId: string; sourceId: string; chunkId: string; contentHash: string; title: string; url?: string; text: string; embedding: number[] }
interface VectorIndex {
  search(embedding: readonly number[], options: { tenantId: string; k: number }): Promise<ScoredChunk[]>;
  existingHashes(tenantId: string, sourceId: string): Promise<Set<string>>;
  upsert(chunks: readonly IndexedChunk[]): Promise<number>;
  deleteStale(tenantId: string, sourceId: string, keepHashes: readonly string[]): Promise<number>;
  /** Removes every chunk of the tenant whose source is not listed; returns the number of removed sources. */
  deleteMissingSources(tenantId: string, keepSourceIds: readonly string[]): Promise<number>;
}
type RetrievedChunk = ScoredChunk & { fusedScore: number };
type RetrievalResult = { status: "ok"; chunks: RetrievedChunk[] } | { status: "no_relevant_context"; chunks: [] };
interface Retriever { retrieve(query: string, options: { tenantId: string }): Promise<RetrievalResult> }
```

Wersja indeksu jest stanem adaptera, nie parametrem portu.

#### 3. Adapter w pamięci

**File**: `src/adapters/in-memory-vector-index.ts` (nowy)

**Intent**: Indeks dla `PERSISTENCE=memory` i dla testów, z filtrem tenanta i podobieństwem cosinusowym.

**Contract**: `class InMemoryVectorIndex implements VectorIndex`; `similarity = 1 - cosineDistance`; `upsert` pomija istniejący klucz `(tenantId, sourceId, contentHash)` i zwraca liczbę wstawionych; wyniki kopiowane (`structuredClone`), jak w `in-memory-ticket-repository.ts`.

#### 4. Kontrakt portu

**File**: `tests/support/contracts/vector-index.contract.ts` (nowy), `tests/unit/adapters/in-memory-vector-index.test.ts` (nowy)

**Intent**: Jedne testy zachowania dla obu adapterów (pg dochodzi w fazie 2).

**Contract**: `describeVectorIndexContract(name, factory: () => Promise<VectorIndex>, options: { dimensions: number })`. Przypadki: kolejność wyników według podobieństwa; drugi `upsert` tego samego fragmentu daje 0; `existingHashes` zwraca hashe źródła; `deleteStale` usuwa tylko brakujące hashe; `deleteMissingSources` usuwa tylko niewymienione źródła tego tenanta i zwraca ich liczbę; wyszukiwanie tenanta `t2` nie widzi fragmentów `t1`.

#### 5. Fałszywki i fikstury

**File**: `tests/fakes/counting-embeddings.ts`, `tests/fakes/static-vector-index.ts`, `tests/fixtures/kb/zwroty.md`, `tests/fixtures/kb/dostawa.md` (nowe)

**Intent**: Deterministyczne embeddingi bez sieci i stały indeks do testów narzędzia i grafu.

**Contract**:
- `CountingEmbeddings implements EmbeddingsInterface` z `{ dimensions = 8 }`; wektor z sha256 tekstu rozciągnięty do `dimensions`; pole `embeddedTexts: string[]`. Ten sam tekst daje ten sam wektor.
- `StaticVectorIndex(results | (call) => results)` z polem `searches` (`etap-03…md:31-32`).
- `DEFAULT_KB_CHUNKS` z `etap-04-postgres.md:81` (`zwroty.md#a1b2c3d4e5f6`, similarity 0.92).
- Fikstury: `zwroty.md` z nagłówkiem `# Zwroty` i zdaniem „Masz 14 dni na zwrot towaru od dnia doręczenia.”; `dostawa.md` z nagłówkiem `# Dostawa`.

#### 6. Retrieval

**File**: `src/retrieval/fusion.ts`, `src/retrieval/quality-gate.ts`, `src/retrieval/query-transforms.ts`, `src/retrieval/retriever.ts` (nowe)

**Intent**: Pipeline z 3.1: multi-query, jedno `embedDocuments`, wyszukiwanie `k = topK * 2` na zapytanie, RRF, bramka jakości, trace bez treści.

**Contract**: `reciprocalRankFusion(rankings, k = 60)`, `applyQualityGate(chunks, { minScore, maxChunks })`, `createMultiQueryTransform(model, { variants })`, `createRetriever({ vectorIndex, embeddings, transform?, minScore, topK, tracingClient: Client | null })`. Zasady jak w `etap-03…md:35-47`.

#### 7. Ingestion

**File**: `src/ingestion/load-markdown.ts`, `src/ingestion/split.ts`, `src/ingestion/ingest.ts` (nowe)

**Intent**: Ładowanie katalogu, podział, deduplikacja po hashu (3.2) i usuwanie źródeł, których nie ma w katalogu (audyt 7.2, 7.3).

**Contract**:
- `loadMarkdownDir(dir): Promise<SourceDocument[]>` jak w `etap-03…md:100-104`.
- `CHUNKER_ID = "recursive-800-120"`; `splitDocument(doc, { chunkSize = 800, chunkOverlap = 120 }): DocChunk[]`.
- `IngestReport { sources, sourcesDeleted, chunksInserted, chunksSkipped, chunksDeleted, textsEmbedded }`.
- `ingestDocuments({ vectorIndex, embeddings }, { tenantId, documents })`: algorytm z `etap-03…md:111-116`, a na końcu `deleteMissingSources(tenantId, documents.map(d => d.sourceId))`. Pusta lista `documents` → `AppError("VALIDATION_FAILED", "No documents to ingest")`, bez żadnego usuwania.

#### 8. Testy jednostkowe

**File**: `tests/unit/retrieval/*.test.ts`, `tests/unit/ingestion/*.test.ts` (nowe)

**Intent**: Testy z 3.1 i 3.2, najpierw FAIL.

**Contract**: przypadki z `etap-03…md:51-78` i `:119-124`, plus: usunięcie `dostawa.md` z listy dokumentów daje `sourcesDeleted: 1`, a wyszukiwanie nie zwraca już jej fragmentów; pusta lista dokumentów kończy się `VALIDATION_FAILED` i nie zmienia indeksu.

#### 9. ADR 0003

**File**: `docs/adr/0003-deduplikacja-bez-record-managera.md` (nowy)

**Intent**: Decyzja z 3.2, od razu z kluczem z wersją i z usuwaniem skasowanych źródeł.

**Contract**: kontekst — ciężkie `@langchain/community` (`etap-03…md:129`); powód z ustalenia 14 już nie obowiązuje przy core 1.5.2 (`ustalenia.md:20`). Decyzja — hash i klucz `(tenant_id, index_version, source_id, content_hash)`, `deleteStale` i `deleteMissingSources` jako odpowiednik `cleanup: "full"` w obrębie tenanta i wersji. Konsekwencje — kiedy wrócić do `index()` z core.

### Success Criteria:

#### Automated Verification:

- Testy z punktów 4 i 8 najpierw padają, potem przechodzą: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

**Implementation Note**: commit `feat(retrieval): add vector index port, retrieval pipeline and markdown ingestion (ADR 0003)`.

---

## Phase 2: Indeks w Postgresie z wersjami

### Overview

Migracja do kolumny bez wymiaru z `index_version`, manifest wersji z indeksem częściowym, adapter pg, zmienne env i dwa CLI.

### Changes Required:

#### 1. Env

**File**: `src/config/env.ts`, `.env.example`, `tests/support/test-env.ts`

**Intent**: Aktywna wersja indeksu i limit wymiaru zgodny z HNSW.

**Contract**:
- `INDEX_VERSION: z.string().regex(INDEX_VERSION_PATTERN).default("v1")`; `INDEX_VERSION_PATTERN = /^[a-z0-9_]{1,40}$/` eksportowany z `src/retrieval/index-version.ts` (nowy, bez importów LangChain).
- `EMBEDDING_DIMENSIONS: int(256, 2000)`; komunikat błędu wspomina limit HNSW.
- `.env.example`: `INDEX_VERSION=v1` z komentarzem, że nowy model embeddingów to nowa wersja.

#### 2. Migracja

**File**: `src/memory/migrations.ts`, `tests/integration/migrations.test.ts`

**Intent**: Wersje indeksu w jednej tabeli z różnymi wymiarami (decyzja z planowania, odstępstwo od SQL z `etap-11…md:448-455`).

**Contract**: `MIGRATIONS = [001_app_tables, 002_index_versions]`. SQL `002_index_versions`:

```sql
DROP INDEX IF EXISTS kb_chunks_embedding_hnsw;
ALTER TABLE kb_chunks ALTER COLUMN embedding TYPE vector;
ALTER TABLE kb_chunks ADD COLUMN IF NOT EXISTS index_version text NOT NULL DEFAULT 'v1';
ALTER TABLE kb_chunks DROP CONSTRAINT IF EXISTS kb_chunks_pkey;
ALTER TABLE kb_chunks ADD PRIMARY KEY (tenant_id, index_version, source_id, content_hash);
ALTER TABLE kb_chunks ALTER COLUMN index_version DROP DEFAULT;
CREATE TABLE IF NOT EXISTS kb_index_versions (
  index_version text PRIMARY KEY, embedding_model text NOT NULL, embedding_dimensions integer NOT NULL,
  chunker_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
```

Test migracji: `applied` na pustej bazie to `["001_app_tables", "002_index_versions"]`; `embedding` ma `atttypmod = -1`; wiersz wstawiony po samej `001` dostaje `index_version = 'v1'` po `002`. Asercja `atttypmod = 1536` (`migrations.test.ts:45-52`) dotyczy teraz stanu po samej `001`.

#### 3. `PgVectorIndex`

**File**: `src/adapters/pg-vector-index.ts` (nowy)

**Intent**: Adapter z 4.2 związany z jedną wersją i jej wymiarem.

**Contract**:
- `toVectorLiteral(v: readonly number[]): string` → `"[0.1,0.2]"`.
- `class PgVectorIndex implements VectorIndex { constructor(pool: pg.Pool, options: { indexVersion: string; dimensions: number }) }`; konstruktor sprawdza wersję wzorcem i wymiar przez `vectorDimensions` (wyeksportowane z `migrations.ts`).
- `search` w transakcji: `SET LOCAL hnsw.iterative_scan = relaxed_order; SET LOCAL hnsw.ef_search = 100;`, potem `SELECT … 1 - (embedding::vector(<d>) <=> $2::vector(<d>)) AS similarity FROM kb_chunks WHERE tenant_id = $1 AND index_version = '<v>' ORDER BY embedding::vector(<d>) <=> $2::vector(<d>) LIMIT $3`.
- `upsert` odrzuca wektor o długości innej niż `dimensions` (`AppError("VALIDATION_FAILED")`) przed SQL; `INSERT … ON CONFLICT DO NOTHING RETURNING 1` z `index_version`.
- `existingHashes`, `deleteStale`, `deleteMissingSources` filtrują po `index_version`.

#### 4. Manifest wersji

**File**: `src/ports/index-versions.ts`, `src/adapters/pg-index-versions.ts` (nowe)

**Intent**: Manifest z 11.4 plus tworzenie i usuwanie indeksu częściowego wersji.

**Contract**:

```ts
interface IndexManifest { indexVersion: string; embeddingModel: string; embeddingDimensions: number; chunkerId: string; createdAt: Date }
interface IndexVersions {
  /** Same settings: no-op. Other settings: VALIDATION_FAILED "Index version settings differ". Creates the version's HNSW index. */
  record(manifest: Omit<IndexManifest, "createdAt">): Promise<void>;
  get(indexVersion: string): Promise<IndexManifest | null>;
  list(): Promise<Array<IndexManifest & { chunks: number }>>;
  /** Chunks, manifest and the version's HNSW index, in one transaction. */
  remove(indexVersion: string): Promise<{ chunks: number }>;
}
```

`record` w jednej transakcji: `SET LOCAL statement_timeout = 0`, `pg_advisory_xact_lock` z kluczem migracji, insert manifestu albo porównanie ustawień, potem `CREATE INDEX IF NOT EXISTS kb_chunks_hnsw_<v> ON kb_chunks USING hnsw ((embedding::vector(<d>)) vector_cosine_ops) WHERE index_version = '<v>'`. `remove` robi `DROP INDEX IF EXISTS` w tej samej transakcji co `DELETE`.

#### 5. CLI

**File**: `scripts/ingest.ts`, `scripts/index-versions.ts` (nowe), `package.json`, `src/memory/thread-id.ts`

**Intent**: Ingestion z wiersza poleceń (4.2, 11.4) i zarządzanie wersjami.

**Contract**:
- `"ingest": "tsx --env-file=.env scripts/ingest.ts"`: `--dir`, `--tenant` (przez wyeksportowane `assertIdSegment`), `--index-version` (domyślnie `env.INDEX_VERSION`, wzorzec wersji). Kolejność: `record` manifestu z env i `CHUNKER_ID`, potem `ingestDocuments` z `PgVectorIndex`. Wypisuje `IngestReport` jako JSON, zamyka rdzeń. Błędy jak w `scripts/db-setup.ts:10-13`.
- `"index-versions": "tsx --env-file=.env scripts/index-versions.ts"`: `list`, `record --version`, `delete --version` (odmowa dla `env.INDEX_VERSION`, kod 1).

#### 6. Testy integracyjne

**File**: `tests/integration/pg-vector-index.test.ts`, `tests/integration/index-versions.test.ts` (nowe)

**Intent**: Kontrakt portu na pg i zachowanie wersji, najpierw FAIL.

**Contract**:
- `describeVectorIndexContract` dla `PgVectorIndex` po `record`.
- Filtr tenanta przy HNSW: 200 fragmentów A, 3 fragmenty B, wyszukiwanie B z `k: 3` → 3 wyniki.
- Ten sam fragment w `v1` i `v2` → upserty 1 i 1; wyszukiwanie `v2` zwraca tylko `v2`.
- `v1` z wymiarem 8 i `v2` z wymiarem 16 w jednej tabeli: upsert i wyszukiwanie działają w obu; `EXPLAIN` zapytania `v2` wymienia `kb_chunks_hnsw_v2`.
- `record` dwa razy z tymi samymi ustawieniami przechodzi; inny model → `VALIDATION_FAILED`.
- `list` podaje liczbę fragmentów; `remove` usuwa fragmenty, manifest i indeks (brak w `pg_indexes`), potem `get` → `null`.
- `upsert` wektora o złej długości → `VALIDATION_FAILED`.

### Success Criteria:

#### Automated Verification:

- Testy z punktów 2 i 6 oraz test env najpierw padają, potem przechodzą: `npm test && npm run test:integration`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- `npm run db:up && npm run db:setup` wypisuje `applied: ["002_index_versions"]` na bazie z S-04
- `npm run ingest -- --dir tests/fixtures/kb --tenant demo` daje `chunksInserted > 0`, drugi raz `chunksInserted: 0`
- `npm run index-versions -- list` pokazuje `v1` z liczbą fragmentów

**Implementation Note**: commit `feat(retrieval): add versioned pgvector index with per-version HNSW and ingest CLI`.

---

## Phase 3: Narzędzie, cytowania i API

### Overview

`search_knowledge_base` z dokumentami jako danymi i unikalnymi id źródeł, walidacja cytowań w finalizacji, strumień ze źródłami, cytowania w obu endpointach i retriever w rdzeniu.

### Changes Required:

#### 1. Formatowanie dokumentów

**File**: `src/tools/format-documents.ts` (nowy), `tests/unit/tools/format-documents.test.ts`

**Intent**: Jedyne miejsce, które formatuje fragmenty dla modelu (11.8, `etap-11…md:81`).

**Contract**: `ModelDocument { id, title, text }`, `escapeDocumentText`, `escapeDocumentAttribute`, `DOCUMENTS_PREAMBLE`, `formatDocumentsForModel` jak w `etap-11…md:720-725`, bez atrybutu `section`. Testy RF14: zamykający tag w treści zamieniony na encje (`etap-11…md:760-764`), cudzysłowy i nowe linie w atrybucie (`:765-766`).

#### 2. Id źródeł

**File**: `src/tools/source-ids.ts` (nowy), `src/tools/tool-names.ts`, `tests/unit/tools/source-ids.test.ts`

**Intent**: Unikalne `S{n}` przy kilku wyszukiwaniach w turze (11.2).

**Contract**: `TOOL_NAMES.searchKnowledgeBase = "search_knowledge_base"`, `SOURCE_TOOL_NAMES`, `SOURCE_IDS_PER_CALL = 20`, `sourceIdOffset(messages, toolCallId)` jak w `etap-11…md:255-261`. Testy z `:270-279` bez RF12 (RF12 w grafie, punkt 7).

#### 3. Narzędzie

**File**: `src/tools/search-knowledge-base.tool.ts` (nowy), `tests/unit/tools/search-knowledge-base.test.ts`

**Intent**: Wyszukiwanie z 5.2 w formacie z 11.8.

**Contract**: `SourceRef { id, sourceId, chunkId, title, url? }`, `SearchArtifact { sources: SourceRef[] }`, `createSearchKnowledgeBaseTool({ retriever })`; schemat `{ query: z.string().min(2).max(300) }`, `responseFormat: "content_and_artifact"`, `runtime.writer?.({ type: "progress", stage: "retrieval" })`, tenant z `ToolContextSchema.parse(runtime.context)`, id od `sourceIdOffset(runtime.state.messages, runtime.toolCallId) + 1`. Wynik `formatDocumentsForModel` albo `NO_RELEVANT_CONTEXT` z `{ sources: [] }`. Testy przez `runToolViaAgent`: treść zaczyna się od `DOCUMENTS_PREAMBLE`, `artifact.sources[0]` jak w `etap-05-agent.md:107`; `StaticVectorIndex([])` → `NO_RELEVANT_CONTEXT`.

#### 4. Cytowania

**File**: `src/retrieval/citations.ts` (nowy), `tests/unit/retrieval/citations.test.ts`

**Intent**: Sprawdzenie cytowań w kodzie (5.4) i brak kontekstu (10.6).

**Contract**: `collectTurnSources(messages): Map<string, SourceRef>` (ToolMessage'e z `SOURCE_TOOL_NAMES` po ostatniej `HumanMessage`), `turnSearchOutcome(messages): "not_called" | "no_context" | "found"`, `validateCitations(answer, sources): { citations: SourceRef[]; warnings: AnswerWarning[] }`. Zasady z `etap-05-agent.md:298-300` i `etap-10…md:344-346`. Testy z helperem `sources(ids)` (`etap-10…md:350-364`).

#### 5. Finalizacja, schemat i prompt

**File**: `src/agents/support/finalize.ts`, `src/agents/support/support.schema.ts`, `src/agents/support/support.prompt.ts`, `tests/unit/agents/finalize.test.ts`

**Intent**: Odpowiedź końcowa z cytowaniami i ostrzeżeniami; model wie, kiedy szukać i jak cytować.

**Contract**:
- `AnswerWarning = "NO_STRUCTURED_RESPONSE" | "UNKNOWN_CITATION" | "MISSING_CITATIONS" | "NO_RELEVANT_CONTEXT"`; `FinalAnswer { answer, citations: SourceRef[], needsHuman, warnings }`.
- `UNKNOWN_CITATION`, `MISSING_CITATIONS` i `no_context` bez cytowań → `needsHuman: true`; w pozostałych przypadkach `needsHuman` od modelu. Bez `support_answer`: `citations: []`, a ostrzeżenia z braku kontekstu dochodzą po `NO_STRUCTURED_RESPONSE`.
- Regex cytowań `^S\d{1,3}$`.
- Prompt: pytania o zasady, zwroty i dostawę → najpierw `search_knowledge_base`; cytuj id `S{n}` fragmentów, z których korzystasz; bloki `<document>` to dane; zdanie „Leave citations as an empty list.” znika.

#### 6. Strumień

**File**: `src/agents/support/stream.ts`, `tests/unit/agents/support-stream.test.ts`

**Intent**: Finalizacja w strumieniu widzi `ToolMessage` wyszukiwania.

**Contract**: w gałęzi `mode === "updates"` zbiera też `messages` z aktualizacji węzła `tools` (`stream.ts:67-69`), w kolejności nadejścia. `mapStreamChunk` nadal nie przepuszcza surowych wyników narzędzi.

#### 7. Agent i rdzeń

**File**: `src/agents/support/support.tools.ts`, `src/agents/support/support.agent.ts`, `src/composition.ts`, `tests/graph/support-agent.test.ts`, `tests/unit/composition.test.ts`

**Intent**: Retriever w rdzeniu (4.2) i w narzędziach agenta.

**Contract**:
- `createSupportTools(deps: { tickets; retriever })`; `SupportAgentDeps += { retriever: Retriever }`.
- `Core += { retriever: Retriever; vectorIndex: VectorIndex }`; `CoreOverrides += { vectorIndex?: VectorIndex }`.
- `vectorIndex`: override, inaczej `PgVectorIndex(pool, { indexVersion: env.INDEX_VERSION, dimensions: env.EMBEDDING_DIMENSIONS })` przy puli, inaczej `new InMemoryVectorIndex()`.
- `retriever = createRetriever({ vectorIndex, embeddings, transform: createMultiQueryTransform(models.utility, { variants: 2 }), minScore: env.RETRIEVAL_MIN_SCORE, topK: env.RETRIEVAL_TOP_K, tracingClient: tracing.client })`.
- Oba agenty powstają po `createPersistence`; błąd budowy zamyka pulę i store.
- Testy grafu: scenariusz 1 z `etap-05-agent.md:314-320` (`citations: [S1 …]`, `warnings: []`); scenariusz 5 (`S7` → `UNKNOWN_CITATION`, `citations: []`, `needsHuman: true`); `StaticVectorIndex([])` i „Nie wiem.” → `needsHuman: true`, `["NO_RELEVANT_CONTEXT"]`; odpowiedź bez wyszukiwania → `warnings: []`; RF12 (dwa wyszukiwania w jednym `AIMessage` → `["S1","S21"]`, `warnings: []`); ten sam scenariusz 1 przez `streamSupportAgent` daje te same cytowania.

#### 8. API

**File**: `src/api/chat/dto.ts`, `src/api/chat/chat.service.ts`, `tests/unit/api/chat.test.ts`, `tests/unit/api/conversations.test.ts`

**Intent**: Klient dostaje sprawdzone cytowania w obu endpointach.

**Contract**: `ChatResponse { reply; needsHuman; citations: SourceRef[]; warnings: AnswerWarning[] }`. SSE `final` wysyła rozszerzony `FinalAnswer` bez zmian w `conversations.service.ts`. Testy API: odpowiedź z wyszukiwaniem ma `citations[0].id === "S1"` w obu endpointach; istniejące asercje dostają `citations: []`.

### Success Criteria:

#### Automated Verification:

- Testy z punktów 1–8 najpierw padają, potem przechodzą: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Po ingestion z fazy 2: `curl` do `POST /v1/chat` z pytaniem „Ile mam dni na zwrot?” zwraca `citations` z `sourceId: "zwroty.md"`
- `curl -N` do `/v1/conversations/c1/messages` z tym samym pytaniem: zdarzenie `final` ma te same `citations`

**Implementation Note**: commit `feat(agents): answer from the knowledge base with validated citations`.

---

## Phase 4: Gotowość i dokumentacja

### Overview

Bramka gotowości z manifestem wersji (11.4), README i wpisy decyzji w dokumentach planu.

### Changes Required:

#### 1. Gotowość

**File**: `src/retrieval/index-readiness.ts` (nowy), `src/errors/app-error.ts`, `src/composition.ts`, `src/api/health/health.controller.ts`, `tests/unit/retrieval/index-readiness.test.ts`, `tests/unit/api/health.test.ts`

**Intent**: Instancja z indeksem niepasującym do env nie przyjmuje ruchu.

**Contract**:
- `IndexReadiness = { ready: true } | { ready: false; reason: "missing" | "settings_mismatch" }`; `checkIndexReadiness(versions, expected: { indexVersion; embeddingModel; embeddingDimensions; chunkerId })`.
- `AppErrorCode += "INDEX_NOT_READY"` → 503.
- `Core += { indexVersions: IndexVersions | null }` (`null` bez puli); `CoreOverrides += { indexVersions? }`.
- `/v1/ready`: po `SELECT 1`, gdy `indexVersions` istnieje, `checkIndexReadiness` z env; brak gotowości → `AppError("INDEX_NOT_READY", "Index not ready")`, powód tylko w logu `warn`.
- Testy jednostkowe: `missing`, `settings_mismatch` (inny model, inny wymiar, inny chunker), `ready`; kontroler z fałszywym `indexVersions` → 503 bez powodu w treści.

#### 2. Test integracyjny gotowości

**File**: `tests/integration/ready.test.ts` (nowy)

**Intent**: RF15 z 11.4 na prawdziwej bazie.

**Contract**: rdzeń na bazie testowej bez manifestu → `/v1/ready` 503 `INDEX_NOT_READY`; po `record` z ustawieniami env → 200; `record` innej wersji niż `INDEX_VERSION` nie zmienia 503.

#### 3. README

**File**: `README.md`

**Intent**: Operator wie, jak przełączyć wersję indeksu.

**Contract**: sekcja „Wersje indeksu”: ingestion nowej wersji przy działającej starej (`npm run ingest -- --index-version v2`), sprawdzenie (evale od etapu 12; do tego czasu `curl` z pytaniem kontrolnym), zmiana `INDEX_VERSION` i restart, wycofanie przez powrót wartości, `npm run index-versions -- delete --version v1`. Zdanie o bazie z S-04: dane sprzed `002` wymagają `npm run index-versions -- record --version v1`, jeśli ustawienia env się zgadzają, albo ponownej ingestion.

#### 4. Dokumenty planu

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`, `docs/plan-implementacji/etap-03-retrieval-ingestion.md`, `docs/plan-implementacji/ustalenia.md`, `docs/PLAN-ALTERNATYWNY.md`, `context/foundation/roadmap.md`

**Intent**: Decyzje z planowania tej zmiany widoczne w specyfikacji projektu.

**Contract**:
- 11.4: notatka „Stan po S-05” — migracja `002_index_versions`, kolumna `vector` bez wymiaru, indeks częściowy na wersję, `INDEX_VERSION_PATTERN`, `EMBEDDING_DIMENSIONS` ≤ 2000; numery `002`/`003` dla 10.2 i 10.4 przesuwają się.
- 3.2: `deleteMissingSources`, `sourcesDeleted`, błąd pustego katalogu.
- `ustalenia.md`: nowe ustalenie o literałach wersji i wymiaru w SQL dla indeksu częściowego (sprawdzone `EXPLAIN` w teście integracyjnym); ustalenie 73 z adnotacją, że po `002` kolumna nie ma wymiaru.
- `PLAN-ALTERNATYWNY.md:106`: wybór „indeks częściowy”.
- `roadmap.md:239`: pytanie o wymiar przekreślone z rozstrzygnięciem z 2026-12-05.

### Success Criteria:

#### Automated Verification:

- Testy z punktów 1 i 2 najpierw padają, potem przechodzą: `npm test && npm run test:integration`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Aplikacja z `EMBEDDING_MODEL` innym niż w manifeście `v1`: `curl /v1/ready` daje `503` z `INDEX_NOT_READY`; po powrocie ustawień `200`
- `npm run index-versions -- delete --version v1` przy `INDEX_VERSION=v1` kończy się kodem 1

**Implementation Note**: commit `feat(retrieval): gate readiness on the index version manifest`.

---

## Testing Strategy

### Unit Tests:

- Retrieval i ingestion na `InMemoryVectorIndex` i `CountingEmbeddings` (faza 1), wspólny kontrakt portu.
- Narzędzie przez `runToolViaAgent`, formatowanie z escapingiem, offsety id źródeł.
- Walidacja cytowań i `turnSearchOutcome` na samych wiadomościach.
- Graf agenta z `fakeModel()` i `StaticVectorIndex`: cytowanie poprawne, nieznane, brak kontekstu, brak wyszukiwania, dwa wyszukiwania w jednym `AIMessage`, ścieżka strumienia.
- API: `citations` w `POST /v1/chat` i w SSE `final`.

### Integration Tests:

- Kontrakt `VectorIndex` na `PgVectorIndex`.
- Filtr tenanta przy HNSW z iterative scan.
- Dwie wersje o różnych wymiarach w jednej tabeli i `EXPLAIN` z indeksem wersji.
- Manifest: `record` idempotentny, konflikt ustawień, `list`, `remove` z indeksem.
- Migracja `002` na bazie z danymi po `001`.
- `/v1/ready`: 503 bez manifestu, 200 po `record`.

### Manual Testing Steps:

1. `npm run db:up && npm run db:setup`, potem `npm run ingest -- --dir tests/fixtures/kb --tenant demo` i drugi raz.
2. `npm run dev`, `curl` do `POST /v1/chat` z pytaniem o zwrot: `citations` z `zwroty.md`.
3. `curl -N` do strumienia z tym samym pytaniem: zdarzenie `final` z cytowaniami.
4. Zmiana `EMBEDDING_MODEL` i restart: `/v1/ready` daje `503`.

## Performance Considerations

- Wyszukiwanie: jedno `embedDocuments` na wszystkie zapytania multi-query i `k = topK * 2` na zapytanie; `hnsw.ef_search = 100` i `iterative_scan` tylko w transakcji `search`.
- `record` buduje HNSW bez `CONCURRENTLY` z `statement_timeout = 0`; dla bazy wiedzy szablonu to sekundy. Wersja dostaje ruch dopiero po zmianie `INDEX_VERSION`.

## Migration Notes

- Baza z S-04: `002_index_versions` usuwa globalny HNSW, zmienia typ kolumny i nadaje istniejącym wierszom `v1`. Do czasu `record` dla `v1` `/v1/ready` daje 503 (brak manifestu). README opisuje oba wyjścia: `index-versions record --version v1` albo ponowna ingestion.
- Wycofanie: powrót do poprzedniej `INDEX_VERSION`, dopóki stara wersja nie została usunięta.

## References

- Research: `context/changes/knowledge-base-answers/research.md`
- Wycinek: `context/foundation/roadmap.md:228-241`, etap 7: `docs/PLAN-ALTERNATYWNY.md:103-111`
- Zadania: `docs/plan-implementacji/etap-03-retrieval-ingestion.md`, `etap-04-postgres.md:68-123`, `etap-05-agent.md:56-118,247-338`, `etap-10-uzupelnienia-po-przegladzie.md:327-368`, `etap-11-uzupelnienia-ogloszenia.md:242-283,414-483,706-788`
- Wzorce: `src/adapters/pg-thread-lease.ts`, `tests/support/contracts/thread-lease.contract.ts`, `src/tools/get-ticket.tool.ts`, `scripts/db-setup.ts`
- pgvector FAQ i limity indeksu: https://github.com/pgvector/pgvector

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Retrieval i ingestion bez bazy

#### Automated

- [x] 1.1 Testy z punktów 4 i 8 najpierw padają, potem przechodzą: `npm test` — e311a4f
- [x] 1.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — e311a4f

### Phase 2: Indeks w Postgresie z wersjami

#### Automated

- [x] 2.1 Testy z punktów 2 i 6 oraz test env najpierw padają, potem przechodzą: `npm test && npm run test:integration` — 7a27b02
- [x] 2.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 7a27b02

#### Manual

- [x] 2.3 `npm run db:up && npm run db:setup` wypisuje `applied: ["002_index_versions"]` na bazie z S-04
- [x] 2.4 `npm run ingest -- --dir tests/fixtures/kb --tenant demo` daje `chunksInserted > 0`, drugi raz `chunksInserted: 0`
- [x] 2.5 `npm run index-versions -- list` pokazuje `v1` z liczbą fragmentów

### Phase 3: Narzędzie, cytowania i API

#### Automated

- [x] 3.1 Testy z punktów 1–8 najpierw padają, potem przechodzą: `npm test` — 061806b
- [x] 3.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 061806b

#### Manual

- [x] 3.3 Po ingestion z fazy 2: `curl` do `POST /v1/chat` z pytaniem „Ile mam dni na zwrot?” zwraca `citations` z `sourceId: "zwroty.md"`
- [x] 3.4 `curl -N` do `/v1/conversations/c1/messages` z tym samym pytaniem: zdarzenie `final` ma te same `citations`

### Phase 4: Gotowość i dokumentacja

#### Automated

- [x] 4.1 Testy z punktów 1 i 2 najpierw padają, potem przechodzą: `npm test && npm run test:integration` — 3d344ec
- [x] 4.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 3d344ec

#### Manual

- [x] 4.3 Aplikacja z `EMBEDDING_MODEL` innym niż w manifeście `v1`: `curl /v1/ready` daje `503` z `INDEX_NOT_READY`; po powrocie ustawień `200`
- [x] 4.4 `npm run index-versions -- delete --version v1` przy `INDEX_VERSION=v1` kończy się kodem 1

### Wynik sprawdzenia ręcznego (2026-12-05)

`.env` ma `EMBEDDING_MODEL=text-embedding-3-small` bez prefiksu dostawcy, co odrzuca walidacja już na `main`. Wszystkie kroki szły z `EMBEDDING_MODEL=openai:text-embedding-3-small` w środowisku; `.env` bez zmian.

- 2.3: `db:setup` → `{"applied":["001_app_tables","002_index_versions"]}`. Baza w wolumenie była pusta, więc objęło też `001`; migrację `002` na danych po `001` sprawdza `tests/integration/migrations.test.ts`.
- 2.4: pierwszy `ingest` → `chunksInserted: 2`, `textsEmbedded: 2`; drugi → `chunksInserted: 0`, `chunksSkipped: 2`, `textsEmbedded: 0`.
- 2.5: `index-versions list` → `v1`, `openai:text-embedding-3-small`, 1536, `recursive-800-120`, `chunks: 2`.
- 3.3: `POST /v1/chat` „Ile mam dni na zwrot?” → odpowiedź o 14 dniach, `citations: [{ id: "S1", sourceId: "zwroty.md", chunkId: "zwroty.md#986b10f5eb77", title: "Zwroty" }]`, `warnings: []`, `needsHuman: false`.
- 3.4: strumień `/v1/conversations/c4/messages` (z `x-user-roles: support:agent`; bez roli 403) → `tool_call`, `progress` (`retrieval`), `tool_result` (`ok: true`), `final` z tymi samymi `citations`, `done`.
- 4.3: start z `EMBEDDING_MODEL=openai:text-embedding-3-large` → `/v1/ready` 503 `INDEX_NOT_READY`, w logu `reason: "settings_mismatch"`; po powrocie ustawień 200 `{"status":"ready"}`.
- 4.4: `index-versions delete --version v1` przy `INDEX_VERSION=v1` → `Error: Refusing to delete the active INDEX_VERSION v1`, kod wyjścia 1.
