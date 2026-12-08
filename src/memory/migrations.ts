import type pg from "pg";
import { withTransaction } from "./pg-transaction.js";

/** One schema change. `up` returns the SQL; `runMigrations` runs it once per database. */
export interface Migration {
  id: string;
  up(options: { embeddingDimensions: number }): string;
}

/** Key of the advisory lock that serializes `runMigrations` across processes. */
export const MIGRATION_LOCK_KEY = 724501;

/** The vector dimension goes into the SQL text, so only a checked positive integer gets there. */
export function vectorDimensions(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`embeddingDimensions must be a positive integer, got ${value}`);
  }
  return value;
}

/** Application tables of stage 4 (task 4.1). `kb_chunks` waits for its first user in S-05. */
const appTables: Migration = {
  id: "001_app_tables",
  up({ embeddingDimensions }) {
    const dimensions = vectorDimensions(embeddingDimensions);
    return `
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS kb_chunks (
  tenant_id text NOT NULL, source_id text NOT NULL, content_hash text NOT NULL,
  chunk_id text NOT NULL, title text NOT NULL, url text, content text NOT NULL,
  embedding vector(${dimensions}) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, source_id, content_hash));
CREATE INDEX IF NOT EXISTS kb_chunks_embedding_hnsw ON kb_chunks USING hnsw (embedding vector_cosine_ops);
CREATE TABLE IF NOT EXISTS thread_leases (thread_id text PRIMARY KEY, owner text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  tenant_id text NOT NULL, key text NOT NULL, request_hash text NOT NULL,
  state text NOT NULL CHECK (state IN ('in_progress', 'completed')), status_code integer, response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant_id, key));
`;
  },
};

/**
 * Index versions in one table (task 11.4): `embedding` loses its dimension, so versions with
 * different models share `kb_chunks`, and each version gets its own partial HNSW index from
 * `IndexVersions.record`. Rows written before get `index_version = 'v1'`.
 */
const indexVersions: Migration = {
  id: "002_index_versions",
  up() {
    // The global HNSW index depends on the column type, so it goes before ALTER COLUMN.
    return `
DROP INDEX IF EXISTS kb_chunks_embedding_hnsw;
ALTER TABLE kb_chunks ALTER COLUMN embedding TYPE vector;
ALTER TABLE kb_chunks ADD COLUMN IF NOT EXISTS index_version text NOT NULL DEFAULT 'v1';
ALTER TABLE kb_chunks DROP CONSTRAINT IF EXISTS kb_chunks_pkey;
ALTER TABLE kb_chunks ADD PRIMARY KEY (tenant_id, index_version, source_id, content_hash);
ALTER TABLE kb_chunks ALTER COLUMN index_version DROP DEFAULT;
CREATE TABLE IF NOT EXISTS kb_index_versions (
  index_version text PRIMARY KEY, embedding_model text NOT NULL, embedding_dimensions integer NOT NULL,
  chunker_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
`;
  },
};

/** Index for `PgIdempotencyStore.purgeExpired`, which deletes by age (task 7.3). */
const idempotencyCreatedAt: Migration = {
  id: "003_idempotency_created_at",
  up() {
    return "CREATE INDEX IF NOT EXISTS idempotency_keys_created_at ON idempotency_keys (created_at);";
  },
};

/**
 * Tickets and their refunds (S-06). `PgTicketRepository.recordRefund` locks the ticket row with
 * `SELECT … FOR UPDATE` before it checks and writes a refund.
 */
const ticketsRefunds: Migration = {
  id: "004_tickets_refunds",
  up() {
    return `
CREATE TABLE IF NOT EXISTS tickets (
  tenant_id text NOT NULL, id text NOT NULL, subject text NOT NULL,
  status text NOT NULL CHECK (status IN ('open','pending','resolved','closed')),
  order_total_minor integer NOT NULL CHECK (order_total_minor >= 0),
  created_at timestamptz NOT NULL, PRIMARY KEY (tenant_id, id));
CREATE TABLE IF NOT EXISTS ticket_refunds (
  tenant_id text NOT NULL, ticket_id text NOT NULL, id text NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor > 0), reason text NOT NULL,
  approved_by text NOT NULL CHECK (approved_by IN ('auto','human')), created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, ticket_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES tickets (tenant_id, id));
`;
  },
};

/**
 * Append-only audit (S-06, task 10.2). `PgAuditLog` only inserts and selects. The partial unique
 * index makes `triage.escalated` idempotent per `details.interruptId`.
 */
const auditEvents: Migration = {
  id: "005_audit_events",
  up() {
    return `
CREATE TABLE IF NOT EXISTS audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id text NOT NULL, type text NOT NULL, actor_id_hash text NOT NULL, subject_id text NOT NULL,
  at timestamptz NOT NULL, details jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX IF NOT EXISTS audit_events_tenant_subject ON audit_events (tenant_id, subject_id, id);
CREATE INDEX IF NOT EXISTS audit_events_tenant_at ON audit_events (tenant_id, at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS audit_events_triage_escalated_once
  ON audit_events (tenant_id, subject_id, (details->>'interruptId')) WHERE type = 'triage.escalated';
`;
  },
};

/** Per-user rate limit (task 10.4): one row per key and minute, cleaned by `PgRateLimiter`. */
const rateLimits: Migration = {
  id: "006_rate_limits",
  up() {
    return `
CREATE TABLE IF NOT EXISTS rate_limits (
  key text NOT NULL, window_start timestamptz NOT NULL, hits integer NOT NULL, PRIMARY KEY (key, window_start));
CREATE INDEX IF NOT EXISTS rate_limits_window_start ON rate_limits (window_start);
`;
  },
};

/**
 * Tokens of model calls per tenant and UTC day (S-12): `PgUsageLedger` adds to one row per
 * tenant and day. Rows are not removed here (retention: task 11.17).
 */
const usageDaily: Migration = {
  id: "007_usage_daily",
  up() {
    return `
CREATE TABLE IF NOT EXISTS usage_daily (
  tenant_id text NOT NULL, day date NOT NULL, tokens bigint NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day));
`;
  },
};

export const MIGRATIONS: readonly Migration[] = [
  appTables,
  indexVersions,
  idempotencyCreatedAt,
  ticketsRefunds,
  auditEvents,
  rateLimits,
  usageDaily,
];

/**
 * Applies the migrations missing from `schema_migrations`, in one transaction, and returns
 * their ids. `migrations` defaults to all of them; tests pass a prefix. The transaction first lifts the pool's `statement_timeout` (an HNSW build takes
 * longer), then takes an advisory lock, so parallel runs apply each migration once. A connection
 * whose ROLLBACK failed is destroyed (`withTransaction`).
 */
export async function runMigrations(
  pool: pg.Pool,
  options: { embeddingDimensions: number },
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<string[]> {
  return withTransaction(pool, async (client) => {
    await client.query("SET LOCAL statement_timeout = 0");
    await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await client.query<{ id: string }>("SELECT id FROM schema_migrations");
    const done = new Set(rows.map((row) => row.id));
    const applied: string[] = [];
    for (const migration of migrations) {
      if (done.has(migration.id)) continue;
      await client.query(migration.up(options));
      await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [migration.id]);
      applied.push(migration.id);
    }
    return applied;
  });
}
