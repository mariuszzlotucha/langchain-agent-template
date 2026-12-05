import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it, vi } from "vitest";
import { InMemoryTicketRepository } from "../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { finalizeSupportAnswer } from "../../src/agents/support/finalize.js";
import { createSupportAgent } from "../../src/agents/support/support.agent.js";
import {
  SUPPORT_ANSWER_MAX_CHARS,
  SUPPORT_ANSWER_TOOL,
} from "../../src/agents/support/support.schema.js";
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

  // Pins langchain 1.6.10 behaviour: a reply that calls get_ticket and support_answer together ends
  // the run with that answer, and get_ticket never runs. Only the prompt guards against it (T26).
  it("ends with support_answer and skips get_ticket when the model calls both in one reply", async () => {
    const repo = tickets();
    const findById = vi.fn(repo.findById.bind(repo));
    const model = fakeModel().respondWithTools([
      askTicket("c1"),
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
        id: "c2",
      },
    ]);
    const agent = createSupportAgent({ model, tickets: { findById } });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
    });

    expect(finalizeSupportAnswer(result)).toEqual({
      answer: "T-1001 jest otwarty",
      needsHuman: false,
      warnings: [],
    });
    expect(model.callCount).toBe(1);
    expect(findById).not.toHaveBeenCalled();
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

  it.each([
    ["an empty answer", ""],
    ["an answer over the length limit", "x".repeat(SUPPORT_ANSWER_MAX_CHARS + 1)],
  ])("asks the model again after support_answer with %s", async (_case, invalidAnswer) => {
    const model = fakeModel()
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: invalidAnswer, citations: [], needsHuman: false },
          id: "bad",
        },
      ])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "ok", citations: [], needsHuman: false },
          id: "good",
        },
      ]);
    const agent = createSupportAgent({ model, tickets: tickets() });

    const result = await agent.invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: 25 });

    expect([finalizeSupportAnswer(result), model.callCount]).toEqual([
      { answer: "ok", needsHuman: false, warnings: [] },
      2,
    ]);
    const retryInput = model.calls[1]?.messages ?? [];
    const toolError = retryInput.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "bad");
    expect(toolError?.text).toMatch(/^TOOL_ERROR: invalid arguments for support_answer/);
  });

  it("asks the model again after two support_answer calls in one reply", async () => {
    const answer = (id: string) => ({
      name: SUPPORT_ANSWER_TOOL,
      args: { answer: id, citations: [], needsHuman: false },
      id,
    });
    const model = fakeModel()
      .respondWithTools([answer("a1"), answer("a2")])
      .respondWithTools([answer("a3")]);
    const agent = createSupportAgent({ model, tickets: tickets() });

    const result = await agent.invoke(userSays("x"), { context: TEST_CONTEXT });

    expect([finalizeSupportAnswer(result).answer, model.callCount]).toEqual(["a3", 2]);
  });

  it("ends endless invalid support_answer calls at the model call limit", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) {
      model.respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "", citations: [], needsHuman: false },
          id: `e${i}`,
        },
      ]);
    }
    const agent = createSupportAgent({ model, tickets: tickets() });

    const error = await agent
      .invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: 100 })
      .catch((e: unknown) => e);

    expect({
      name: (error as Error).name,
      code: toAppError(error).code,
      modelCalls: model.callCount,
    }).toEqual({
      name: "ModelCallLimitMiddlewareError",
      code: "RUN_LIMIT_EXCEEDED",
      modelCalls: SUPPORT_LIMITS.modelRunLimit,
    });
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

  it("[RF3] closes every tool call in the history after a run aborted inside a tool", async () => {
    const controller = new AbortController();
    const repo = tickets();
    let firstCall = true;
    const findById: typeof repo.findById = async (tenantId, ticketId) => {
      if (!firstCall) return repo.findById(tenantId, ticketId);
      firstCall = false;
      // Abort while the tool runs, then hang like a slow backend: no ToolMessage is written.
      controller.abort(new DOMException("Client closed", "AbortError"));
      return new Promise<never>(() => {});
    };
    const model = fakeModel()
      .respondWithTools([askTicket("cut")])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "dalej", citations: [], needsHuman: false },
          id: "a2",
        },
      ]);
    const agent = createSupportAgent({
      model,
      tickets: { findById },
      checkpointer: new MemorySaver(),
    });
    const thread = { configurable: { thread_id: "cut" }, context: TEST_CONTEXT };

    const aborted = await agent
      .invoke(userSays("Status T-1001?"), { ...thread, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(aborted).toBeInstanceOf(Error);

    const second = await agent.invoke(userSays("Jesteś tam?"), thread);

    expect(finalizeSupportAnswer(second).answer).toBe("dalej");
    const history: BaseMessage[] = model.calls.at(-1)?.messages ?? [];
    expect(history.some((m) => HumanMessage.isInstance(m) && m.text === "Jesteś tam?")).toBe(true);
    const toolCallIds = history.flatMap((m) =>
      AIMessage.isInstance(m) ? (m.tool_calls ?? []).map((call) => call.id) : [],
    );
    const toolResultIds = history.flatMap((m) =>
      ToolMessage.isInstance(m) ? [m.tool_call_id] : [],
    );
    expect(toolCallIds).toContain("cut");
    for (const id of toolCallIds) expect(toolResultIds).toContain(id);
  });
});
