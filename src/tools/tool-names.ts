/** Tool names the model sees. Other names arrive with their tools. */
export const TOOL_NAMES = {
  searchKnowledgeBase: "search_knowledge_base",
  getTicket: "get_ticket",
  requestRefund: "request_refund",
} as const;

/** Tools whose ToolMessage artifact carries `{ sources: SourceRef[] }` the answer may cite. */
export const SOURCE_TOOL_NAMES: readonly string[] = [TOOL_NAMES.searchKnowledgeBase];
