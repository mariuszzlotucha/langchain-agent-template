import { applyRefund, evaluateRefund, type RefundPolicy } from "../domain/refund.js";
import type { Refund, Ticket } from "../domain/ticket.js";
import type { RecordRefundResult, TicketRepository } from "../ports/ticket-repository.js";

export class InMemoryTicketRepository implements TicketRepository {
  readonly #tickets: Map<string, Ticket>;

  constructor(seed: readonly Ticket[]) {
    this.#tickets = new Map(seed.map((ticket) => [key(ticket.tenantId, ticket.id), ticket]));
  }

  /** Returns a copy: a caller that changes it does not change the stored ticket. */
  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    const ticket = this.#tickets.get(key(tenantId, ticketId));
    return ticket ? structuredClone(ticket) : null;
  }

  /**
   * The read, the checks and the write run synchronously, with no `await` between them, so a
   * concurrent call cannot interleave (the critical section of the port). Returns copies.
   */
  async recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
  ): Promise<RecordRefundResult> {
    const ticketKey = key(tenantId, ticketId);
    const ticket = this.#tickets.get(ticketKey);
    if (!ticket) return { status: "not_found" };
    if (ticket.refunds.some((existing) => existing.id === refund.id)) {
      return { status: "recorded", ticket: structuredClone(ticket), alreadyRecorded: true };
    }
    const evaluation = evaluateRefund(ticket, refund.amountMinor, policy);
    if (!evaluation.ok) return { status: "rejected", reason: evaluation.reason };
    const updated = applyRefund(ticket, structuredClone(refund));
    this.#tickets.set(ticketKey, updated);
    return { status: "recorded", ticket: structuredClone(updated), alreadyRecorded: false };
  }
}

function key(tenantId: string, ticketId: string): string {
  return JSON.stringify([tenantId, ticketId]);
}
