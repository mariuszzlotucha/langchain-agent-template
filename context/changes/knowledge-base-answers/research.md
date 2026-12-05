---
date: 2026-12-05T19:58:49+01:00
researcher: Claude (Opus 5.5)
git_commit: cd7e1e39e8ef259e6f3e4b2ea581ddd05a611dfe
branch: knowledge-base-answers
repository: langchain-agent-template
topic: "Jak dodać odpowiedzi z bazy wiedzy z cytowanym źródłem (PgVectorIndex, ingestion, validateCitations, wersja indeksu i manifest w /v1/ready, fragmenty owinięte jako dane), skoro S-04 dał Postgresa z kb_chunks, a wersja indeksu o innym wymiarze wektora jest nierozstrzygnięta?"
tags: [research, retrieval, ingestion, pgvector, citations, index-version, readiness, prompt-injection, s-05]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (Opus 5.5)
---

# Research: odpowiedzi z bazy wiedzy z cytowanym źródłem (S-05)

**Date**: 2026-12-05T19:58:49+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: cd7e1e39e8ef259e6f3e4b2ea581ddd05a611dfe
**Branch**: knowledge-base-answers
**Repository**: langchain-agent-template

## Research Question

Jak dodać odpowiedzi z bazy wiedzy z cytowanym źródłem (`PgVectorIndex`, ingestion, `validateCitations`, wersja indeksu i manifest w `/v1/ready`, fragmenty owinięte jako dane), skoro S-04 dał Postgresa z `kb_chunks`, a wersja indeksu o innym wymiarze wektora jest nierozstrzygnięta?

## Summary

Zakres S-05 wyznaczają `context/foundation/roadmap.md:228-241` i `docs/PLAN-ALTERNATYWNY.md:103-111`. Składa się z ośmiu zadań głównego planu: 3.1 (retrieval), 3.2 (ingestion, ADR 0003), 4.2 (`PgVectorIndex`, CLI, retriever w rdzeniu), z 5.2 tylko `search_knowledge_base`, z 5.4 tylko cytowania, 10.6 (ostrzeżenia, brak kontekstu), 11.2 (unikalne id źródeł w turze), 11.4 (wersje indeksu, manifest, `/v1/ready`) i z 11.8 tylko „dokumenty jako dane” (canary zostaje w M-2).

Stan kodu na `cd7e1e3`:

- Gotowe szwy: tabela `kb_chunks` z HNSW (`src/memory/migrations.ts:20-39`), `Core.embeddings` (`src/composition.ts:80`, `:248`), zmienne `RETRIEVAL_TOP_K` i `RETRIEVAL_MIN_SCORE`, których nic jeszcze nie czyta (`src/config/env.ts:100-101`), pole `citations` w schemacie odpowiedzi „Kept for S-05” (`src/agents/support/support.schema.ts:13-14`), `/v1/ready` z `SELECT 1` (`src/api/health/health.controller.ts:23-36`).
- Brakuje wszystkiego z retrievalu: porty `VectorIndex`/`Retriever`/`IndexVersions`, `src/retrieval/*`, `src/ingestion/*`, `scripts/ingest.ts`, fałszywki w `tests/fakes/`, fikstury `tests/fixtures/kb/*.md`, kolumna `index_version` i tabela manifestu, kod `INDEX_NOT_READY`, `FinalAnswer.citations`.

Pytanie o wymiar: plan (11.4, `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:445-455`) trzyma wszystkie wersje w jednej tabeli z kolumną `vector(N)` o wymiarze ustalonym w migracji 001. Wersja o innym wymiarze się w niej nie zmieści. pgvector daje dwie drogi bez przestoju: tabela na wersję albo kolumna `vector` bez wymiaru z indeksem częściowym HNSW na wyrażeniu z rzutowaniem, osobnym dla każdej wersji (FAQ pgvector). Rekomendacja w sekcji „Wymiar wektora a wersja indeksu”: indeks częściowy na wyrażeniu, bo zachowuje kształt 11.4 (jedna tabela, kolumna `index_version`, stały SQL). To wybór do potwierdzenia w planie, z wpisem `T<n>` w `docs/TO-BE-DISCUSSED.md`.

## Detailed Findings

### 1. Zakres i kolejność zadań

- `roadmap.md:228-241`: outcome, prerekwizyty (S-04, pliki Markdown), zakres dodatkowy (11.4, część 11.8, 5.4, 10.6, 11.2) i otwarte pytanie o wymiar (`:239`).
- `PLAN-ALTERNATYWNY.md:103-111`: wylicza 3.2, 4.2, 11.4, 3.1, 5.2, część 11.8, 5.4, 10.6, 11.2. Sprawdzenie ręczne (`:111`): pytanie do bazy wiedzy → odpowiedź z id źródła; zmiana `EMBEDDING_MODEL` bez ponownej indeksacji → `/v1/ready` 503. Zdanie `:106` stawia wybór „własna tabela albo indeks częściowy”.
- Zadania nadpisują się w tej kolejności: etap 11 wygrywa z wcześniejszymi (`etap-11-uzupelnienia-ogloszenia.md:14`). Skutki dla S-05:
  - format wyniku narzędzia z 5.2 (`etap-05-agent.md:96-100`, nagłówek „Fragmenty bazy wiedzy…”) zastępuje `formatDocumentsForModel` z 11.8, więc test 5.2 (`etap-05-agent.md:107`) trzeba od razu napisać w wersji 11.8 (`etap-11…md:784`);
  - regex cytowań `^S\d{1,2}$` (`support.schema.ts:13`, `etap-05-agent.md:264`) zmienia się na `^S\d{1,3}$` (11.2);
  - klucz `kb_chunks` z 3.2 i ADR 0003 (`(tenant_id, source_id, content_hash)`, `etap-03…md:130`) zmienia 11.4 na `(tenant_id, index_version, source_id, content_hash)` (`etap-11…md:450`). ADR 0003 pisany w S-05 powinien od razu opisać klucz z wersją.

### 2. Retrieval (3.1) i port indeksu

- Interfejsy: `etap-03-retrieval-ingestion.md:14-32`. `VectorIndex` ma `search`, `existingHashes`, `upsert`, `deleteStale`; `Retriever.retrieve(query, { tenantId })` zwraca `{status:"ok"; chunks}` albo `{status:"no_relevant_context"; chunks:[]}`.
- Zasady `:35-47`: RRF z `k=60`, bramka jakości `minScore`/`maxChunks`, multi-query (każdy błąd modelu → `[query]`), jedno `embedDocuments` na wszystkie zapytania, `k = topK*2`, całość w `traceable(..., { run_type: "retriever" })` bez treści fragmentów.
- Wersja indeksu jest stanem adaptera (`PgVectorIndex(pool, { indexVersion })`), a nie parametrem portu; fałszywki zostają jednowersyjne (`etap-11…md:458`).
- Własny port zamiast `VectorStore` z `@langchain/core/vectorstores`: klasa abstrakcyjna wymaga `Serializable`, `_vectorstoreType`, `addVectors`, `addDocuments` (`node_modules/@langchain/core/dist/vectorstores.d.ts:422-488`) i nie zna wersji ani wymiaru. Plan i tak definiuje własny `VectorIndex`.
- `langchain` 1.6.10 nie ma `createRetrieverTool`; `dist/tools/index.d.ts` eksportuje `tool` i typy. Narzędzie buduje się przez `tool()` ze schematem Zod.

### 3. Ingestion (3.2)

- Interfejsy `etap-03…md:100-108`: `loadMarkdownDir` (pliki `*.md` do 1 MiB, `sourceId` = ścieżka POSIX, `title` = pierwszy nagłówek `# `), `splitDocument` (`RecursiveCharacterTextSplitter`, 800/120, `chunkId = ${sourceId}#${sha256.slice(0,12)}`), `ingestDocuments` → `IngestReport`.
- Algorytm `:111-116`: podział → `existingHashes` → osadzenie tylko nowych → `upsert` → `deleteStale`.
- `@langchain/textsplitters` 1.0.2 jest w Tech Stack planu (`docs/plan-implementacji/README.md:9`) i w kroku 3.2 (`etap-03…md:90`), ale nie ma go w `package.json` ani w `node_modules`. Dodanie tej wersji realizuje plan, a nie go zmienia. `langchain` 1.6.10 nie ma żadnego splittera w `dist/`.
- Luka z audytu (`docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md:757`): algorytm iteruje tylko po bieżących plikach, więc fragmenty skasowanego pliku zostają w indeksie. Audyt proponuje `sourcesDeleted` w `IngestReport`. Plan 3.2 tego nie ma, a `TO-BE-DISCUSSED.md` i `REJECTED.md` nie mają wpisu.
- ADR 0003: plan uzasadnia go ustaleniem 14, ale `docs/plan-implementacji/ustalenia.md:20` mówi, że powód z `@langchain/classic` przestał obowiązywać przy core 1.5.2. Zostaje powód „ciężkie `@langchain/community`” (`etap-03…md:129`).

### 4. `PgVectorIndex`, CLI i rdzeń (4.2)

- SQL `search` w transakcji: `SET LOCAL hnsw.iterative_scan = relaxed_order; SET LOCAL hnsw.ef_search = 100;` i `ORDER BY embedding <=> $2::vector` z `WHERE tenant_id = $1` (`etap-04-postgres.md:86-89`). `upsert`: `INSERT … ON CONFLICT DO NOTHING RETURNING 1`; `deleteStale`: `NOT (content_hash = ANY($3::text[]))`.
- Wektor jako parametr: `pg` zamienia tablicę JS na literał tablicy Postgresa `{…}` (`node_modules/pg/lib/utils.js:23-45`), a `vector` wymaga `[…]`. Stąd `toVectorLiteral(v)` z planu (`etap-04…md:77`), np. `JSON.stringify` i `$n::vector`. Pakietu npm `pgvector` nie ma i plan go nie wymaga.
- Testy integracyjne `etap-04…md:115-119`, w tym filtr tenanta przy HNSW (200 fragmentów A, 3 fragmenty B, `k=3` → 3 wyniki) i kontrola `atttypmod` z ustalenia 73. Kontroli `atttypmod` w kodzie nie ma (grep `atttypmod` w `src/`: brak).
- Rdzeń: `createCore` buduje `supportAgent` przed `createPersistence` (`src/composition.ts:270-271`), więc agent z retrieverem zależnym od puli wymaga przestawienia kolejności. `CoreOverrides` ma porty płaskie (`:98-111`), bez `ports?: Partial<CorePorts>` z planu 4.2.
- `PERSISTENCE=memory` (`composition.ts:185-197`): pula to `null`, a plan nie mówi, jaki indeks dostaje ten tryb. `InMemoryVectorIndex` jest w planie tylko w `tests/fakes/`, a kod produkcyjny nie importuje z `tests/` (`tests/support/import-graph.ts:15-38`). Do decyzji w planie: produkcyjny adapter w pamięci w `src/adapters/` albo pusty indeks z narzędziem zwracającym `NO_RELEVANT_CONTEXT`.
- CLI `npm run ingest -- --dir --tenant` (`etap-04…md:112`) obok `scripts/db-setup.ts`, w tym samym szkielecie `main()`. `assertIdSegment` istnieje, ale nie jest eksportowany (`src/memory/thread-id.ts:8`).

### 5. Narzędzie `search_knowledge_base` i dokumenty jako dane (5.2, 11.2, 11.8)

- Wzorzec narzędzia: `src/tools/get-ticket.tool.ts:11-35` (`tool(async (args, runtime) => …)`, kontekst przez `ToolContextSchema.parse(runtime.context)`). `TOOL_NAMES` zna tylko `getTicket` (`src/tools/tool-names.ts:2`). `createSupportTools` zwraca `[createGetTicketTool(deps)]` (`src/agents/support/support.tools.ts:6-8`).
- 5.2 (`etap-05-agent.md:56-118`): `responseFormat: "content_and_artifact"`, `artifact.sources: SourceRef[]`, `runtime.writer?.({ type: "progress", stage: "retrieval" })`, brak wyników → `NO_RELEVANT_CONTEXT` i `{ sources: [] }`.
- 11.2 (`etap-11…md:242-283`): `sourceIdOffset(messages, toolCallId)` = indeks wywołania × 20, `SOURCE_IDS_PER_CALL = 20`, numeracja z `runtime.state.messages` i `runtime.toolCallId`. Test RF12: dwa wyszukiwania w jednym `AIMessage` → klucze `["S1","S21"]`.
- 11.8, część S-05 (`etap-11…md:706-788`): `src/tools/format-documents.ts` z `escapeDocumentText`, `escapeDocumentAttribute`, `DOCUMENTS_PREAMBLE`, `formatDocumentsForModel` (bloki `<document id="S1" title="…">`). Ograniczenie globalne `etap-11…md:81`: fragmenty formatuje tylko ta funkcja. `SUPPORT_BASE_PROMPT` mówi, że `<document>` to dane.
- Odłożone z 11.8 do M-2 (`context/foundation/roadmap-m2-draft.md:38`): canary, `PROMPT_LEAK`, metryka `prompt_leak_total`, evaluator, `PROMPTS.support` v2.
- Middleware: żadne z obecnych (`src/middleware/stack.ts:108-113`, `tool-error-sanitizer.ts:16-47`) nie przetwarza treści udanych wyników narzędzi. Owijanie robi samo narzędzie, jak w planie.

### 6. Cytowania (5.4, 10.6)

- Plan: `collectTurnSources(messages): Map<string, SourceRef>` (ToolMessage'e wyszukiwania po ostatniej `HumanMessage`), `validateCitations(answer, sources)`, `FinalAnswer { answer, citations: SourceRef[], needsHuman, warnings }`, ostrzeżenia `UNKNOWN_CITATION` i `MISSING_CITATIONS` (`etap-05-agent.md:287-300`), plus `NO_RELEVANT_CONTEXT` i `turnSearchOutcome` z 10.6 (`etap-10-uzupelnienia-po-przegladzie.md:327-368`). Zasady 10.6 (`:344-346`): nieznane lub brakujące cytowania → `needsHuman: true`; `no_context` bez cytowań → `needsHuman: true` i `NO_RELEVANT_CONTEXT`.
- Kod dziś: `finalizeSupportAnswer` bierze `structuredResponse` i ignoruje `citations` (`src/agents/support/finalize.ts:20-34`); `AnswerWarning` ma tylko `NO_STRUCTURED_RESPONSE` (`:4`); prompt każe zostawić `citations` puste (`src/agents/support/support.prompt.ts:10`).
- Ścieżka strumienia: `src/agents/support/stream.ts:67-69` zbiera wiadomości tylko z `updates.model_request`. ToolMessage'e z węzła `tools` nie trafiają do listy, więc `collectTurnSources` w strumieniu wymaga zbierania też `updates.tools`. Ścieżka `ask.ts:85` dostaje pełny stan.
- Kontrakt API: `ChatResponse { reply, needsHuman }` (`src/api/chat/dto.ts:9-12`) nie ma cytowań; zdarzenie SSE `final` wysyła `FinalAnswer` 1:1 (`src/api/conversations/conversations.service.ts:92`). Plan nie opisuje, czy i w jakim kształcie `citations` idą do klienta czatu. Outcome z `roadmap.md:230` („dostaje odpowiedź z identyfikatorem cytowanego źródła”) wymaga, żeby szły.
- Z 5.4 do S-06 zostają: `approvals.ts`, `request_refund`, `refundWorkflow`, scenariusze 2, 3, 4, 6, ADR 0004. Komunikat commita 5.4 mówi o HITL, więc S-05 potrzebuje własnego.

### 7. Wersja indeksu, manifest i `/v1/ready` (11.4)

- Interfejsy `etap-11…md:427-442`: `CHUNKER_ID = "recursive-800-120"`, `IndexManifest`, `IndexVersions` (`record` z `VALIDATION_FAILED` przy innych ustawieniach, `get`, `list`, `remove`), `checkIndexReadiness` z `missing` i `settings_mismatch`, `Core.indexVersions: IndexVersions | null`, `AppErrorCode += "INDEX_NOT_READY"` (503), `INDEX_VERSION` (`ID_SEGMENT`, domyślnie `v1`, `etap-11…md:57`).
- Migracja `004_index_versions` (`etap-11…md:448-455`): kolumna `index_version`, nowy PK, tabela `kb_index_versions`. Numer 004 zakłada istnienie `002_audit_events` (S-06) i `003_rate_limits` (S-10) (`etap-11…md:471`). W kodzie jest tylko `001` (`migrations.ts:41`), a `tests/integration/migrations.test.ts:80` oczekuje `applied: ["001_app_tables"]`.
- `/v1/ready` dziś (`health.controller.ts:23-36`): `SELECT 1` tylko przy puli; błąd → `UPSTREAM_UNAVAILABLE` → 503 (`src/errors/app-error.ts:39`). Testy `tests/unit/api/health.test.ts:23-58`. Przy `PERSISTENCE=memory` `indexVersions` ma być `null`, więc tryb pamięciowy zawsze zwraca ready.
- CLI `index-versions` (`list`, `record`, `delete` z odmową usunięcia aktywnej wersji) i sekcja README „Wersje indeksu” (`etap-11…md:462-470`). Krok README „evale z `INDEX_VERSION=<nowa>`” zakłada `npm run evals`, którego jeszcze nie ma (etap 12, M-2).

### 8. Wymiar wektora a wersja indeksu

Fakty:

- Migracja 001 utrwala `EMBEDDING_DIMENSIONS` w typie `vector(N)` i tworzy jeden HNSW na całej kolumnie (`migrations.ts:26-31`). Ustalenie 73 (`ustalenia.md:50`): późniejsza zmiana zmiennej nic nie robi, a HNSW na `vector` przyjmuje najwyżej 2000 wymiarów, podczas gdy env dopuszcza do 3072 (`src/config/env.ts:77`).
- 11.4 dodaje `index_version` do tej samej tabeli i zapisuje `embedding_dimensions` w manifeście, ale kolumna zostaje `vector(N)`. Wersja o innym wymiarze nie zmieści się w tabeli (wniosek z `etap-11…md:448-455` i `migrations.ts:30`). Audyt to potwierdza (`docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md:756`).
- pgvector (README, https://github.com/pgvector/pgvector, FAQ „Can I store vectors with different dimensions in the same column?”): kolumna typu `vector` bez wymiaru przyjmuje różne wymiary, a indeks buduje się na wyrażeniu z rzutowaniem i z predykatem, np. `CREATE INDEX ON embeddings USING hnsw ((embedding::vector(3)) vector_l2_ops) WHERE (model_id = 123);`. Limity indeksu: `vector` do 2000 wymiarów, `halfvec` do 4000. Sekcja „Filtering”: przy kilku wartościach filtra zalecane indeksy częściowe.

Opcje:

| Opcja | Jak | Plusy | Minusy |
|---|---|---|---|
| A. Tabela na wersję | `kb_chunks_<wersja>` z `vector(n)` i własnym HNSW | Baza pilnuje wymiaru; zapytania bez rzutowań; stara wersja znika przez `DROP TABLE` | Nazwa tabeli z manifestu w SQL (biała lista, `quote_ident`); DDL przy każdej wersji; odchodzi od kształtu 11.4 (kolumna `index_version`, jeden `PgVectorIndex` SQL) |
| B. Jedna tabela, `vector` bez wymiaru, indeks częściowy na wersję | `ALTER COLUMN embedding TYPE vector`, usunięcie globalnego HNSW, `CREATE INDEX … USING hnsw ((embedding::vector(<dims>)) vector_cosine_ops) WHERE index_version = '<v>'` przy zapisie manifestu | Zostaje kształt 11.4 (kolumna `index_version`, PK z wersją, `kb_index_versions`); wiele wersji naraz; wzorzec z FAQ pgvector | Zapytanie musi powtórzyć rzutowanie i predykat, inaczej skan sekwencyjny; wymiar w tekście SQL (liczba sprawdzona jak w `vectorDimensions`, `migrations.ts:12-17`); baza nie pilnuje wymiaru bez `CHECK (vector_dims(embedding) = …)` albo kontroli w adapterze; usunięcie wersji to `DELETE` plus `DROP INDEX` |
| C. Stały `vector(N)` (stan planu) | Bez zmian w 11.4 | Najprostsze | Zmiana wymiaru wymaga migracji tabeli i przestoju; nowa wersja „obok” działa tylko przy tym samym wymiarze |

Rekomendacja: B. Spełnia wymaganie z `PLAN-ALTERNATYWNY.md:44` i `:106` („nowa wersja o innym wymiarze dostaje własną tabelę albo indeks częściowy”) i zostawia resztę 11.4 bez zmian. Konsekwencje do zapisania w planie:

- migracja S-05 zmienia typ kolumny na `vector` i usuwa `kb_chunks_embedding_hnsw`, a indeks dla wersji tworzy `IndexVersions.record` (CLI `ingest` i `index-versions record`), nie API;
- `PgVectorIndex` bierze wymiar z manifestu (albo z env po `checkIndexReadiness`) i wstawia go do rzutowania jako sprawdzoną liczbę całkowitą;
- wymiar powyżej 2000: rzutowanie na `halfvec(<dims>)` z `halfvec_cosine_ops` albo zawężenie env do 2000. To osobny wybór; `.env.example` podaje 1536;
- kontrola `atttypmod` z 4.2 i ustalenia 73 traci sens przy kolumnie bez wymiaru. Jej rolę przejmuje `checkIndexReadiness` (`settings_mismatch`) i kontrola wymiaru wektora przy `upsert`;
- `remove` wersji dokłada `DROP INDEX`.

Wybór między A, B i C zależy od zespołu (owner w `roadmap.md:239`), więc wymaga wpisu `T<n>` w `docs/TO-BE-DISCUSSED.md` według zasad z `CLAUDE.md`, albo decyzji w planie zmiany.

### 9. Testy i fałszywki

- `@langchain/core/testing` nie eksportuje fałszywych embeddingów (`node_modules/@langchain/core/dist/testing/index.d.ts`). `@langchain/core/utils/testing` ma `FakeEmbeddings` (stały wektor 4-wymiarowy) i `SyntheticEmbeddings` (`dist/utils/testing/embeddings.d.ts:16,38`), ale ten sam moduł eksportuje zakazane w `CLAUDE.md` `FakeListChatModel` i `FakeChatModel`, a `SyntheticEmbeddings` liczy wektor tylko z liter a-z. Plan przewiduje własne `tests/fakes/counting-embeddings.ts` (8 wymiarów z sha256) i `static-vector-index.ts` (`etap-03…md:31-32`). Test integracyjny z `vector(1536)` potrzebuje fałszywki o wymiarze z env albo — przy opcji B — dowolnym.
- `tests/support/test-env.ts:4-17`: `PERSISTENCE=memory`, `EMBEDDING_DIMENSIONS=1536`. Testcontainers z obrazem `pgvector/pgvector:pg17` (`tests/integration/support/postgres.ts:6`), osobna baza na plik (`:23-35`). Plan wymienia `tests/support/test-core.ts`, którego nie ma.
- Brak fikstur Markdown: `tests/fixtures/` i `evals/datasets/` są puste. Plan: `tests/fixtures/kb/zwroty.md` i `dostawa.md` (`etap-03…md:92`).

## Code References

- `src/memory/migrations.ts:12-17` — `vectorDimensions`, sprawdzenie liczby przed wstawieniem do SQL
- `src/memory/migrations.ts:20-39` — migracja `001_app_tables` z `kb_chunks`, `vector(N)` i HNSW
- `src/memory/postgres.ts:79-99` — `setupDatabase`: migracje, checkpointer, store
- `src/memory/thread-id.ts:8` — `assertIdSegment`, nieeksportowany
- `src/composition.ts:76-111` — `Core` i `CoreOverrides`
- `src/composition.ts:180-240` — `createPersistence` (memory/postgres)
- `src/composition.ts:253-271` — budowa agenta przed persystencją
- `src/config/env.ts:76-77,100-101` — embeddingi i `RETRIEVAL_*`
- `src/models/create-embeddings.ts:11-29` — `createEmbeddings`
- `src/api/health/health.controller.ts:23-36` — `/v1/ready`
- `src/agents/support/support.schema.ts:11-18` — `SupportAnswerSchema` z `citations`
- `src/agents/support/support.prompt.ts:10` — „Leave citations as an empty list.”
- `src/agents/support/finalize.ts:4-34` — `FinalAnswer`, `AnswerWarning`, `finalizeSupportAnswer`
- `src/agents/support/stream.ts:49-78` — zbieranie wiadomości w strumieniu
- `src/agents/support/support.tools.ts:6-8` — `createSupportTools`
- `src/tools/get-ticket.tool.ts:11-35` — wzorzec narzędzia
- `src/api/chat/dto.ts:9-12` — `ChatResponse` bez cytowań
- `tests/integration/migrations.test.ts:45-52,80` — `atttypmod` i lista `applied`
- `tests/support/import-graph.ts:15-38` — reguły granic
- `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:445-472` — SQL i zasady 11.4

## Architecture Insights

- Retrieval jest kodem LangChain w `src/retrieval/` i `src/tools/`; porty w `src/ports/`, adapter pg w `src/adapters/`; Nest tylko w `src/api/` (`PLAN-ALTERNATYWNY.md:13`, `CLAUDE.md`).
- Adaptery pg mają `constructor(pool: pg.Pool)` i surowy SQL z parametrami (`src/adapters/pg-thread-lease.ts:6-34`); kontrakty portów w `tests/support/contracts/*.contract.ts` uruchamiane dla wersji w pamięci i pg (`tests/integration/pg-lease-idempotency.test.ts:29-30`). `VectorIndex` może dostać ten sam wzorzec.
- DDL jak dotąd wykonuje tylko `runMigrations` w transakcji z advisory lockiem (`migrations.ts:48-81`). Opcja B dodaje DDL poza migracjami (indeks na wersję), więc plan musi ustalić, kto go wykonuje i pod jakim lockiem.

## Historical Context (from prior changes)

- `context/archive/2026-12-05-persistent-conversation-memory/plan-brief.md:23` — pełna migracja z `kb_chunks` i HNSW weszła w S-04, żeby od razu sprawdzić wymiar wektora.
- `context/archive/2026-12-05-persistent-conversation-memory/plan.md:66` i `plan-brief.md:49` — `PgVectorIndex`, ingestion i konsument `PostgresStore` odłożone do S-05.
- `context/archive/2026-12-05-persistent-conversation-memory/research.md:142,157` — `/v1/ready` z `SELECT 1` w S-04; wersja indeksu w `/v1/ready` to 11.4 w S-05.
- `roadmap.md:301` — model embeddingów i wymiar rozstrzygnięte 2026-12-03 (F-02): bez wartości domyślnej, `.env.example` podaje `openai:text-embedding-3-small` i 1536.

## Related Research

- `context/archive/2026-12-05-persistent-conversation-memory/research.md` — Postgres, migracje, testy integracyjne.

## Open Questions

1. **Wymiar wektora w wersji indeksu** (A, B albo C; rekomendacja B) i zachowanie powyżej 2000 wymiarów (`halfvec` albo limit env). Owner: team (`roadmap.md:239`). Wpis `T<n>` albo decyzja w planie.
2. **Numer migracji**: kolejny wolny (`002_…`) czy zarezerwowany `004_index_versions` z planu, skoro 002 i 003 należą do S-06 i S-10.
3. **Indeks przy `PERSISTENCE=memory`**: produkcyjny adapter w pamięci w `src/adapters/` czy pusty indeks z `NO_RELEVANT_CONTEXT`.
4. **Kontrakt API cytowań**: pole `citations: SourceRef[]` w `ChatResponse` i w SSE `final`; plan go nie opisuje.
5. **Usunięty plik źródłowy** (`sourcesDeleted`, audyt 7.2, 7.3): dopisać do 3.2 w S-05 czy odrzucić w `REJECTED.md`.
6. **Komunikaty commitów**: 5.4 ma komunikat o HITL (S-06); S-05 potrzebuje własnego.
