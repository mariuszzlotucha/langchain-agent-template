import { type Refund, remainingRefundableMinor, type Ticket } from "./ticket.js";

/** Refund limits in grosze (1 PLN = 100), read from env by `refundPolicyFrom`. */
export interface RefundPolicy {
  /** A refund above this amount waits for a human decision. */
  autoApproveLimitMinor: number;
  /** No single refund may exceed this amount, approved or not. */
  maxAmountMinor: number;
}

export type RefundRejectionReason =
  | "TICKET_NOT_REFUNDABLE"
  | "EXCEEDS_REMAINING"
  | "EXCEEDS_MAX_AMOUNT"
  | "INVALID_AMOUNT"
  /** A refund with the same id is already on the ticket, with another amount: not a retry. */
  | "REFUND_ID_CONFLICT";

export type RefundEvaluation = { ok: true } | { ok: false; reason: RefundRejectionReason };

/**
 * Checks a refund of `amountMinor` against the ticket and the policy, in this order: a closed or
 * resolved ticket, an amount that is not a positive integer, the maximum amount, the amount still
 * refundable. The first failed check is the reason.
 */
export function evaluateRefund(
  ticket: Ticket,
  amountMinor: number,
  policy: RefundPolicy,
): RefundEvaluation {
  if (ticket.status === "closed" || ticket.status === "resolved") {
    return { ok: false, reason: "TICKET_NOT_REFUNDABLE" };
  }
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    return { ok: false, reason: "INVALID_AMOUNT" };
  }
  if (amountMinor > policy.maxAmountMinor) return { ok: false, reason: "EXCEEDS_MAX_AMOUNT" };
  if (amountMinor > remainingRefundableMinor(ticket)) {
    return { ok: false, reason: "EXCEEDS_REMAINING" };
  }
  return { ok: true };
}

/** A refund above the auto-approve limit needs a human; one equal to the limit does not. */
export function requiresHumanApproval(amountMinor: number, policy: RefundPolicy): boolean {
  return amountMinor > policy.autoApproveLimitMinor;
}

/** A new ticket with `refund` appended; `ticket` stays unchanged. Does not check the rules. */
export function applyRefund(ticket: Ticket, refund: Refund): Ticket {
  return { ...ticket, refunds: [...ticket.refunds, refund] };
}

/**
 * A refund with `refundId` already on the ticket: `replay` when its amount is `amountMinor` (a
 * retry of the same call), `conflict` when it is not (the id was reused for another refund).
 */
export type StoredRefundMatch =
  | { kind: "new" }
  | { kind: "replay"; stored: Refund }
  | { kind: "conflict"; stored: Refund };

export function matchStoredRefund(
  ticket: Ticket,
  refundId: string,
  amountMinor: number,
): StoredRefundMatch {
  const stored = ticket.refunds.find((refund) => refund.id === refundId);
  if (stored === undefined) return { kind: "new" };
  return stored.amountMinor === amountMinor
    ? { kind: "replay", stored }
    : { kind: "conflict", stored };
}
