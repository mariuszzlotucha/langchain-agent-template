import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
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
  await pool.query("TRUNCATE ticket_refunds, tickets");
  await insertTickets(pool, seedTickets("t1"));
  return new PgTicketRepository(pool);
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
