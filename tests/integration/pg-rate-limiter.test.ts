import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgRateLimiter } from "../../src/adapters/pg-rate-limiter.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { describeRateLimiterContract } from "../support/contracts/rate-limiter.contract.js";
import { createTestDatabase } from "./support/postgres.js";

let pool: pg.Pool;

beforeAll(async () => {
  pool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
    statementTimeoutMs: 5_000,
  });
  await runMigrations(pool, { embeddingDimensions: 1536 });
});

afterAll(async () => {
  await pool.end();
});

// Cases share one database, so each factory call starts from an empty table.
describeRateLimiterContract("PgRateLimiter", async () => {
  await pool.query("TRUNCATE rate_limits");
  return new PgRateLimiter(pool);
});

describe("PgRateLimiter", () => {
  it("removes windows older than 10 minutes on the first hit of a window", async () => {
    await pool.query("TRUNCATE rate_limits");
    await pool.query(
      `INSERT INTO rate_limits (key, window_start, hits)
       VALUES ('old', date_trunc('minute', now()) - interval '11 minutes', 3)`,
    );

    await new PgRateLimiter(pool).hit("new", 5);

    const { rows } = await pool.query<{ key: string }>("SELECT key FROM rate_limits ORDER BY key");
    expect(rows).toEqual([{ key: "new" }]);
  });
});
