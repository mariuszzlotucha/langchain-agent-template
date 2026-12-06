import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { PgIdempotencyStore } from "../../src/adapters/pg-idempotency-store.js";
import { PgThreadLease } from "../../src/adapters/pg-thread-lease.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { describeIdempotencyContract } from "../support/contracts/idempotency-store.contract.js";
import { describeThreadLeaseContract } from "../support/contracts/thread-lease.contract.js";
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

// Cases share one database, so each starts from empty tables.
beforeEach(async () => {
  await pool.query("TRUNCATE thread_leases, idempotency_keys");
});

describeThreadLeaseContract("PgThreadLease", async () => new PgThreadLease(pool));
describeIdempotencyContract("PgIdempotencyStore", async () => new PgIdempotencyStore(pool), {
  async ageEntries(ms) {
    await pool.query(
      "UPDATE idempotency_keys SET created_at = created_at - make_interval(secs => $1::double precision / 1000.0)",
      [ms],
    );
  },
});

describe("PgThreadLease", () => {
  it("ignores a second release of the same handle", async () => {
    const lease = new PgThreadLease(pool);
    const first = await lease.acquire("conv:t1:h_a:c1", 60_000);
    await first?.release();
    const second = await lease.acquire("conv:t1:h_a:c1", 60_000);

    await first?.release();

    expect(second).not.toBeNull();
    expect(await lease.acquire("conv:t1:h_a:c1", 60_000)).toBeNull();
  });
});

describe("PgIdempotencyStore", () => {
  it("stores the response as jsonb", async () => {
    const store = new PgIdempotencyStore(pool);
    await store.begin("t1", "k1", "hash-a");
    await store.complete("t1", "k1", 200, [{ a: 1 }, "b"]);

    const { rows } = await pool.query<{ type: string }>(
      "SELECT jsonb_typeof(response) AS type FROM idempotency_keys WHERE tenant_id = 't1' AND key = 'k1'",
    );

    expect(rows).toEqual([{ type: "array" }]);
    expect(await store.begin("t1", "k1", "hash-a")).toEqual({
      kind: "completed",
      statusCode: 200,
      response: [{ a: 1 }, "b"],
    });
  });

  it("drops an entry older than the TTL", async () => {
    const store = new PgIdempotencyStore(pool);
    await store.begin("t1", "k1", "hash-a");
    await store.complete("t1", "k1", 200, { a: 1 });
    await store.begin("t1", "k2", "hash-a");
    await pool.query(
      "UPDATE idempotency_keys SET created_at = now() - interval '25 hours' WHERE key = 'k1'",
    );

    expect(await store.begin("t1", "k1", "hash-b")).toEqual({ kind: "new" });
    expect(await store.begin("t1", "k2", "hash-b")).toEqual({ kind: "mismatch" });
  });

  it("purgeExpired deletes an entry created 25 hours ago and keeps one from 23 hours ago", async () => {
    const store = new PgIdempotencyStore(pool);
    await store.begin("t1", "k-old", "hash-a");
    await store.begin("t1", "k-young", "hash-a");
    await pool.query(
      "UPDATE idempotency_keys SET created_at = now() - interval '25 hours' WHERE key = 'k-old'",
    );
    await pool.query(
      "UPDATE idempotency_keys SET created_at = now() - interval '23 hours' WHERE key = 'k-young'",
    );

    expect(await store.purgeExpired()).toBe(1);

    const { rows } = await pool.query<{ key: string }>("SELECT key FROM idempotency_keys");
    expect(rows).toEqual([{ key: "k-young" }]);
  });
});
