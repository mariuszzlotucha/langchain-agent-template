import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { MIGRATIONS, runMigrations } from "../../src/memory/migrations.js";
import { createPgPool, setupDatabase } from "../../src/memory/postgres.js";
import { createTestDatabase } from "./support/postgres.js";

const EMBEDDING_DIMENSIONS = 1536;
const ALL = [
  "001_app_tables",
  "002_index_versions",
  "003_idempotency_created_at",
  "004_tickets_refunds",
  "005_audit_events",
  "006_rate_limits",
  "007_usage_daily",
];

async function embeddingTypmod(pool: pg.Pool): Promise<number | undefined> {
  const { rows } = await pool.query<{ atttypmod: number }>(
    "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'kb_chunks'::regclass AND attname = 'embedding'",
  );
  return rows[0]?.atttypmod;
}

describe("runMigrations", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    // 500 ms: the HNSW index build must not hit the pool's statement_timeout.
    pool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
      statementTimeoutMs: 500,
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("applies every migration once on a pool with a 500 ms statement_timeout", async () => {
    expect(await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS })).toEqual(ALL);
    expect(await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS })).toEqual([]);
  });

  // 500 ms passes even without the lift on an empty database; 1 ms fails on CREATE EXTENSION
  // unless the transaction sets statement_timeout = 0 first.
  it("lifts the pool's statement_timeout inside its transaction", async () => {
    const strictPool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
      statementTimeoutMs: 1,
    });
    try {
      expect(
        await runMigrations(strictPool, { embeddingDimensions: EMBEDDING_DIMENSIONS }),
      ).toEqual(ALL);
    } finally {
      await strictPool.end();
    }
  });

  it("001 alone creates kb_chunks.embedding with EMBEDDING_DIMENSIONS", async () => {
    const onlyFirst = createPgPool(await createTestDatabase(inject("databaseUrl")), {
      statementTimeoutMs: 5_000,
    });
    try {
      await runMigrations(
        onlyFirst,
        { embeddingDimensions: EMBEDDING_DIMENSIONS },
        MIGRATIONS.slice(0, 1),
      );

      expect(await embeddingTypmod(onlyFirst)).toBe(1536);
    } finally {
      await onlyFirst.end();
    }
  });

  it("002 leaves kb_chunks.embedding without a dimension", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    expect(await embeddingTypmod(pool)).toBe(-1);
  });

  it("002 gives rows written after 001 the index version v1", async () => {
    const dataPool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
      statementTimeoutMs: 5_000,
    });
    try {
      const options = { embeddingDimensions: 3 };
      expect(await runMigrations(dataPool, options, MIGRATIONS.slice(0, 1))).toEqual([
        "001_app_tables",
      ]);
      await dataPool.query(
        `INSERT INTO kb_chunks (tenant_id, source_id, content_hash, chunk_id, title, content, embedding)
         VALUES ('t1', 'zwroty.md', 'h1', 'zwroty.md#0', 'Zwroty', 'Tekst', '[1,0,0]')`,
      );

      expect(await runMigrations(dataPool, options, MIGRATIONS.slice(0, 2))).toEqual([
        "002_index_versions",
      ]);

      const { rows } = await dataPool.query<{ index_version: string }>(
        "SELECT index_version FROM kb_chunks",
      );
      expect(rows).toEqual([{ index_version: "v1" }]);
      const versions = await dataPool.query("SELECT 1 FROM kb_index_versions");
      expect(versions.rowCount).toBe(0);
    } finally {
      await dataPool.end();
    }
  });

  it("003 creates the idempotency_keys index on created_at", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    const { rows } = await pool.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE tablename = 'idempotency_keys' AND indexname = 'idempotency_keys_created_at'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toContain("(created_at)");
  });

  it("004 creates tickets and ticket_refunds", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    const { rows } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_name IN ('tickets', 'ticket_refunds') ORDER BY table_name`,
    );
    expect(rows.map((row) => row.table_name)).toEqual(["ticket_refunds", "tickets"]);
  });

  it("005 creates audit_events with its indexes and the partial unique index", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    const { rows } = await pool.query<{ indexname: string; indexdef: string }>(
      "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'audit_events' ORDER BY indexname",
    );
    expect(rows.map((row) => row.indexname)).toEqual([
      "audit_events_pkey",
      "audit_events_tenant_at",
      "audit_events_tenant_subject",
      "audit_events_triage_escalated_once",
    ]);
    const once = rows.find((row) => row.indexname === "audit_events_triage_escalated_once");
    expect(once?.indexdef).toContain("UNIQUE");
    expect(once?.indexdef).toContain("WHERE (type = 'triage.escalated'::text)");
  });

  it("007 creates usage_daily with a bigint counter per tenant and day", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    const columns = await pool.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_name = 'usage_daily' ORDER BY ordinal_position`,
    );
    expect(columns.rows).toEqual([
      { column_name: "tenant_id", data_type: "text" },
      { column_name: "day", data_type: "date" },
      { column_name: "tokens", data_type: "bigint" },
    ]);
    const { rows } = await pool.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE tablename = 'usage_daily' AND indexname = 'usage_daily_pkey'",
    );
    expect(rows[0]?.indexdef).toContain("(tenant_id, day)");
  });

  it("applies each migration once when two runs race", async () => {
    const racePool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
      statementTimeoutMs: 5_000,
    });
    try {
      const results = await Promise.all([
        runMigrations(racePool, { embeddingDimensions: EMBEDDING_DIMENSIONS }),
        runMigrations(racePool, { embeddingDimensions: EMBEDDING_DIMENSIONS }),
      ]);

      expect(results.flat()).toEqual(ALL);
    } finally {
      await racePool.end();
    }
  });
});

describe("setupDatabase", () => {
  it("applies every migration on the first run and nothing on the second", async () => {
    const env = {
      DATABASE_URL: await createTestDatabase(inject("databaseUrl")),
      EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    };

    expect(await setupDatabase(env)).toEqual({ applied: ALL });
    expect(await setupDatabase(env)).toEqual({ applied: [] });
  });
});
