import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgAuditLog } from "../../src/adapters/pg-audit-log.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { describeAuditLogContract } from "../support/contracts/audit-log.contract.js";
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
describeAuditLogContract("PgAuditLog", async () => {
  await pool.query("TRUNCATE audit_events");
  return new PgAuditLog(pool);
});

describe("PgAuditLog", () => {
  it("stores details as jsonb, so SQL can read a nested field", async () => {
    await pool.query("TRUNCATE audit_events");
    await new PgAuditLog(pool).append({
      type: "approval.decided",
      tenantId: "t1",
      actorUserIdHash: "h_lead",
      subjectId: "T-1001",
      details: { decision: "edit", args: { ticketId: "T-1001", amountMinor: 15000 } },
      at: new Date("2026-12-06T10:00:00.000Z"),
    });

    const { rows } = await pool.query<{ amount: string }>(
      "SELECT details->'args'->>'amountMinor' AS amount FROM audit_events",
    );
    expect(rows).toEqual([{ amount: "15000" }]);
  });
});
