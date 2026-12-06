import { entrypoint, type RetryPolicy, task } from "@langchain/langgraph";
import { evaluateRefund, type RefundPolicy, type RefundRejectionReason } from "../domain/refund.js";
import { type Refund, remainingRefundableMinor, type Ticket } from "../domain/ticket.js";
import type { AuditEntry, AuditLog } from "../ports/audit-log.js";
import type { Clock } from "../ports/clock.js";
import type { TicketRepository } from "../ports/ticket-repository.js";

/** One refund the tool asks for; `refundId` is the tool call id, so a retry has the same id. */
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
}

/** Retry of the tasks that only read or append: never of `execute_refund`. */
export const DEFAULT_REFUND_RETRY: RetryPolicy = {
  maxAttempts: 3,
  initialInterval: 200,
  backoffFactor: 2,
};

/**
 * Refund workflow in the Functional API (tasks 5.1, 10.2, 11.25), without a checkpointer.
 * `load_ticket` → a refund with the same `refundId` already on the ticket is a replay: audited
 * with `replay: true` and returned as executed, without `evaluateRefund` → else `evaluateRefund`
 * as an early check → `execute_refund` (`recordRefund`, whose result decides) → `audit_refund`.
 * It does not check approval: the HITL middleware does that before the tool runs.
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
    (input: { tenantId: string; ticketId: string; refund: Refund }) =>
      deps.tickets.recordRefund(input.tenantId, input.ticketId, input.refund, deps.policy),
  );
  const auditRefund = task({ name: "audit_refund", retry }, (entry: AuditEntry) =>
    deps.audit.append(entry),
  );

  const executed = async (
    request: RefundRequest,
    ticket: Ticket,
    refund: Refund,
    replay: boolean,
  ): Promise<RefundOutcome> => {
    const remainingMinor = remainingRefundableMinor(ticket);
    await auditRefund(
      entry(deps.clock, request, "refund.executed", {
        refundId: refund.id,
        ticketId: ticket.id,
        amountMinor: refund.amountMinor,
        approvedBy: refund.approvedBy,
        reason: refund.reason,
        remainingMinor,
        replay,
      }),
    );
    return { status: "executed", ticketId: ticket.id, refundId: refund.id, remainingMinor, replay };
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
      const stored = ticket.refunds.find((refund) => refund.id === request.refundId);
      if (stored !== undefined) return executed(request, ticket, stored, true);
      const evaluation = evaluateRefund(ticket, request.amountMinor, deps.policy);
      if (!evaluation.ok) return rejected(request, evaluation.reason);
      const result = await executeRefund({
        tenantId: request.tenantId,
        ticketId: request.ticketId,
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
      // `alreadyRecorded`: another run with the same id wrote it after `load_ticket`.
      const recorded = result.ticket.refunds.find((refund) => refund.id === request.refundId);
      if (recorded === undefined)
        throw new Error("recordRefund returned a ticket without the refund");
      return executed(request, result.ticket, recorded, result.alreadyRecorded);
    },
  );
}

export type RefundWorkflow = ReturnType<typeof createRefundWorkflow>;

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
