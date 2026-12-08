import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { toTranscript } from "../../../src/agents/support/transcript.js";
import {
  RUN_BUDGET_ANSWER_TEXT,
  RUN_TOKEN_BUDGET_SOURCE,
} from "../../../src/middleware/run-token-budget.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

const answerCall = (answer: string) =>
  new AIMessage({
    content: "",
    tool_calls: [
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer, citations: [], needsHuman: false },
        id: "a1",
        type: "tool_call",
      },
    ],
  });

describe("toTranscript", () => {
  it("keeps employee messages and answers, without tool calls, results or the closing message", () => {
    const messages = [
      new HumanMessage("Status T-1001?"),
      new AIMessage({
        content: "",
        tool_calls: [
          { name: TOOL_NAMES.getTicket, args: { ticketId: "T-1001" }, id: "g1", type: "tool_call" },
        ],
      }),
      new ToolMessage({ content: '{"status":"open"}', tool_call_id: "g1", name: "get_ticket" }),
      answerCall("T-1001 jest otwarty."),
      new ToolMessage({ content: "{}", tool_call_id: "a1", name: SUPPORT_ANSWER_TOOL }),
      new AIMessage('Returning structured response: {"answer":"T-1001 jest otwarty."}'),
      new HumanMessage("Dzięki"),
      new AIMessage("Proszę bardzo."),
      new AIMessage(""),
    ];

    expect(toTranscript(messages)).toEqual([
      { role: "user", text: "Status T-1001?" },
      { role: "assistant", text: "T-1001 jest otwarty." },
      { role: "user", text: "Dzięki" },
      { role: "assistant", text: "Proszę bardzo." },
    ]);
  });

  it("shows the text of a run stopped by the token budget as an assistant message", () => {
    const messages = [
      new HumanMessage("Status T-1001?"),
      new AIMessage({
        content: "",
        tool_calls: [
          { name: TOOL_NAMES.getTicket, args: { ticketId: "T-1001" }, id: "g1", type: "tool_call" },
        ],
      }),
      new ToolMessage({ content: '{"status":"open"}', tool_call_id: "g1", name: "get_ticket" }),
      new AIMessage({
        content: RUN_BUDGET_ANSWER_TEXT,
        additional_kwargs: { lc_source: RUN_TOKEN_BUDGET_SOURCE, budget_reason: "turn" },
      }),
    ];

    expect(toTranscript(messages)).toEqual([
      { role: "user", text: "Status T-1001?" },
      { role: "assistant", text: RUN_BUDGET_ANSWER_TEXT },
    ]);
  });

  it("leaves out a conversation summary", () => {
    const summary = new HumanMessage({
      content: "Podsumowanie rozmowy",
      additional_kwargs: { lc_source: "summarization" },
    });
    expect(toTranscript([summary, new HumanMessage("Cześć")])).toEqual([
      { role: "user", text: "Cześć" },
    ]);
  });
});
