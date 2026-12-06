import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgAuditLog } from "../../src/adapters/pg-audit-log.js";
import { insertTickets, PgTicketRepository } from "../../src/adapters/pg-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { describeTicketRepositoryContract } from "../support/contracts/ticket-repository.contract.js";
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

// Cases share one database, so each factory call starts from the seed alone. The pool has more
// than one connection, so the concurrent case of the contract (RF20) runs on two of them.
describeTicketRepositoryContract("PgTicketRepository", async () => {
  await pool.query("TRUNCATE ticket_refunds, tickets, audit_events");
  await insertTickets(pool, seedTickets("t1"));
  return { tickets: new PgTicketRepository(pool), audit: new PgAuditLog(pool) };
});

describe("insertTickets", () => {
  it("inserts the seed once: a second run adds no rows", async () => {
    await pool.query("TRUNCATE ticket_refunds, tickets");

    expect(await insertTickets(pool, seedTickets("t1"))).toBe(3);
    expect(await insertTickets(pool, seedTickets("t1"))).toBe(0);

    const { rows } = await pool.query<{ tickets: number; refunds: number }>(
      `SELECT (SELECT count(*)::int FROM tickets) AS tickets,
              (SELECT count(*)::int FROM ticket_refunds) AS refunds`,
    );
    expect(rows).toEqual([{ tickets: 3, refunds: 1 }]);
  });
});

describe("PgTicketRepository", () => {
  it("reads refunds in the order of created_at, then id", async () => {
    await pool.query("TRUNCATE ticket_refunds, tickets");
    const [ticket] = seedTickets("t1");
    if (!ticket) throw new Error("seed missing");
    const refund = (id: string, at: string) => ({
      id,
      amountMinor: 100,
      reason: "Uszkodzony towar",
      approvedBy: "auto" as const,
      createdAt: new Date(at),
    });
    await insertTickets(pool, [
      {
        ...ticket,
        refunds: [
          refund("R-c", "2026-11-03T00:00:00Z"),
          refund("R-b", "2026-11-02T00:00:00Z"),
          refund("R-a", "2026-11-03T00:00:00Z"),
        ],
      },
    ]);

    const stored = await new PgTicketRepository(pool).findById("t1", "T-1001");

    expect(stored?.refunds.map((r) => r.id)).toEqual(["R-b", "R-a", "R-c"]);
  });
});

describe("PgTicketRepository: refund and audit in one transaction", () => {
  const POLICY = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
  const refund = {
    id: "call_1",
    amountMinor: 5000,
    reason: "Uszkodzony towar",
    approvedBy: "auto" as const,
    createdAt: new Date("2026-11-05T12:00:00.000Z"),
  };

  it("rolls the refund back when the audit insert fails", async () => {
    await pool.query("TRUNCATE ticket_refunds, tickets, audit_events");
    await insertTickets(pool, seedTickets("t1"));
    const tickets = new PgTicketRepository(pool);

    // jsonb refuses the \u0000 escape, so the audit INSERT fails after the refund INSERT.
    const error = await tickets
      .recordRefund("t1", "T-1001", refund, POLICY, (recorded) => ({
        type: "refund.executed",
        tenantId: recorded.tenantId,
        actorUserIdHash: "h_0123456789abcdef0123456789abcdef",
        subjectId: recorded.id,
        details: { reason: "bad\u0000text" },
        at: new Date("2026-11-05T12:00:00.000Z"),
      }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toEqual([]);
    const { rows } = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE subject_id = 'T-1001'",
    );
    expect(rows).toEqual([{ n: 0 }]);
  });
});
