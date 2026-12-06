import type { RefundPolicy, RefundRejectionReason } from "../domain/refund.js";
import type { Refund, Ticket } from "../domain/ticket.js";

/**
 * Result of `recordRefund`. `alreadyRecorded: true` means a refund with the same id was there
 * before the call (a retry), so nothing new was written; `ticket` is the stored ticket either way.
 */
export type RecordRefundResult =
  | { status: "recorded"; ticket: Ticket; alreadyRecorded: boolean }
  | { status: "rejected"; reason: RefundRejectionReason }
  | { status: "not_found" };

export interface TicketRepository {
  /** The ticket of this tenant, or `null` when it does not exist or belongs to another tenant. */
  findById(tenantId: string, ticketId: string): Promise<Ticket | null>;

  /**
   * Records `refund` on the ticket, deciding the rules at write time (task 11.25). Read, checks
   * and write form one critical section: two concurrent calls on the same ticket never both pass
   * `evaluateRefund` against the same remaining amount (in Postgres `SELECT … FOR UPDATE`).
   * Order: a refund with `refund.id` already on the ticket gives `recorded` with
   * `alreadyRecorded: true`; else a failed `evaluateRefund` gives `rejected`; else the refund is
   * appended and the result is `recorded` with `alreadyRecorded: false`. The id check comes first,
   * so a retry of a refund that used up the remaining amount is not rejected.
   */
  recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
  ): Promise<RecordRefundResult>;
}
