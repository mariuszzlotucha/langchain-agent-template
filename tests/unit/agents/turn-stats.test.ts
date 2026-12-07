import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { structuredOutputOutcome } from "../../../src/agents/support/turn-stats.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

const answerCall = (id: string) =>
  new AIMessage({
    content: "",
    tool_calls: [
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer: "ok", citations: [], needsHuman: false },
        id,
        type: "tool_call",
      },
    ],
  });

/** The `ToolMessage` `toolStrategy` adds for a valid answer: `status` stays `undefined`. */
const validAnswer = (id: string) =>
  new ToolMessage({
    content: "Returning structured response",
    tool_call_id: id,
    name: SUPPORT_ANSWER_TOOL,
  });

/** The `ToolMessage` of `structuredAnswerRetryMiddleware` for an invalid answer. */
const invalidAnswer = (id: string) =>
  new ToolMessage({
    content: `TOOL_ERROR: invalid arguments for ${SUPPORT_ANSWER_TOOL}.`,
    tool_call_id: id,
    name: SUPPORT_ANSWER_TOOL,
    status: "error",
  });

describe("structuredOutputOutcome", () => {
  it("gives valid_first_try for a valid first answer", () => {
    const messages = [new HumanMessage("Pytanie"), answerCall("a1"), validAnswer("a1")];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("valid_first_try");
  });

  it("gives valid_after_retry for a valid answer after an invalid one", () => {
    const messages = [
      new HumanMessage("Pytanie"),
      answerCall("a1"),
      invalidAnswer("a1"),
      answerCall("a2"),
      validAnswer("a2"),
    ];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("valid_after_retry");
  });

  it("gives missing when every answer was invalid", () => {
    const messages = [
      new HumanMessage("Pytanie"),
      answerCall("a1"),
      invalidAnswer("a1"),
      answerCall("a2"),
      invalidAnswer("a2"),
    ];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("missing");
  });

  it("gives missing for a turn without an answer call", () => {
    const messages = [new HumanMessage("Pytanie"), new AIMessage("Tekst bez narzędzia")];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("missing");
  });

  it("looks only at the current turn: an invalid attempt of an earlier turn does not count", () => {
    const messages = [
      new HumanMessage("Pierwsze"),
      answerCall("a1"),
      invalidAnswer("a1"),
      answerCall("a2"),
      validAnswer("a2"),
      new HumanMessage("Drugie"),
      answerCall("a3"),
      validAnswer("a3"),
    ];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("valid_first_try");
  });

  it("ignores tool results of other tools, also failed ones", () => {
    const messages = [
      new HumanMessage("Pytanie"),
      new ToolMessage({
        content: "TOOL_ERROR",
        tool_call_id: "t1",
        name: TOOL_NAMES.getTicket,
        status: "error",
      }),
      answerCall("a1"),
      validAnswer("a1"),
    ];
    expect(structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL)).toBe("valid_first_try");
  });
});
