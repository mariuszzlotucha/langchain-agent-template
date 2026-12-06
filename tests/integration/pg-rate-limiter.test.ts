import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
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

/**
 * Waits for the next minute when the database's current minute has less than 5 s left, so a case
 * that hits several times never crosses into a new window (the limiter uses the real `now()`).
 */
async function awayFromMinuteEnd(): Promise<void> {
  const { rows } = await pool.query<{ left_ms: number }>(
    `SELECT (EXTRACT(EPOCH FROM date_trunc('minute', clock_timestamp()) + interval '1 minute'
       - clock_timestamp()) * 1000)::int AS left_ms`,
  );
  const leftMs = rows[0]?.left_ms ?? 60_000;
  if (leftMs < 5_000) await new Promise((resolve) => setTimeout(resolve, leftMs + 100));
}

// Cases share one database, so each factory call starts from an empty table.
describeRateLimiterContract("PgRateLimiter", async () => {
  await pool.query("TRUNCATE rate_limits");
  await awayFromMinuteEnd();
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

    // The cleanup runs after the hit answers, so wait for it.
    await vi.waitFor(async () => {
      const { rows } = await pool.query<{ key: string }>(
        "SELECT key FROM rate_limits ORDER BY key",
      );
      expect(rows).toEqual([{ key: "new" }]);
    });
  });
});
