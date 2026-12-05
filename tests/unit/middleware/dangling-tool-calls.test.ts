import {
  AIMessage,
  HumanMessage,
  RemoveMessage,
  type StandardMessageStructure,
  ToolMessage,
} from "@langchain/core/messages";
import { REMOVE_ALL_MESSAGES } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import {
  closeDanglingToolCalls,
  DANGLING_TOOL_CALL_TEXT,
  danglingToolCallsMiddleware,
} from "../../../src/middleware/dangling-tool-calls.js";

const callTools = (id: string, ...callIds: string[]) =>
  new AIMessage<StandardMessageStructure>({
    id,
    content: "",
    tool_calls: callIds.map((callId) => ({
      name: "get_ticket",
      args: { ticketId: "T-1001" },
      id: callId,
      type: "tool_call" as const,
    })),
  });

const toolResult = (callId: string) =>
  new ToolMessage({ id: `r-${callId}`, content: "{}", tool_call_id: callId, name: "get_ticket" });

describe("closeDanglingToolCalls", () => {
  it("returns null for a history whose tool calls all have results", () => {
    const history = [
      new HumanMessage({ id: "h1", content: "a" }),
      callTools("ai1", "c1", "c2"),
      toolResult("c1"),
      toolResult("c2"),
      new AIMessage({ id: "ai2", content: "ok" }),
      new HumanMessage({ id: "h2", content: "b" }),
    ];
    expect(closeDanglingToolCalls(history)).toBeNull();
  });

  it("returns null for a history without tool calls", () => {
    expect(closeDanglingToolCalls([new HumanMessage({ id: "h1", content: "a" })])).toBeNull();
  });

  it("puts an error ToolMessage right after the AIMessage for each call without a result", () => {
    const history = [
      new HumanMessage({ id: "h1", content: "a" }),
      callTools("ai1", "c1", "c2"),
      toolResult("c1"),
      new HumanMessage({ id: "h2", content: "b" }),
    ];

    const fixed = closeDanglingToolCalls(history) ?? [];

    expect(fixed.map((m) => [m.type, ToolMessage.isInstance(m) ? m.tool_call_id : m.id])).toEqual([
      ["human", "h1"],
      ["ai", "ai1"],
      ["tool", "c2"],
      ["tool", "c1"],
      ["human", "h2"],
    ]);
    const added = fixed[2] as ToolMessage;
    expect({ name: added.name, status: added.status, text: added.text }).toEqual({
      name: "get_ticket",
      status: "error",
      text: DANGLING_TOOL_CALL_TEXT,
    });
  });
});

describe("danglingToolCallsMiddleware", () => {
  it("is named DanglingToolCalls and has a beforeAgent hook", () => {
    const middleware = danglingToolCallsMiddleware();
    expect(middleware.name).toBe("DanglingToolCalls");
    expect(middleware.beforeAgent).toBeDefined();
  });

  it("replaces the whole message list only when a call is open", async () => {
    const hook = danglingToolCallsMiddleware().beforeAgent;
    const run = typeof hook === "function" ? hook : hook?.hook;
    if (!run) throw new Error("no beforeAgent hook");
    const call = (messages: unknown[]) =>
      (run as (state: { messages: unknown[] }, runtime: unknown) => unknown)({ messages }, {});

    const complete = [callTools("ai1", "c1"), toolResult("c1")];
    expect(await call(complete)).toBeUndefined();

    const open = [callTools("ai1", "c1"), new HumanMessage({ id: "h2", content: "b" })];
    const update = (await call(open)) as { messages: unknown[] };
    expect(update.messages[0]).toBeInstanceOf(RemoveMessage);
    expect((update.messages[0] as RemoveMessage).id).toBe(REMOVE_ALL_MESSAGES);
    expect(update.messages).toHaveLength(4);
  });
});
