import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import type { SupportStreamChunk } from "../../../src/agents/support/stream.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { formatSseEvent, type SseEvent } from "../../../src/api/common/sse/sse-event.js";
import { mapStreamChunk } from "../../../src/api/conversations/stream-events.js";
import {
  RUN_BUDGET_ANSWER_TEXT,
  RUN_TOKEN_BUDGET_SOURCE,
} from "../../../src/middleware/run-token-budget.js";

const fromNode = (node: string) => ({ langgraph_node: node });

describe("mapStreamChunk", () => {
  it("maps an AIMessageChunk from model_request to token", () => {
    const chunk: SupportStreamChunk = [
      "messages",
      [new AIMessageChunk("Dzień"), fromNode("model_request")],
    ];
    expect(mapStreamChunk(chunk)).toEqual([{ type: "token", data: { text: "Dzień" } }]);
  });

  it("skips an empty AIMessageChunk and a chunk from another node", () => {
    expect(
      mapStreamChunk(["messages", [new AIMessageChunk(""), fromNode("model_request")]]),
    ).toEqual([]);
    expect(mapStreamChunk(["messages", [new AIMessageChunk("x"), fromNode("tools")]])).toEqual([]);
  });

  it("skips a whole AIMessage with the structured response text", () => {
    const message = new AIMessage('Returning structured response: {"answer":"x"}');
    expect(mapStreamChunk(["messages", [message, fromNode("model_request")]])).toEqual([]);
  });

  it("sends no token for the message of a run stopped by the token budget, in messages and in updates mode", () => {
    // The budget returns a whole AIMessage, not a chunk: the client gets its text only in `final`.
    const message = new AIMessage({
      content: RUN_BUDGET_ANSWER_TEXT,
      additional_kwargs: { lc_source: RUN_TOKEN_BUDGET_SOURCE, budget_reason: "turn" },
    });
    expect(mapStreamChunk(["messages", [message, fromNode("model_request")]])).toEqual([]);
    expect(mapStreamChunk(["updates", { model_request: { messages: [message] } }])).toEqual([]);
  });

  it("skips a ToolMessage in messages mode", () => {
    const message = new ToolMessage({
      content: '{"id":"T-1001"}',
      tool_call_id: "c1",
      name: "get_ticket",
    });
    expect(mapStreamChunk(["messages", [message, fromNode("tools")]])).toEqual([]);
  });

  it("maps a per_call __interrupt__ to approval_required without args or description", () => {
    const chunk: SupportStreamChunk = [
      "updates",
      {
        __interrupt__: [
          {
            id: "int-1",
            value: {
              type: "tool_approval",
              tool_call_id: "call_1",
              name: "request_refund",
              args: { ticketId: "T-1001", amountMinor: 25000, reason: "Uszkodzony towar" },
              description: "Zwrot 250,00 zł dla T-1001.",
            },
          },
        ],
      },
    ];
    expect(mapStreamChunk(chunk)).toEqual([
      {
        type: "approval_required",
        data: {
          interruptId: "int-1",
          toolName: "request_refund",
          allowedDecisions: ["approve", "edit", "reject"],
        },
      },
    ]);
  });

  it("offers only reject for a tool outside the approval policy", () => {
    const chunk: SupportStreamChunk = [
      "updates",
      {
        __interrupt__: [
          {
            id: "int-1",
            value: {
              type: "tool_approval",
              tool_call_id: "call_1",
              name: "other",
              args: {},
              description: "",
            },
          },
        ],
      },
    ];
    expect(mapStreamChunk(chunk)).toEqual([
      {
        type: "approval_required",
        data: { interruptId: "int-1", toolName: "other", allowedDecisions: ["reject"] },
      },
    ]);
  });

  it("maps a batched HITL interrupt and an interrupt without id to []", () => {
    const batched = {
      id: "int-1",
      value: {
        actionRequests: [{ name: "request_refund", args: { amount: 25000 } }],
        reviewConfigs: [
          { actionName: "request_refund", allowedDecisions: ["approve", "edit", "reject"] },
        ],
      },
    };
    const withoutId = {
      value: {
        type: "tool_approval",
        tool_call_id: "call_1",
        name: "request_refund",
        args: {},
        description: "",
      },
    };
    expect(mapStreamChunk(["updates", { __interrupt__: [batched, withoutId] }])).toEqual([]);
  });

  it("maps a malformed __interrupt__ to []", () => {
    expect(mapStreamChunk(["updates", { __interrupt__: [{ id: 1, value: "x" }] }])).toEqual([]);
    expect(mapStreamChunk(["updates", { __interrupt__: "x" }])).toEqual([]);
  });

  it("maps tool calls from model_request to tool_call without support_answer", () => {
    const message = new AIMessage({
      content: "",
      tool_calls: [
        { id: "c1", name: "get_ticket", args: { ticketId: "T-1001" } },
        { id: "c2", name: SUPPORT_ANSWER_TOOL, args: { answer: "x" } },
      ],
    });
    expect(mapStreamChunk(["updates", { model_request: { messages: [message] } }])).toEqual([
      { type: "tool_call", data: { name: "get_ticket" } },
    ]);
  });

  it("maps only the last AIMessage of a model_request update that repeats the history", () => {
    // With `toolStrategy` the final model_request update carries the whole turn again (probe).
    const messages = [
      new HumanMessage("Status T-1001?"),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "c1", name: "get_ticket", args: { ticketId: "T-1001" } }],
      }),
      new ToolMessage({ content: "{}", tool_call_id: "c1", name: "get_ticket" }),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "c2", name: SUPPORT_ANSWER_TOOL, args: { answer: "x" } }],
      }),
      new ToolMessage({ content: "ok", tool_call_id: "c2", name: SUPPORT_ANSWER_TOOL }),
      new AIMessage('Returning structured response: {"answer":"x"}'),
    ];
    expect(mapStreamChunk(["updates", { model_request: { messages } }])).toEqual([]);
  });

  it("maps tool results without support_answer and with ok from status", () => {
    const messages = [
      new ToolMessage({ content: "{}", tool_call_id: "c1", name: "get_ticket" }),
      new ToolMessage({ content: "boom", tool_call_id: "c2", name: "get_ticket", status: "error" }),
      new ToolMessage({ content: "ok", tool_call_id: "c3", name: SUPPORT_ANSWER_TOOL }),
    ];
    expect(mapStreamChunk(["updates", { tools: { messages } }])).toEqual([
      { type: "tool_result", data: { name: "get_ticket", ok: true } },
      { type: "tool_result", data: { name: "get_ticket", ok: false } },
    ]);
  });

  it("maps a middleware node in updates to []", () => {
    expect(
      mapStreamChunk([
        "updates",
        { "ModelCallLimitMiddleware.after_model": { runModelCallCount: 1 } },
      ]),
    ).toEqual([]);
  });

  it("maps a progress payload in custom to progress", () => {
    expect(mapStreamChunk(["custom", { type: "progress", stage: "search", detail: "kb" }])).toEqual(
      [{ type: "progress", data: { stage: "search", detail: "kb" } }],
    );
    expect(mapStreamChunk(["custom", { type: "progress", stage: "search" }])).toEqual([
      { type: "progress", data: { stage: "search" } },
    ]);
  });

  it("maps a model_retry marker in custom to retry", () =>
    expect(mapStreamChunk(["custom", { type: "model_retry" }])).toEqual([
      { type: "retry", data: {} },
    ]));

  it("formats retry as an SSE frame with empty data", () =>
    expect(formatSseEvent({ type: "retry", data: {} }, 2)).toBe(
      "event: retry\nid: 2\ndata: {}\n\n",
    ));

  it("maps a malformed custom payload to []", () => {
    expect(mapStreamChunk(["custom", { type: "progress", stage: "x".repeat(41) }])).toEqual([]);
    expect(mapStreamChunk(["custom", { type: "other", stage: "s" }])).toEqual([]);
    expect(mapStreamChunk(["custom", "progress"])).toEqual([]);
  });
});

describe("formatSseEvent", () => {
  it("formats an SSE frame with event, id and JSON data", () => {
    const event: SseEvent = { type: "tool_call", data: { name: "get_ticket" } };
    expect(formatSseEvent(event, 3)).toBe(
      'event: tool_call\nid: 3\ndata: {"name":"get_ticket"}\n\n',
    );
  });
});
