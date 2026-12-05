import { AIMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { finalizeSupportAnswer } from "../../src/agents/support/finalize.js";
import { createSupportAgent } from "../../src/agents/support/support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "../../src/agents/support/support.schema.js";
import { toAppError } from "../../src/errors/app-error.js";
import { SUPPORT_LIMITS } from "../../src/middleware/stack.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";
import { TEST_CONTEXT } from "../support/test-identity.js";

const tickets = () => new InMemoryTicketRepository(seedTickets("t1"));
const userSays = (text: string) => ({ messages: [{ role: "user" as const, content: text }] });

const askTicket = (id: string) => ({
  name: TOOL_NAMES.getTicket,
  args: { ticketId: "T-1001" },
  id,
});

describe("support agent", () => {
  it("answers through get_ticket and support_answer", async () => {
    const model = fakeModel()
      .respondWithTools([askTicket("c1")])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
          id: "c2",
        },
      ]);
    const agent = createSupportAgent({ model, tickets: tickets() });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
    });

    expect(finalizeSupportAnswer(result)).toEqual({
      answer: "T-1001 jest otwarty",
      needsHuman: false,
      warnings: [],
    });
    const toolMessage = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "c1",
    );
    expect(toolMessage?.text).toContain('"status":"open"');
  });

  it("sends the system prompt naming get_ticket and support_answer to the first model call", async () => {
    const model = fakeModel().respond(new AIMessage("hej"));
    const agent = createSupportAgent({ model, tickets: tickets() });

    await agent.invoke(userSays("hej"), { context: TEST_CONTEXT });

    const first = model.calls[0]?.messages ?? [];
    expect(SystemMessage.isInstance(first[0])).toBe(true);
    expect(first[0]?.text).toContain(TOOL_NAMES.getTicket);
    expect(first[0]?.text).toContain(SUPPORT_ANSWER_TOOL);
  });

  it("[RF11] a run stopped by the model call limit does not block the next run", async () => {
    const model = fakeModel()
      .respondWithTools([askTicket("p1")])
      .respondWithTools([askTicket("p2")])
      .respond(new AIMessage("druga tura"));
    const agent = createSupportAgent({
      model,
      tickets: tickets(),
      checkpointer: new MemorySaver(),
      limits: { modelRunLimit: 2 },
    });
    const config = { configurable: { thread_id: "t" }, context: TEST_CONTEXT };

    const error = await agent.invoke(userSays("a"), config).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");

    const second = await agent.invoke(userSays("b"), config);
    expect([second.messages.at(-1)?.text, model.callCount]).toEqual(["druga tura", 3]);
  });

  it("ends an endless get_ticket loop with RUN_LIMIT_EXCEEDED at default limits", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({ model, tickets: tickets() });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: 25 })
      .catch((e: unknown) => e);

    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
    // recursionLimit 25 ends the run after 5 model calls, before modelRunLimit 8 (ustalenie 55).
    expect({ name: (error as Error).name, modelCalls: model.callCount }).toEqual({
      name: "GraphRecursionError",
      modelCalls: 5,
    });
  });

  it("ends an endless get_ticket loop at the model call limit when recursionLimit is raised", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({ model, tickets: tickets() });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: 100 })
      .catch((e: unknown) => e);

    // modelRunLimit 8 fires before toolRunLimit 12: eight calls of get_ticket stay under it.
    expect({
      name: (error as Error).name,
      code: toAppError(error).code,
      httpStatus: toAppError(error).httpStatus,
      modelCalls: model.callCount,
    }).toEqual({
      name: "ModelCallLimitMiddlewareError",
      code: "RUN_LIMIT_EXCEEDED",
      httpStatus: 422,
      modelCalls: SUPPORT_LIMITS.modelRunLimit,
    });
  });
});
