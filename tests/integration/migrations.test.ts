import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool, setupDatabase } from "../../src/memory/postgres.js";
import { createTestDatabase } from "./support/postgres.js";

const EMBEDDING_DIMENSIONS = 1536;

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

  it("applies 001_app_tables once on a pool with a 500 ms statement_timeout", async () => {
    expect(await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS })).toEqual([
      "001_app_tables",
    ]);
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
      ).toEqual(["001_app_tables"]);
    } finally {
      await strictPool.end();
    }
  });

  it("creates kb_chunks.embedding with EMBEDDING_DIMENSIONS", async () => {
    await runMigrations(pool, { embeddingDimensions: EMBEDDING_DIMENSIONS });

    const { rows } = await pool.query<{ atttypmod: number }>(
      "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'kb_chunks'::regclass AND attname = 'embedding'",
    );

    expect(rows).toEqual([{ atttypmod: 1536 }]);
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

      expect(results.flat()).toEqual(["001_app_tables"]);
    } finally {
      await racePool.end();
    }
  });
});

describe("setupDatabase", () => {
  it("applies 001_app_tables on the first run and nothing on the second", async () => {
    const env = {
      DATABASE_URL: await createTestDatabase(inject("databaseUrl")),
      EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    };

    expect(await setupDatabase(env)).toEqual({ applied: ["001_app_tables"] });
    expect(await setupDatabase(env)).toEqual({ applied: [] });
  });
});
