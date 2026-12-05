import type { StructuredTool } from "langchain";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { createGetTicketTool } from "../../tools/get-ticket.tool.js";

/** Tools of the support agent. Later slices add theirs. */
export function createSupportTools(deps: { tickets: TicketRepository }): StructuredTool[] {
  return [createGetTicketTool(deps)];
}
