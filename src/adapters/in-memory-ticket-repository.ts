import {
  applyRefund,
  evaluateRefund,
  matchStoredRefund,
  type RefundPolicy,
} from "../domain/refund.js";
import type { Refund, Ticket } from "../domain/ticket.js";
import type { AuditLog } from "../ports/audit-log.js";
import type {
  RecordRefundResult,
  RefundAuditEntryBuilder,
  TicketRepository,
} from "../ports/ticket-repository.js";

export class InMemoryTicketRepository implements TicketRepository {
  readonly #tickets: Map<string, Ticket>;
  readonly #audit: AuditLog | undefined;
  /** Tail of the queue of `recordRefund` calls: one runs at a time. */
  #tail: Promise<unknown> = Promise.resolve();

  /**
   * `audit` receives the entry of a new refund (`recordRefund` with an entry builder); the core
   * passes its `ports.audit`. Without it, `recordRefund` with a builder throws and records nothing.
   */
  constructor(seed: readonly Ticket[], audit?: AuditLog) {
    this.#tickets = new Map(seed.map((ticket) => [key(ticket.tenantId, ticket.id), ticket]));
    this.#audit = audit;
  }

  /** Returns a copy: a caller that changes it does not change the stored ticket. */
  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    const ticket = this.#tickets.get(key(tenantId, ticketId));
    return ticket ? structuredClone(ticket) : null;
  }

  /**
   * Calls run one after another (a queue), so the read, the checks, the audit append and the
   * write of one call are the critical section of the port, even though the append is awaited.
   * The audit entry is appended before the refund is stored: when the append throws, nothing is
   * stored. Returns copies.
   */
  recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
    audit?: RefundAuditEntryBuilder,
  ): Promise<RecordRefundResult> {
    const run = this.#tail.then(() => this.#record(tenantId, ticketId, refund, policy, audit));
    this.#tail = run.catch(() => undefined);
    return run;
  }

  async #record(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
    audit: RefundAuditEntryBuilder | undefined,
  ): Promise<RecordRefundResult> {
    const ticketKey = key(tenantId, ticketId);
    const ticket = this.#tickets.get(ticketKey);
    if (!ticket) return { status: "not_found" };
    const match = matchStoredRefund(ticket, refund.id, refund.amountMinor);
    if (match.kind === "replay") {
      return { status: "recorded", ticket: structuredClone(ticket), alreadyRecorded: true };
    }
    if (match.kind === "conflict") return { status: "rejected", reason: "REFUND_ID_CONFLICT" };
    const evaluation = evaluateRefund(ticket, refund.amountMinor, policy);
    if (!evaluation.ok) return { status: "rejected", reason: evaluation.reason };
    const updated = applyRefund(ticket, structuredClone(refund));
    if (audit !== undefined) {
      if (this.#audit === undefined) {
        throw new Error("InMemoryTicketRepository has no audit log for the refund entry");
      }
      await this.#audit.append(audit(structuredClone(updated)));
    }
    this.#tickets.set(ticketKey, updated);
    return { status: "recorded", ticket: structuredClone(updated), alreadyRecorded: false };
  }
}

function key(tenantId: string, ticketId: string): string {
  return JSON.stringify([tenantId, ticketId]);
}
