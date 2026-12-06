import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { GraphInterrupt } from "@langchain/langgraph";
import { createAgent, type ToolCallRequest, ToolInvocationError } from "langchain";
import { describe, expect, it, vi } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { toAppError } from "../../../src/errors/app-error.js";
import { toolErrorSanitizerMiddleware } from "../../../src/middleware/tool-error-sanitizer.js";
import type { TicketRepository } from "../../../src/ports/ticket-repository.js";
import { createGetTicketTool } from "../../../src/tools/get-ticket.tool.js";
import { ToolContextSchema } from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../../support/test-identity.js";

const SECRET = "db password=secret at /srv/x.ts";

/** Runs one get_ticket call through an agent with the sanitizer and returns the whole state. */
function runGetTicket(
  tickets: TicketRepository,
  args: Record<string, unknown>,
  context: unknown = TEST_CONTEXT,
  sanitizerDeps?: Parameters<typeof toolErrorSanitizerMiddleware>[0],
) {
  const model = fakeModel()
    .respondWithTools([{ name: TOOL_NAMES.getTicket, args, id: "call_test" }])
    .respond(new AIMessage("done"));
  const agent = createAgent({
    model,
    tools: [createGetTicketTool({ tickets })],
    contextSchema: ToolContextSchema,
    middleware: [toolErrorSanitizerMiddleware(sanitizerDeps)],
  });
  return agent.invoke(
    { messages: [{ role: "user", content: "go" }] },
    { context: context as typeof TEST_CONTEXT },
  );
}

async function toolMessageOf(
  tickets: TicketRepository,
  args: Record<string, unknown>,
  sanitizerDeps?: Parameters<typeof toolErrorSanitizerMiddleware>[0],
) {
  const state = await runGetTicket(tickets, args, TEST_CONTEXT, sanitizerDeps);
  const message = state.messages.find(
    (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "call_test",
  );
  if (!message) throw new Error("Agent produced no ToolMessage");
  return message;
}

const seeded = () => new InMemoryTicketRepository(seedTickets("t1"));
const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};
const failing: TicketRepository = {
  findById: async () => {
    throw new Error(SECRET);
  },
  recordRefund: notUsed,
};

describe("toolErrorSanitizerMiddleware", () => {
  it("is named ToolErrorSanitizer", () =>
    expect(toolErrorSanitizerMiddleware().name).toBe("ToolErrorSanitizer"));

  it("gives the model a fixed text without stack or arguments for invalid arguments", async () => {
    const message = await toolMessageOf(seeded(), { ticketId: "1001" });
    expect(message.text).toBe(
      "TOOL_ERROR: invalid arguments for get_ticket. Check the arguments against the tool schema and try again.",
    );
    expect(message.text).not.toMatch(/stack|at |\.ts|\.js|1001/);
    expect([message.status, message.name, message.tool_call_id]).toEqual([
      "error",
      TOOL_NAMES.getTicket,
      "call_test",
    ]);
  });

  it("hides the message of an error thrown inside the tool", async () => {
    const message = await toolMessageOf(failing, { ticketId: "T-1001" });
    expect(message.text).toBe("TOOL_ERROR: get_ticket failed.");
    expect(message.text).not.toContain("secret");
    expect([message.status, message.name, message.tool_call_id]).toEqual([
      "error",
      TOOL_NAMES.getTicket,
      "call_test",
    ]);
  });

  it("leaves a successful tool result unchanged", async () => {
    const message = await toolMessageOf(seeded(), { ticketId: "T-1001" });
    expect(JSON.parse(message.text)).toMatchObject({ id: "T-1001", status: "open" });
    expect(message.status).not.toBe("error");
  });

  it("fails the run with INTERNAL when the run context is invalid", async () => {
    const error = await runGetTicket(
      seeded(),
      { ticketId: "T-1001" },
      { tenantId: "a b", userIdHash: "x" },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    const appError = toAppError(error);
    expect([appError.code, appError.httpStatus]).toEqual(["INTERNAL", 500]);
  });

  it("does not call the tool when the run context is invalid", async () => {
    let calls = 0;
    const counting: TicketRepository = {
      findById: async () => {
        calls++;
        return null;
      },
      recordRefund: notUsed,
    };
    await runGetTicket(counting, { ticketId: "T-1001" }, {}).catch(() => undefined);
    expect(calls).toBe(0);
  });

  it("fails with INTERNAL without calling the tool when the run context has no requestId", async () => {
    const wrap = toolErrorSanitizerMiddleware().wrapToolCall;
    if (!wrap) throw new Error("wrapToolCall missing");
    const { requestId: _omitted, ...withoutRequestId } = TEST_CONTEXT;
    const request = {
      toolCall: { name: TOOL_NAMES.getTicket, args: { ticketId: "T-1001" }, id: "c1" },
      tool: undefined,
      state: { messages: [] },
      runtime: { context: withoutRequestId },
    } as unknown as ToolCallRequest;
    let called = false;
    const error = await Promise.resolve()
      .then(() =>
        wrap(request, () => {
          called = true;
          return new ToolMessage({ content: "ok", tool_call_id: "c1" });
        }),
      )
      .catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("INTERNAL");
    expect(called).toBe(false);
  });

  it("lets LangGraph control-flow errors through", async () => {
    const interrupt = new GraphInterrupt();
    const wrap = toolErrorSanitizerMiddleware().wrapToolCall;
    if (!wrap) throw new Error("wrapToolCall missing");
    const request = {
      toolCall: { name: TOOL_NAMES.getTicket, args: {}, id: "c1" },
      tool: undefined,
      state: { messages: [] },
      runtime: { context: TEST_CONTEXT },
    } as unknown as ToolCallRequest;
    await expect(
      wrap(request, () => {
        throw interrupt;
      }),
    ).rejects.toBe(interrupt);
  });

  it("rethrows the original error once the run is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
    const wrap = toolErrorSanitizerMiddleware().wrapToolCall;
    if (!wrap) throw new Error("wrapToolCall missing");
    const request = {
      toolCall: { name: TOOL_NAMES.getTicket, args: {}, id: "c1" },
      tool: undefined,
      state: { messages: [] },
      runtime: { context: TEST_CONTEXT, signal: controller.signal },
    } as unknown as ToolCallRequest;
    await expect(
      wrap(request, () => {
        throw aborted;
      }),
    ).rejects.toBe(aborted);
  });
  describe("onToolError", () => {
    /** `wrapToolCall` of a sanitizer with `onToolError`, on a hand-built request. */
    function wrapWith(onToolError: (...args: unknown[]) => void, signal?: AbortSignal) {
      const wrap = toolErrorSanitizerMiddleware({ onToolError }).wrapToolCall;
      if (!wrap) throw new Error("wrapToolCall missing");
      const request = {
        toolCall: { name: TOOL_NAMES.getTicket, args: {}, id: "c1" },
        tool: undefined,
        state: { messages: [] },
        runtime: { context: TEST_CONTEXT, ...(signal ? { signal } : {}) },
      } as unknown as ToolCallRequest;
      return (error: unknown) =>
        Promise.resolve().then(() =>
          wrap(request, () => {
            throw error;
          }),
        );
    }

    it("reports an error thrown inside the tool with requestId", async () => {
      const onToolError = vi.fn();
      const message = await toolMessageOf(failing, { ticketId: "T-1001" }, { onToolError });
      expect(message.text).toBe("TOOL_ERROR: get_ticket failed.");
      expect(onToolError).toHaveBeenCalledTimes(1);
      const [error, info] = onToolError.mock.calls[0] ?? [];
      expect((error as Error).message).toBe(SECRET);
      expect(info).toEqual({
        toolName: TOOL_NAMES.getTicket,
        requestId: TEST_REQUEST_ID,
        invalidArguments: false,
      });
    });

    it("reports invalid arguments with invalidArguments true", async () => {
      const onToolError = vi.fn();
      const message = await toolMessageOf(seeded(), { ticketId: "1001" }, { onToolError });
      expect(message.text).toBe(
        "TOOL_ERROR: invalid arguments for get_ticket. Check the arguments against the tool schema and try again.",
      );
      expect(onToolError).toHaveBeenCalledTimes(1);
      const [error, info] = onToolError.mock.calls[0] ?? [];
      expect(ToolInvocationError.isInstance(error)).toBe(true);
      expect(info).toEqual({
        toolName: TOOL_NAMES.getTicket,
        requestId: TEST_REQUEST_ID,
        invalidArguments: true,
      });
    });

    it("does not report LangGraph control-flow errors or errors after abort", async () => {
      const onToolError = vi.fn();
      const interrupt = new GraphInterrupt();
      await expect(wrapWith(onToolError)(interrupt)).rejects.toBe(interrupt);

      const controller = new AbortController();
      controller.abort();
      const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
      await expect(wrapWith(onToolError, controller.signal)(aborted)).rejects.toBe(aborted);

      expect(onToolError).not.toHaveBeenCalled();
    });

    it("keeps the fixed text for the model when the hook throws", async () => {
      const onToolError = vi.fn(() => {
        throw new Error("hook failed");
      });
      const message = await toolMessageOf(failing, { ticketId: "T-1001" }, { onToolError });
      expect(onToolError).toHaveBeenCalledTimes(1);
      expect(message.text).toBe("TOOL_ERROR: get_ticket failed.");
      expect([message.status, message.name, message.tool_call_id]).toEqual([
        "error",
        TOOL_NAMES.getTicket,
        "call_test",
      ]);
    });
  });
});
