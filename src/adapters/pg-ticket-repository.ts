import type pg from "pg";
import { applyRefund, evaluateRefund, type RefundPolicy } from "../domain/refund.js";
import type { Refund, Ticket, TicketStatus } from "../domain/ticket.js";
import { withTransaction } from "../memory/pg-transaction.js";
import type { RecordRefundResult, TicketRepository } from "../ports/ticket-repository.js";

interface TicketRow {
  tenant_id: string;
  id: string;
  subject: string;
  status: TicketStatus;
  order_total_minor: number;
  created_at: Date;
}

interface RefundRow {
  id: string;
  amount_minor: number;
  reason: string;
  approved_by: "auto" | "human";
  created_at: Date;
}

/** Runs a query on the pool or on a client inside a transaction. */
type Queryable = Pick<pg.Pool, "query"> | pg.PoolClient;

const TICKET_COLUMNS = "tenant_id, id, subject, status, order_total_minor, created_at";

/** Tickets and refunds in tables `tickets` and `ticket_refunds` (migration 004). */
export class PgTicketRepository implements TicketRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    const { rows } = await this.#pool.query<TicketRow>(
      `SELECT ${TICKET_COLUMNS} FROM tickets WHERE tenant_id = $1 AND id = $2`,
      [tenantId, ticketId],
    );
    const row = rows[0];
    return row === undefined ? null : toTicket(row, await readRefunds(this.#pool, row));
  }

  /**
   * One transaction: the ticket row is locked with `FOR UPDATE`, so a concurrent call on the same
   * ticket waits until this one commits and then sees its refund.
   */
  async recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
  ): Promise<RecordRefundResult> {
    return withTransaction(this.#pool, async (client) => {
      const { rows } = await client.query<TicketRow>(
        `SELECT ${TICKET_COLUMNS} FROM tickets WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, ticketId],
      );
      const row = rows[0];
      if (row === undefined) return { status: "not_found" };
      const ticket = toTicket(row, await readRefunds(client, row));
      if (ticket.refunds.some((existing) => existing.id === refund.id)) {
        return { status: "recorded", ticket, alreadyRecorded: true };
      }
      const evaluation = evaluateRefund(ticket, refund.amountMinor, policy);
      if (!evaluation.ok) return { status: "rejected", reason: evaluation.reason };
      await insertRefund(client, tenantId, ticketId, refund);
      return { status: "recorded", ticket: applyRefund(ticket, refund), alreadyRecorded: false };
    });
  }
}

/**
 * Inserts `tickets` and their refunds in one transaction. Rows that already exist stay unchanged
 * (`ON CONFLICT DO NOTHING`), so a second run adds nothing. Used by `npm run db:seed` and tests.
 * Returns how many tickets were new.
 */
export async function insertTickets(pool: pg.Pool, tickets: readonly Ticket[]): Promise<number> {
  return withTransaction(pool, async (client) => {
    let inserted = 0;
    for (const ticket of tickets) {
      const result = await client.query(
        `INSERT INTO tickets (${TICKET_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING`,
        [
          ticket.tenantId,
          ticket.id,
          ticket.subject,
          ticket.status,
          ticket.orderTotalMinor,
          ticket.createdAt,
        ],
      );
      inserted += result.rowCount ?? 0;
      for (const refund of ticket.refunds) {
        await insertRefund(client, ticket.tenantId, ticket.id, refund, "ON CONFLICT DO NOTHING");
      }
    }
    return inserted;
  });
}

async function insertRefund(
  client: pg.PoolClient,
  tenantId: string,
  ticketId: string,
  refund: Refund,
  onConflict = "",
): Promise<void> {
  await client.query(
    `INSERT INTO ticket_refunds (tenant_id, ticket_id, id, amount_minor, reason, approved_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ${onConflict}`,
    [
      tenantId,
      ticketId,
      refund.id,
      refund.amountMinor,
      refund.reason,
      refund.approvedBy,
      refund.createdAt,
    ],
  );
}

async function readRefunds(db: Queryable, ticket: TicketRow): Promise<Refund[]> {
  const { rows } = await db.query<RefundRow>(
    `SELECT id, amount_minor, reason, approved_by, created_at FROM ticket_refunds
     WHERE tenant_id = $1 AND ticket_id = $2 ORDER BY created_at, id`,
    [ticket.tenant_id, ticket.id],
  );
  return rows.map((row) => ({
    id: row.id,
    amountMinor: row.amount_minor,
    reason: row.reason,
    approvedBy: row.approved_by,
    createdAt: row.created_at,
  }));
}

function toTicket(row: TicketRow, refunds: Refund[]): Ticket {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    subject: row.subject,
    status: row.status,
    orderTotalMinor: row.order_total_minor,
    refunds,
    createdAt: row.created_at,
  };
}
