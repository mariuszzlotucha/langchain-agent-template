import type pg from "pg";
import {
  applyRefund,
  evaluateRefund,
  matchStoredRefund,
  type RefundPolicy,
} from "../domain/refund.js";
import type { Refund, Ticket, TicketStatus } from "../domain/ticket.js";
import { withTransaction } from "../memory/pg-transaction.js";
import type {
  RecordRefundResult,
  RefundAuditEntryBuilder,
  TicketRepository,
} from "../ports/ticket-repository.js";
import { insertAuditEntry } from "./pg-audit-log.js";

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
  /** A `Date` from a column; an ISO string from `json_agg` in `findById`. */
  created_at: Date | string;
}

interface TicketWithRefundsRow extends TicketRow {
  refunds: RefundRow[];
}

const TICKET_COLUMNS = "tenant_id, id, subject, status, order_total_minor, created_at";

/** Tickets and refunds in tables `tickets` and `ticket_refunds` (migration 004). */
export class PgTicketRepository implements TicketRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /**
   * The ticket and its refunds in one statement, so both come from one snapshot: a refund
   * committed meanwhile is either fully there or not at all.
   */
  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    const { rows } = await this.#pool.query<TicketWithRefundsRow>(
      `SELECT t.tenant_id, t.id, t.subject, t.status, t.order_total_minor, t.created_at,
              COALESCE(
                (SELECT json_agg(json_build_object(
                          'id', r.id, 'amount_minor', r.amount_minor, 'reason', r.reason,
                          'approved_by', r.approved_by, 'created_at', r.created_at)
                        ORDER BY r.created_at, r.id)
                 FROM ticket_refunds r
                 WHERE r.tenant_id = t.tenant_id AND r.ticket_id = t.id),
                '[]'::json) AS refunds
       FROM tickets t WHERE t.tenant_id = $1 AND t.id = $2`,
      [tenantId, ticketId],
    );
    const row = rows[0];
    return row === undefined ? null : toTicket(row, row.refunds.map(toRefund));
  }

  /**
   * One transaction: the ticket row is locked with `FOR UPDATE`, so a concurrent call on the same
   * ticket waits until this one commits and then sees its refund. The audit entry of a new refund
   * goes to `audit_events` in the same transaction: a failed insert rolls the refund back.
   */
  async recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
    audit?: RefundAuditEntryBuilder,
  ): Promise<RecordRefundResult> {
    return withTransaction(this.#pool, async (client) => {
      const { rows } = await client.query<TicketRow>(
        `SELECT ${TICKET_COLUMNS} FROM tickets WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, ticketId],
      );
      const row = rows[0];
      if (row === undefined) return { status: "not_found" };
      const ticket = toTicket(row, await readRefunds(client, row));
      const match = matchStoredRefund(ticket, refund.id, refund.amountMinor);
      if (match.kind === "replay") return { status: "recorded", ticket, alreadyRecorded: true };
      if (match.kind === "conflict") return { status: "rejected", reason: "REFUND_ID_CONFLICT" };
      const evaluation = evaluateRefund(ticket, refund.amountMinor, policy);
      if (!evaluation.ok) return { status: "rejected", reason: evaluation.reason };
      await insertRefund(client, tenantId, ticketId, refund);
      const recorded = applyRefund(ticket, refund);
      if (audit !== undefined) await insertAuditEntry(client, audit(recorded));
      return { status: "recorded", ticket: recorded, alreadyRecorded: false };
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

async function readRefunds(db: pg.PoolClient, ticket: TicketRow): Promise<Refund[]> {
  const { rows } = await db.query<RefundRow>(
    `SELECT id, amount_minor, reason, approved_by, created_at FROM ticket_refunds
     WHERE tenant_id = $1 AND ticket_id = $2 ORDER BY created_at, id`,
    [ticket.tenant_id, ticket.id],
  );
  return rows.map(toRefund);
}

function toRefund(row: RefundRow): Refund {
  return {
    id: row.id,
    amountMinor: row.amount_minor,
    reason: row.reason,
    approvedBy: row.approved_by,
    createdAt: new Date(row.created_at),
  };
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
