# Etap 4. Postgres

## Zadanie 4.1: Migracje, checkpointer, store

**Files:**
- Modify: `package.json` — devDependencies: `"@testcontainers/postgresql": "12.2.2"`
- Create: `src/memory/migrations.ts`, `src/memory/postgres.ts`, `scripts/db-setup.ts`
- Create: `tests/integration/support/postgres.ts`, `tests/integration/migrations.test.ts`, `tests/integration/checkpointer.test.ts`
- Modify: `src/composition.ts`, `tests/support/test-core.ts`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces:

```ts
interface Migration { id: string; up(options: { embeddingDimensions: number }): string }
const MIGRATIONS: readonly Migration[]; // ["001_app_tables"]
function runMigrations(pool: pg.Pool, options: { embeddingDimensions: number }): Promise<string[]>; // newly applied ids
function createPgPool(databaseUrl: string): pg.Pool; // max 10, application_name "langchain-agent-template", idleTimeoutMillis 30000
function createPostgresCheckpointer(pool: pg.Pool): PostgresSaver; // new PostgresSaver(pool)
function createPostgresStore(databaseUrl: string): PostgresStore; // PostgresStore.fromConnString(url, { ensureTables: false })
function setupDatabase(env: Pick<Env, "DATABASE_URL" | "EMBEDDING_DIMENSIONS">): Promise<{ applied: string[] }>;
// runMigrations + checkpointer.setup() + store.setup(), then closes everything
// tests/integration/support/postgres.ts
function startPostgres(): Promise<{ url: string; stop(): Promise<void> }>; // new PostgreSqlContainer("pgvector/pgvector:pg17")
// Core += persistence: { pool: pg.Pool | null; checkpointer: BaseCheckpointSaver; store: BaseStore }
// CoreOverrides += { checkpointer?: BaseCheckpointSaver; store?: BaseStore }
```

SQL migracji `001_app_tables`:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS kb_chunks (
  tenant_id text NOT NULL, source_id text NOT NULL, content_hash text NOT NULL,
  chunk_id text NOT NULL, title text NOT NULL, url text, content text NOT NULL,
  embedding vector({{EMBEDDING_DIMENSIONS}}) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, source_id, content_hash));
CREATE INDEX IF NOT EXISTS kb_chunks_embedding_hnsw ON kb_chunks USING hnsw (embedding vector_cosine_ops);
CREATE TABLE IF NOT EXISTS thread_leases (thread_id text PRIMARY KEY, owner text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  tenant_id text NOT NULL, key text NOT NULL, request_hash text NOT NULL,
  state text NOT NULL CHECK (state IN ('in_progress', 'completed')), status_code integer, response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant_id, key));
```

Szczegóły `runMigrations`:
- tworzy `schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
- działa w jednej transakcji z `SELECT pg_advisory_xact_lock(724501)`;
- wstawia wymiar wektora jako sprawdzoną liczbę całkowitą.

Domyślna trwałość w `createCore`, gdy nie ma nadpisań: `pool = createPgPool(env.DATABASE_URL)`, `checkpointer = createPostgresCheckpointer(pool)`, `store = createPostgresStore(env.DATABASE_URL)` i `await store.start()`. `close()` wywołuje `store.stop()`, a potem `pool.end()`, ale tylko dla zasobów utworzonych przez rdzeń. Nie wywołuj `checkpointer.end()`, bo zamyka tę samą pulę (ustalenie 17). `createTestCore` podaje `new MemorySaver()` i `new InMemoryStore()`.

- [ ] **Step 1:** `npm install`.
- [ ] **Step 2: Napisz testy integracyjne.**
  - `runMigrations` uruchomione dwa razy → za drugim razem `[]`.
  - Wymiar kolumny `embedding` równa się 1536: `SELECT atttypmod FROM pg_attribute WHERE attrelid = 'kb_chunks'::regclass AND attname = 'embedding'`.
  - Checkpointer:
    1. agent `createAgent({ model: fakeModel().respond(new AIMessage("a")), tools: [], checkpointer: saverA })` wykonuje jedną turę;
    2. nowa pula, nowy `PostgresSaver` i nowy agent → `agent.graph.getState(cfg)` ma 2 wiadomości;
    3. po `deleteThread(threadId)` stan jest pusty.
- [ ] **Step 3:** Run `npm run test:integration` → FAIL.
- [ ] **Step 4:** Zaimplementuj moduły, skrypt `db-setup.ts` (wypisuje zastosowane migracje) i domyślną trwałość w `createCore`.
- [ ] **Step 5:** Dodaj test jednostkowy: `createTestCore()` → `core.persistence.pool === null`. Zmień test `builds core without network calls` z zadania 1.3 tak, żeby podawał `checkpointer: new MemorySaver()` i `store: new InMemoryStore()` w nadpisaniach, bo `store.start()` łączy się z bazą.
- [ ] **Step 6: Dodaj do `.github/workflows/ci.yml` job `integration`** (`needs: check`, `npm ci`, `npm run test:integration`). Runner `ubuntu-latest` ma Dockera.
- [ ] **Step 7:** Run `npm test && npm run test:integration`. Ręcznie: `npm run db:up && npm run db:setup` → `applied: ["001_app_tables"]`, a drugi raz → `[]`.
- [ ] **Step 8: Commit** — `feat(memory): add Postgres migrations, checkpointer and store`

## Zadanie 4.2: Indeks pgvector, CLI ingestion, retriever w rdzeniu

**Files:**
- Create: `src/adapters/pg-vector-index.ts`, `scripts/ingest.ts`, `tests/integration/pg-vector-index.test.ts`
- Modify: `src/composition.ts`, `tests/support/test-core.ts`

**Interfaces:**
- Consumes: `VectorIndex`, `createRetriever`, `createMultiQueryTransform` (3.1), `ingestDocuments`, `loadMarkdownDir` (3.2), `createEmbeddings` (1.1).
- Produces:
  - `class PgVectorIndex implements VectorIndex { constructor(pool: pg.Pool) }`
  - `toVectorLiteral(v: readonly number[]): string`, np. `"[0.1,0.2]"`
  - `Core += { embeddings: EmbeddingsInterface; refundPolicy: RefundPolicy; retriever: Retriever; ports: Pick<CorePorts, "vectorIndex" | "tickets" | "audit" | "clock" | "preferences"> }`
  - `CoreOverrides += { embeddings?: EmbeddingsInterface; ports?: Partial<CorePorts> }`
  - (testy) `DEFAULT_KB_CHUNKS: ScoredChunk[]` — jeden fragment `{ chunkId: "zwroty.md#a1b2c3d4e5f6", sourceId: "zwroty.md", title: "Zwroty", text: "Masz 14 dni na zwrot towaru od dnia doręczenia.", similarity: 0.92 }`

`search` wykonuje się w jednej transakcji:

```sql
SET LOCAL hnsw.iterative_scan = relaxed_order;
SET LOCAL hnsw.ef_search = 100;
SELECT chunk_id, source_id, title, url, content, 1 - (embedding <=> $2::vector) AS similarity
FROM kb_chunks WHERE tenant_id = $1 ORDER BY embedding <=> $2::vector LIMIT $3;
```

Pozostałe operacje:
- `upsert`: wielowierszowy `INSERT … ON CONFLICT DO NOTHING RETURNING 1`;
- `deleteStale`: `DELETE … WHERE tenant_id = $1 AND source_id = $2 AND NOT (content_hash = ANY($3::text[]))`.

Domyślne porty w `createCore`:
- `vectorIndex: new PgVectorIndex(pool)`;
- `tickets: new InMemoryTicketRepository(seedTickets("demo"))`, z ostrzeżeniem w logu „demo ticket repository”;
- `audit: new LoggerAuditLog(logger)`;
- `clock: new SystemClock()`;
- `preferences: new StorePreferencesRepository(store)`.

Pozostałe elementy rdzenia:
- `refundPolicy` z env;
- `retriever = createRetriever({ vectorIndex, embeddings, transform: createMultiQueryTransform(models.utility, { variants: 2 }), minScore: env.RETRIEVAL_MIN_SCORE, topK: env.RETRIEVAL_TOP_K, tracingClient })`.

Domyślne nadpisania w `createTestCore`:
- `StaticVectorIndex(DEFAULT_KB_CHUNKS)`, `CountingEmbeddings`;
- `InMemoryTicketRepository(seedTickets("t1"))`, `RecordingAuditLog`, `FixedClock(new Date("2026-01-01T10:00:00Z"))`;
- `utility: fakeModel().structuredResponse({ queries: [] })`.

CLI: `npm run ingest -- --dir <ścieżka> --tenant <id>`. Używa `node:util` `parseArgs` i `assertIdSegment("tenant", …)`, wypisuje `IngestReport` jako JSON i zamyka rdzeń.

- [ ] **Step 1: Napisz testy integracyjne.**
  - Kolejność wyników według podobieństwa.
  - `upsert` tego samego fragmentu dwa razy → za drugim razem 0.
  - `deleteStale` usuwa tylko brakujące hashe.
  - Filtr tenanta przy HNSW: 200 fragmentów tenanta A i 3 tenanta B, wyszukiwanie B z `k: 3` → 3 wyniki. Ten test sprawdza iterative scan.
  - `setupDatabase` z `EMBEDDING_DIMENSIONS` innym niż wymiar kolumny `kb_chunks.embedding` (`atttypmod`) kończy się błędem z oboma wymiarami (ustalenie 73, przegląd S-04 F7).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj adapter, CLI i rozszerzenie rdzenia.
- [ ] **Step 4:** Run `npm test && npm run test:integration` → PASS. Ręcznie: `npm run ingest -- --dir tests/fixtures/kb --tenant demo` → `chunksInserted > 0`, drugi raz → `0`.
- [ ] **Step 5: Commit** — `feat(retrieval): add pgvector index, ingest CLI and core retriever`

## Zadanie 4.3: Lease wątku i idempotencja

**Files:**
- Create: `src/ports/thread-lease.ts`, `src/ports/idempotency-store.ts`
- Create: `src/adapters/pg-thread-lease.ts`, `src/adapters/pg-idempotency-store.ts`
- Create: `tests/fakes/in-memory-thread-lease.ts`, `tests/fakes/in-memory-idempotency-store.ts`
- Create: `tests/support/contracts/thread-lease.contract.ts`, `tests/support/contracts/idempotency-store.contract.ts`
- Create: `tests/unit/adapters/fakes-contract.test.ts`, `tests/integration/pg-lease-idempotency.test.ts`
- Modify: `src/composition.ts`, `tests/support/test-core.ts`

**Interfaces:**
- Produces:

```ts
interface LeaseHandle { release(): Promise<void> }
interface ThreadLease { acquire(threadId: string, ttlMs: number): Promise<LeaseHandle | null> }
type IdempotencyBegin =
  | { kind: "new" } | { kind: "in_progress" } | { kind: "mismatch" }
  | { kind: "completed"; statusCode: number; response: unknown };
interface IdempotencyStore {
  begin(tenantId: string, key: string, requestHash: string): Promise<IdempotencyBegin>;
  complete(tenantId: string, key: string, statusCode: number, response: unknown): Promise<void>;
  abandon(tenantId: string, key: string): Promise<void>; // deletes only in_progress
}
const IDEMPOTENCY_TTL_MS = 86_400_000;
function describeThreadLeaseContract(name: string, factory: () => Promise<ThreadLease>): void;
function describeIdempotencyContract(name: string, factory: () => Promise<IdempotencyStore>): void;
// CorePorts += { threadLease: ThreadLease; idempotency: IdempotencyStore }
```

SQL dla lease. `acquire`:

```sql
INSERT INTO thread_leases (thread_id, owner, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3 / 1000.0))
ON CONFLICT (thread_id) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
WHERE thread_leases.expires_at < now()
RETURNING owner;
```

`owner` to `randomUUID()`. `release` wykonuje `DELETE … WHERE thread_id = $1 AND owner = $2`. Idempotencja w `begin`:
1. Usuń wpis starszy niż TTL.
2. `INSERT … ON CONFLICT DO NOTHING RETURNING key` → `new`.
3. Jeśli nic nie wstawiono, odczytaj wpis: inny `request_hash` → `mismatch`, w przeciwnym razie `in_progress` albo `completed`.

- [ ] **Step 1: Napisz testy kontraktowe**, uruchamiane na obu implementacjach.

  Lease:
  - drugi `acquire` → `null`;
  - po `release` → `acquire` się udaje;
  - po wygaśnięciu (`ttlMs: 50`, odczekaj 80 ms) → `acquire` się udaje;
  - `release` starego uchwytu nie zwalnia lease nowego właściciela.

  Idempotencja:
  - `new`, potem `in_progress`;
  - po `complete(…, 200, { a: 1 })` → `{ kind: "completed", statusCode: 200, response: { a: 1 } }`;
  - inny hash → `mismatch`;
  - po `abandon` → `new`.
- [ ] **Step 2:** Run `npm test && npm run test:integration` → FAIL.
- [ ] **Step 3:** Zaimplementuj adaptery Postgres i fałszywki. W `createCore` domyślnie Postgres, w `createTestCore` fałszywki.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(adapters): add thread leases and idempotency store`
