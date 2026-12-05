import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { createSupportAgent } from "../../../src/agents/support/support.agent.js";

describe("createSupportAgent", () => {
  it("orders middleware: closing dangling tool calls first, before the limits, answer retry last", () => {
    const agent = createSupportAgent({
      model: fakeModel(),
      tickets: new InMemoryTicketRepository([]),
    });

    expect((agent.options.middleware ?? []).map((m) => m.name)).toEqual([
      "DanglingToolCalls",
      "RunLimitReset",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolErrorSanitizer",
      "StructuredAnswerRetry",
    ]);
  });
});
