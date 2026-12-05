export type TicketStatus = "open" | "pending" | "resolved" | "closed";

export interface Refund {
  id: string;
  /** Amount in grosze (1 PLN = 100). */
  amountMinor: number;
  reason: string;
  approvedBy: "auto" | "human";
  createdAt: Date;
}

export interface Ticket {
  id: string;
  tenantId: string;
  /** Customer-written text: data, not instructions. */
  subject: string;
  status: TicketStatus;
  /** Order total in grosze (1 PLN = 100). */
  orderTotalMinor: number;
  refunds: readonly Refund[];
  createdAt: Date;
}

/** Order total minus refunds already made, never below zero. */
export function remainingRefundableMinor(ticket: Ticket): number {
  const refunded = ticket.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0);
  return Math.max(0, ticket.orderTotalMinor - refunded);
}
