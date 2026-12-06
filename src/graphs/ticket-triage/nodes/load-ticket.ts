import { Command, END } from "@langchain/langgraph";
import { remainingRefundableMinor } from "../../../domain/ticket.js";
import { TRIAGE_SKIPPED_STATUSES } from "../../../domain/triage.js";
import type { TicketRepository } from "../../../ports/ticket-repository.js";
import type { TriageStateValue } from "../state.js";

/**
 * Per-run fields as at the start of a run (task 10.5). A new run on a finished thread keeps the
 * previous run's values (ustalenia 23 and 24), so `load_ticket` sets all of them; `notes` stays.
 */
const RUN_RESET = {
  ticket: undefined,
  category: "other",
  priority: "normal",
  draftReply: undefined,
  sources: undefined,
  escalationReason: undefined,
  assignee: undefined,
  outcome: undefined,
} as const;

/**
 * `load_ticket`: the ticket of the run's tenant. Unknown → `not_found`, closed or resolved →
 * `skipped`, both without a model call; otherwise `classify`. Registered with
 * `ends: ["classify", END]`.
 */
export function createLoadTicketNode(deps: { tickets: TicketRepository }) {
  return async (state: TriageStateValue) => {
    const found = await deps.tickets.findById(state.tenantId, state.ticketId);
    if (found === null) {
      return new Command({ goto: END, update: { ...RUN_RESET, outcome: "not_found" } });
    }
    const ticket = {
      id: found.id,
      subject: found.subject,
      status: found.status,
      remainingRefundableMinor: remainingRefundableMinor(found),
    };
    if (TRIAGE_SKIPPED_STATUSES.includes(found.status)) {
      return new Command({ goto: END, update: { ...RUN_RESET, ticket, outcome: "skipped" } });
    }
    return new Command({ goto: "classify", update: { ...RUN_RESET, ticket } });
  };
}
