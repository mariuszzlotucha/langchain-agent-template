import { entrypoint, type RetryPolicy, task } from "@langchain/langgraph";
import {
  evaluateRefund,
  matchStoredRefund,
  type RefundPolicy,
  type RefundRejectionReason,
} from "../domain/refund.js";
import { type Refund, remainingRefundableMinor, type Ticket } from "../domain/ticket.js";
import type { AuditEntry, AuditLog } from "../ports/audit-log.js";
import type { Clock } from "../ports/clock.js";
import type { TicketRepository } from "../ports/ticket-repository.js";

/**
 * One refund the tool asks for. `refundId` comes from the thread and the tool call id
 * (`refundIdFor`), so a retry of the same call has the same id.
 */
export interface RefundRequest {
  tenantId: string;
  ticketId: string;
  refundId: string;
  /** Amount in grosze (1 PLN = 100). */
  amountMinor: number;
  /** Already redacted by the tool: it goes to the ticket and to the audit log. */
  reason: string;
  approvedBy: "auto" | "human";
  actorIdHash: string;
}

/** `replay: true` means the refund was recorded by an earlier run with the same `refundId`. */
export type RefundOutcome =
  | {
      status: "executed";
      ticketId: string;
      refundId: string;
      remainingMinor: number;
      replay: boolean;
    }
  | { status: "rejected"; reason: RefundRejectionReason | "TICKET_NOT_FOUND" };

export interface RefundWorkflowDeps {
  tickets: TicketRepository;
  audit: AuditLog;
  clock: Clock;
  policy: RefundPolicy;
  /** Retry of `load_ticket` and `audit_refund`; `DEFAULT_REFUND_RETRY` when unset. */
  retry?: RetryPolicy;
  /**
   * A replay's `refund.executed` entry failed after its retries. The refund is real, so the
   * outcome stays `executed`; the core logs this at `error` level.
   */
  onAuditError: (
    error: unknown,
    info: { tenantId: string; ticketId: string; refundId: string },
  ) => void;
}

/** Retry of the tasks that only read or append: never of `execute_refund`. */
export const DEFAULT_REFUND_RETRY: RetryPolicy = {
  maxAttempts: 3,
  initialInterval: 200,
  backoffFactor: 2,
};

/**
 * Refund workflow in the Functional API (tasks 5.1, 10.2, 11.25), without a checkpointer.
 * `load_ticket` → a refund with the same `refundId` and amount already on the ticket is a replay:
 * audited with `replay: true` and returned as executed, without `evaluateRefund`; the same id with
 * another amount is `REFUND_ID_CONFLICT` → else `evaluateRefund` as an early check →
 * `execute_refund` (`recordRefund`, whose result decides). A new refund and its `refund.executed`
 * entry are written by `recordRefund` together (one transaction), so a refund never exists
 * without its entry. Rejections are audited by `audit_refund` and replays by
 * `audit_refund_replay`, whose failure is reported to `onAuditError` and does not change the
 * outcome. It does not check approval: the
 * HITL middleware does that before the tool runs.
 */
export function createRefundWorkflow(deps: RefundWorkflowDeps) {
  const retry = deps.retry ?? DEFAULT_REFUND_RETRY;

  const loadTicket = task(
    { name: "load_ticket", retry },
    (input: { tenantId: string; ticketId: string }) =>
      deps.tickets.findById(input.tenantId, input.ticketId),
  );
  // No retry: a failed write may still have landed. A rerun of the whole workflow is safe,
  // because `recordRefund` returns the stored refund for the same id.
  const executeRefund = task(
    { name: "execute_refund" },
    (input: { request: RefundRequest; refund: Refund }) =>
      deps.tickets.recordRefund(
        input.request.tenantId,
        input.request.ticketId,
        input.refund,
        deps.policy,
        (recorded) => executedEntry(deps.clock, input.request, recorded, input.refund, false),
      ),
  );
  const auditRefund = task({ name: "audit_refund", retry }, (entry: AuditEntry) =>
    deps.audit.append(entry),
  );
  // The entry of a replay: the refund is already recorded, so this task never fails. A task error
  // fails the whole workflow even when the entrypoint catches it, so the retry runs inside the
  // task (same policy) and the last error goes to `onAuditError`.
  const auditReplay = task(
    { name: "audit_refund_replay" },
    async (input: { entry: AuditEntry; refundId: string }): Promise<void> => {
      try {
        await appendWithRetry(deps.audit, input.entry, retry);
      } catch (error: unknown) {
        deps.onAuditError(error, {
          tenantId: input.entry.tenantId,
          ticketId: input.entry.subjectId,
          refundId: input.refundId,
        });
      }
    },
  );

  const executed = (ticket: Ticket, refund: Refund, replay: boolean): RefundOutcome => ({
    status: "executed",
    ticketId: ticket.id,
    refundId: refund.id,
    remainingMinor: remainingRefundableMinor(ticket),
    replay,
  });

  /** A replay: the refund is already recorded, so a failed entry is reported, not thrown. */
  const replayed = async (
    request: RefundRequest,
    ticket: Ticket,
    refund: Refund,
  ): Promise<RefundOutcome> => {
    await auditReplay({
      entry: executedEntry(deps.clock, request, ticket, refund, true),
      refundId: refund.id,
    });
    return executed(ticket, refund, true);
  };

  const rejected = async (
    request: RefundRequest,
    reason: RefundRejectionReason | "TICKET_NOT_FOUND",
  ): Promise<RefundOutcome> => {
    await auditRefund(
      entry(deps.clock, request, "refund.rejected", {
        refundId: request.refundId,
        ticketId: request.ticketId,
        amountMinor: request.amountMinor,
        reason,
      }),
    );
    return { status: "rejected", reason };
  };

  return entrypoint(
    { name: "refund_workflow" },
    async (request: RefundRequest): Promise<RefundOutcome> => {
      const ticket = await loadTicket({ tenantId: request.tenantId, ticketId: request.ticketId });
      if (ticket === null) return rejected(request, "TICKET_NOT_FOUND");
      const match = matchStoredRefund(ticket, request.refundId, request.amountMinor);
      if (match.kind === "replay") return replayed(request, ticket, match.stored);
      if (match.kind === "conflict") return rejected(request, "REFUND_ID_CONFLICT");
      const evaluation = evaluateRefund(ticket, request.amountMinor, deps.policy);
      if (!evaluation.ok) return rejected(request, evaluation.reason);
      const result = await executeRefund({
        request,
        refund: {
          id: request.refundId,
          amountMinor: request.amountMinor,
          reason: request.reason,
          approvedBy: request.approvedBy,
          createdAt: deps.clock.now(),
        },
      });
      if (result.status === "not_found") return rejected(request, "TICKET_NOT_FOUND");
      if (result.status === "rejected") return rejected(request, result.reason);
      const recorded = result.ticket.refunds.find((refund) => refund.id === request.refundId);
      if (recorded === undefined)
        throw new Error("recordRefund returned a ticket without the refund");
      // `alreadyRecorded`: another run with the same id wrote it after `load_ticket`.
      if (result.alreadyRecorded) return replayed(request, result.ticket, recorded);
      // A new refund: `recordRefund` wrote its `refund.executed` entry in the same transaction.
      return executed(result.ticket, recorded, false);
    },
  );
}

export type RefundWorkflow = ReturnType<typeof createRefundWorkflow>;

/**
 * `audit.append` with the attempts and backoff of `retry` (no jitter), for a task that must not
 * fail. Throws the last error.
 */
async function appendWithRetry(audit: AuditLog, entry: AuditEntry, retry: RetryPolicy) {
  const attempts = Math.max(1, retry.maxAttempts ?? 3);
  let interval = retry.initialInterval ?? 500;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await audit.append(entry);
      return;
    } catch (error: unknown) {
      if (attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, interval));
      interval = Math.min(interval * (retry.backoffFactor ?? 2), retry.maxInterval ?? 128_000);
    }
  }
}

/** `refund.executed` of `refund` on `ticket`, the ticket with that refund applied. */
function executedEntry(
  clock: Clock,
  request: RefundRequest,
  ticket: Ticket,
  refund: Refund,
  replay: boolean,
): AuditEntry {
  return entry(clock, request, "refund.executed", {
    refundId: refund.id,
    ticketId: ticket.id,
    amountMinor: refund.amountMinor,
    approvedBy: refund.approvedBy,
    reason: refund.reason,
    remainingMinor: remainingRefundableMinor(ticket),
    replay,
  });
}

function entry(
  clock: Clock,
  request: RefundRequest,
  type: "refund.executed" | "refund.rejected",
  details: AuditEntry["details"],
): AuditEntry {
  return {
    type,
    tenantId: request.tenantId,
    actorUserIdHash: request.actorIdHash,
    subjectId: request.ticketId,
    details,
    at: clock.now(),
  };
}
