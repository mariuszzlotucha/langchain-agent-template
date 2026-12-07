import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { type BaseCheckpointSaver, END, START, StateGraph } from "@langchain/langgraph";
import type { AuditLog } from "../../ports/audit-log.js";
import type { Clock } from "../../ports/clock.js";
import type { Retriever } from "../../ports/retriever.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { createClassifyNode } from "./nodes/classify.js";
import { createDraftReplyNode } from "./nodes/draft-reply.js";
import { createEscalateNode } from "./nodes/escalate.js";
import { createLoadTicketNode } from "./nodes/load-ticket.js";
import { type EscalationRule, routeAfterClassify } from "./routing.js";
import { isStructuredOutputParseError } from "./schemas.js";
import { TriageState } from "./state.js";

export interface TicketTriageGraphDeps {
  tickets: TicketRepository;
  retriever: Retriever;
  /** Separate from `draftModel`, so a test gives each node its own reply. */
  classifyModel: BaseChatModel;
  draftModel: BaseChatModel;
  audit: AuditLog;
  clock: Clock;
  rule: EscalationRule;
  /** Unset when the platform brings its own checkpointer (`platformManagedPersistence`). */
  checkpointer?: BaseCheckpointSaver | undefined;
}

/**
 * Ticket triage (task 6.1): `load_ticket` → `classify` → `draft_reply` or `escalate`.
 * `escalate` waits on an interrupt for a lead's assignment.
 */
export function createTicketTriageGraph(deps: TicketTriageGraphDeps) {
  return (
    new StateGraph(TriageState)
      .addNode("load_ticket", createLoadTicketNode(deps), { ends: ["classify", END] })
      // Retries only parse errors: the model retries HTTP errors itself (`MODEL_MAX_RETRIES`), so
      // attempts do not multiply. No node timeout: LangGraph applies it to each attempt and it would
      // cut a call within `MODEL_TIMEOUT_MS`; the run has `RUN_TIMEOUT_MS` and the model its own.
      .addNode("classify", createClassifyNode({ model: deps.classifyModel }), {
        retryPolicy: {
          maxAttempts: 3,
          initialInterval: 500,
          retryOn: isStructuredOutputParseError,
        },
      })
      .addNode(
        "draft_reply",
        createDraftReplyNode({ model: deps.draftModel, retriever: deps.retriever }),
        { ends: ["escalate", END] },
      )
      .addNode("escalate", createEscalateNode(deps))
      .addEdge(START, "load_ticket")
      .addConditionalEdges("classify", (state) => routeAfterClassify(state, deps.rule), [
        "draft_reply",
        "escalate",
      ])
      .addEdge("escalate", END)
      .compile({
        name: "ticket-triage",
        ...(deps.checkpointer === undefined ? {} : { checkpointer: deps.checkpointer }),
      })
  );
}

export type TriageGraph = ReturnType<typeof createTicketTriageGraph>;
