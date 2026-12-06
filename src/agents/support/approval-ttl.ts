const HOUR_MS = 60 * 60 * 1000;

/**
 * What the model gets when a decision comes after the approval expired: the call is rejected,
 * whatever the employee decided.
 */
export const EXPIRED_REJECT_MESSAGE =
  "Zatwierdzenie wygasło bez decyzji. Nie ponawiaj tego wywołania w tej turze. Powiedz pracownikowi, że sprawa wymaga ręcznej weryfikacji.";

/** The last moment a decision on an approval proposed at `proposedAt` still counts. */
export function approvalExpiresAt(proposedAt: Date, ttlHours: number): Date {
  return new Date(proposedAt.getTime() + ttlHours * HOUR_MS);
}

/**
 * Whether the approval expired at `now`: strictly after `approvalExpiresAt`, so a decision exactly
 * at the deadline still counts. Without `proposedAt` (no checkpoint time) it never expires.
 */
export function isApprovalExpired(proposedAt: Date | null, now: Date, ttlHours: number): boolean {
  if (proposedAt === null) return false;
  return now.getTime() > approvalExpiresAt(proposedAt, ttlHours).getTime();
}
