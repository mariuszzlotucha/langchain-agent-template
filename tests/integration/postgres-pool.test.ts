import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createPgPool, createPostgresStore, setupDatabase } from "../../src/memory/postgres.js";
import { createTestDatabase } from "./support/postgres.js";

describe("Postgres pool statement_timeout", () => {
  let databaseUrl: string;
  let pool: pg.Pool;

  beforeAll(async () => {
    databaseUrl = await createTestDatabase(inject("databaseUrl"));
    pool = createPgPool(databaseUrl, { statementTimeoutMs: 500 });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("cancels a longer query with 57014 and keeps the pool usable", async () => {
    await expect(pool.query("SELECT pg_sleep(2)")).rejects.toMatchObject({ code: "57014" });

    const { rows } = await pool.query<{ one: number }>("SELECT 1 AS one");
    expect(rows).toEqual([{ one: 1 }]);
  });

  it("sets statement_timeout on every connection of the pool", async () => {
    const { rows } = await pool.query<{ statement_timeout: string }>("SHOW statement_timeout");

    expect(rows).toEqual([{ statement_timeout: "500ms" }]);
  });

  // The store's pool is private (PostgresStore.core), so the test checks that a store built
  // from pgPoolConfig works; the config reaches new Pool() unchanged (ustalenie 72).
  it("builds a working PostgresStore from pgPoolConfig", async () => {
    await setupDatabase({
      DATABASE_URL: databaseUrl,
      EMBEDDING_DIMENSIONS: 1536,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    });
    const store = createPostgresStore(databaseUrl, { statementTimeoutMs: 500 });
    try {
      await store.start();
      await store.put(["t1", "prefs"], "u1", { language: "pl" });

      const item = await store.get(["t1", "prefs"], "u1");

      expect(item?.value).toEqual({ language: "pl" });
    } finally {
      await store.stop();
    }
  });
});
