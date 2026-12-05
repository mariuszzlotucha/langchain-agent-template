import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import {
  FALLBACK_ANSWER_TEXT,
  finalizeSupportAnswer,
} from "../../../src/agents/support/finalize.js";
import { SUPPORT_ANSWER_MAX_CHARS } from "../../../src/agents/support/support.schema.js";

describe("finalizeSupportAnswer", () => {
  it("uses the structured response without warnings", () =>
    expect(
      finalizeSupportAnswer({
        messages: [new HumanMessage("Status T-1001?"), new AIMessage("ignored")],
        structuredResponse: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
      }),
    ).toEqual({ answer: "T-1001 jest otwarty", needsHuman: false, warnings: [] }));

  it("keeps needsHuman from the structured response", () =>
    expect(
      finalizeSupportAnswer({
        messages: [],
        structuredResponse: { answer: "Przekazuję", citations: [], needsHuman: true },
      }).needsHuman,
    ).toBe(true));

  it("falls back to the text of the last AIMessage with a warning", () =>
    expect(
      finalizeSupportAnswer({
        messages: [new HumanMessage("hej"), new AIMessage("stara"), new AIMessage("Dzień dobry")],
      }),
    ).toEqual({ answer: "Dzień dobry", needsHuman: false, warnings: ["NO_STRUCTURED_RESPONSE"] }));

  it("gives the fallback text when the last AIMessage has no text", () =>
    expect(
      finalizeSupportAnswer({
        messages: [
          new HumanMessage("hej"),
          new AIMessage("wcześniejsza"),
          new AIMessage({
            content: "",
            tool_calls: [{ name: "get_ticket", args: { ticketId: "T-1001" }, id: "c1" }],
          }),
          new ToolMessage({ content: "Tool call limit exceeded.", tool_call_id: "c1" }),
        ],
      }),
    ).toEqual({
      answer: FALLBACK_ANSWER_TEXT,
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));

  it("cuts the fallback text to the schema limit of support_answer", () =>
    expect(
      finalizeSupportAnswer({
        messages: [
          new HumanMessage("hej"),
          new AIMessage("a".repeat(SUPPORT_ANSWER_MAX_CHARS + 1)),
        ],
      }).answer,
    ).toHaveLength(SUPPORT_ANSWER_MAX_CHARS));

  it("does not use a model reply from before the last user message", () =>
    expect(
      finalizeSupportAnswer({
        messages: [
          new HumanMessage("pierwsza tura"),
          new AIMessage("odpowiedź z poprzedniej tury"),
          new HumanMessage("druga tura"),
        ],
      }),
    ).toEqual({
      answer: FALLBACK_ANSWER_TEXT,
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));

  it("gives the fallback text when there is no AIMessage", () =>
    expect(finalizeSupportAnswer({ messages: [new HumanMessage("hej")] })).toEqual({
      answer: FALLBACK_ANSWER_TEXT,
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));
});
