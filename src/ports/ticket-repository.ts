import type { RefundPolicy, RefundRejectionReason } from "../domain/refund.js";
import type { Refund, Ticket } from "../domain/ticket.js";
import type { AuditEntry } from "./audit-log.js";

/**
 * Builds the audit entry of a newly recorded refund from the ticket with that refund (so it can
 * carry the remaining amount). `recordRefund` writes it together with the refund: both or neither.
 */
export type RefundAuditEntryBuilder = (recorded: Ticket) => AuditEntry;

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
   * so a retry of a refund that used up the remaining amount is not rejected. A stored refund with
   * the same id but another `amountMinor` is not a retry: `rejected` with `REFUND_ID_CONFLICT`.
   *
   * With `audit`, a new refund and the entry `audit` builds are written atomically (in Postgres in
   * the same transaction, in memory in the same critical section): when the entry cannot be
   * written, the refund is not recorded and the call throws. No entry is written for
   * `alreadyRecorded`, `rejected` or `not_found`.
   */
  recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
    audit?: RefundAuditEntryBuilder,
  ): Promise<RecordRefundResult>;
}
