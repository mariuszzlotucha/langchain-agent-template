import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgUsageLedger } from "../../src/adapters/pg-usage-ledger.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { describeUsageLedgerContract } from "../support/contracts/usage-ledger.contract.js";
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
describeUsageLedgerContract("PgUsageLedger", async () => {
  await pool.query("TRUNCATE usage_daily");
  return new PgUsageLedger(pool);
});

describe("PgUsageLedger", () => {
  it("keeps one row per tenant and day in usage_daily", async () => {
    await pool.query("TRUNCATE usage_daily");
    const ledger = new PgUsageLedger(pool);

    await ledger.add("t1", "2026-01-01", 100);
    await ledger.add("t1", "2026-01-01", 20);
    await ledger.add("t1", "2026-01-02", 5);

    const { rows } = await pool.query<{ tenant_id: string; day: string; tokens: string }>(
      "SELECT tenant_id, day::text AS day, tokens FROM usage_daily ORDER BY day",
    );
    expect(rows).toEqual([
      { tenant_id: "t1", day: "2026-01-01", tokens: "120" },
      { tenant_id: "t1", day: "2026-01-02", tokens: "5" },
    ]);
  });
});
