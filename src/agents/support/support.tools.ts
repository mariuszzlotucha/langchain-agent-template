import type { StructuredTool } from "langchain";
import type { Retriever } from "../../ports/retriever.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { createGetTicketTool } from "../../tools/get-ticket.tool.js";
import {
  createRequestRefundTool,
  type RequestRefundToolDeps,
} from "../../tools/request-refund.tool.js";
import { createSearchKnowledgeBaseTool } from "../../tools/search-knowledge-base.tool.js";

/**
 * Tools of the support agent: knowledge base search first, then tickets, then `request_refund`
 * when `refund` is given (only the agent with a checkpointer, which can wait for an approval).
 */
export function createSupportTools(deps: {
  tickets: TicketRepository;
  retriever: Retriever;
  refund?: RequestRefundToolDeps | undefined;
  maxContextTokens?: number | undefined;
}): StructuredTool[] {
  return [
    createSearchKnowledgeBaseTool({
      retriever: deps.retriever,
      maxContextTokens: deps.maxContextTokens,
    }),
    createGetTicketTool({ tickets: deps.tickets }),
    ...(deps.refund === undefined ? [] : [createRequestRefundTool(deps.refund)]),
  ];
}
