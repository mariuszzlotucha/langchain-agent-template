import { interrupt } from "@langchain/langgraph";
import type { AuditLog } from "../../../ports/audit-log.js";
import type { Clock } from "../../../ports/clock.js";
import { type EscalationRequest, EscalationResumeSchema } from "../schemas.js";
import type { TriageStateValue } from "../state.js";

/**
 * `escalate`: waits for a lead to assign the ticket. Code before `interrupt` runs again on
 * resume, so nothing before it has side effects. An invalid resume value throws after
 * `interrupt`: the node fails, nothing is audited and the interrupt keeps waiting. Only a valid
 * one is audited (`triage.escalated`, once per `interruptId`) and ends the run with `escalated`.
 */
export function createEscalateNode(deps: { audit: AuditLog; clock: Clock }) {
  return async (state: TriageStateValue) => {
    const reason = state.escalationReason ?? "policy";
    const resume: unknown = interrupt<EscalationRequest>({
      type: "escalation",
      ticketId: state.ticketId,
      category: state.category,
      priority: state.priority,
      reason,
    });
    const { interruptId, assignee, decidedBy } = EscalationResumeSchema.parse(resume);
    await deps.audit.append({
      type: "triage.escalated",
      tenantId: state.tenantId,
      actorUserIdHash: decidedBy,
      subjectId: state.ticketId,
      // `interruptId` makes the entry idempotent: a repeated append of the same escalation is skipped.
      details: {
        interruptId,
        assignee,
        category: state.category,
        priority: state.priority,
        reason,
      },
      at: deps.clock.now(),
    });
    return {
      assignee,
      escalationReason: reason,
      outcome: "escalated" as const,
      notes: "escalated",
    };
  };
}
