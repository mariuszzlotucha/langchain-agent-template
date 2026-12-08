import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { createSupportAgent } from "../../../src/agents/support/support.agent.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { staticRetriever } from "../../support/kb-retriever.js";

describe("createSupportAgent", () => {
  it("orders middleware: closing dangling tool calls first, before the limits, answer retry last", () => {
    const agent = createSupportAgent({
      model: fakeModel(),
      tickets: new InMemoryTicketRepository([]),
      retriever: staticRetriever(),
    });

    expect((agent.options.middleware ?? []).map((m) => m.name)).toEqual([
      "DanglingToolCalls",
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
      "StructuredAnswerRetry",
    ]);
  });

  it("adds the run token budget after the tool limit and before model retry when runTokenBudget is given", () => {
    const agent = createSupportAgent({
      model: fakeModel(),
      tickets: new InMemoryTicketRepository([]),
      retriever: staticRetriever(),
      runTokenBudget: { maxTokens: 60_000 },
    });

    expect((agent.options.middleware ?? []).map((m) => m.name)).toEqual([
      "DanglingToolCalls",
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "RunTokenBudget",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
      "StructuredAnswerRetry",
    ]);
  });

  it("puts the fallback before model retry when a fallback model is given", () => {
    const agent = createSupportAgent({
      model: fakeModel(),
      fallbackModel: fakeModel(),
      tickets: new InMemoryTicketRepository([]),
      retriever: staticRetriever(),
    });

    const names = (agent.options.middleware ?? []).map((m) => m.name);
    expect(names.indexOf("modelFallbackMiddleware")).toBe(
      names.indexOf("modelRetryMiddleware") - 1,
    );
  });

  it("gives the model search_knowledge_base and get_ticket", () => {
    const agent = createSupportAgent({
      model: fakeModel(),
      tickets: new InMemoryTicketRepository([]),
      retriever: staticRetriever(),
    });

    expect((agent.options.tools ?? []).map((t) => (t as { name: string }).name)).toEqual([
      TOOL_NAMES.searchKnowledgeBase,
      TOOL_NAMES.getTicket,
    ]);
  });
});
