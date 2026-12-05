import type { StructuredTool } from "langchain";
import type { Retriever } from "../../ports/retriever.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { createGetTicketTool } from "../../tools/get-ticket.tool.js";
import { createSearchKnowledgeBaseTool } from "../../tools/search-knowledge-base.tool.js";

/** Tools of the support agent: knowledge base search first, then tickets. Later slices add theirs. */
export function createSupportTools(deps: {
  tickets: TicketRepository;
  retriever: Retriever;
}): StructuredTool[] {
  return [
    createSearchKnowledgeBaseTool({ retriever: deps.retriever }),
    createGetTicketTool({ tickets: deps.tickets }),
  ];
}
