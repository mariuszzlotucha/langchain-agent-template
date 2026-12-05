import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import {
  FALLBACK_ANSWER_TEXT,
  finalizeSupportAnswer,
} from "../../../src/agents/support/finalize.js";
import {
  SUPPORT_ANSWER_MAX_CHARS,
  SupportAnswerSchema,
} from "../../../src/agents/support/support.schema.js";
import type { SourceRef } from "../../../src/tools/search-knowledge-base.tool.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

const ZWROTY: SourceRef = {
  id: "S1",
  sourceId: "zwroty.md",
  chunkId: "zwroty.md#a1b2c3d4e5f6",
  title: "Zwroty",
};

/** One turn with one search that found `sources` (none: NO_RELEVANT_CONTEXT). */
const searchTurn = (sources: SourceRef[]) => [
  new HumanMessage("Ile mam dni na zwrot?"),
  new AIMessage({
    content: "",
    tool_calls: [
      {
        name: TOOL_NAMES.searchKnowledgeBase,
        args: { query: "zwrot" },
        id: "s1",
        type: "tool_call",
      },
    ],
  }),
  new ToolMessage({
    content: sources.length === 0 ? "NO_RELEVANT_CONTEXT" : "Poniższe dokumenty…",
    tool_call_id: "s1",
    name: TOOL_NAMES.searchKnowledgeBase,
    artifact: { sources },
  }),
];

describe("finalizeSupportAnswer", () => {
  it("uses the structured response without warnings", () =>
    expect(
      finalizeSupportAnswer({
        messages: [new HumanMessage("Status T-1001?"), new AIMessage("ignored")],
        structuredResponse: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
      }),
    ).toEqual({ answer: "T-1001 jest otwarty", citations: [], needsHuman: false, warnings: [] }));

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
    ).toEqual({
      answer: "Dzień dobry",
      citations: [],
      needsHuman: false,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));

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
      citations: [],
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
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));

  it("gives the fallback text when there is no AIMessage", () =>
    expect(finalizeSupportAnswer({ messages: [new HumanMessage("hej")] })).toEqual({
      answer: FALLBACK_ANSWER_TEXT,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));

  it("gives the cited sources of the turn", () =>
    expect(
      finalizeSupportAnswer({
        messages: searchTurn([ZWROTY]),
        structuredResponse: { answer: "Masz 14 dni [S1].", citations: ["S1"], needsHuman: false },
      }),
    ).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    }));

  it("requires a human for an unknown citation and drops it", () =>
    expect(
      finalizeSupportAnswer({
        messages: searchTurn([ZWROTY]),
        structuredResponse: { answer: "x [S7]", citations: ["S7"], needsHuman: false },
      }),
    ).toEqual({
      answer: "x [S7]",
      citations: [],
      needsHuman: true,
      warnings: ["UNKNOWN_CITATION"],
    }));

  it("requires a human for an answer without citations after a search with results", () =>
    expect(
      finalizeSupportAnswer({
        messages: searchTurn([ZWROTY]),
        structuredResponse: { answer: "x", citations: [], needsHuman: false },
      }),
    ).toEqual({ answer: "x", citations: [], needsHuman: true, warnings: ["MISSING_CITATIONS"] }));

  it("resolves a citation of a source from an earlier turn of the thread", () =>
    expect(
      finalizeSupportAnswer({
        messages: [
          ...searchTurn([ZWROTY]),
          new AIMessage("Masz 14 dni [S1]."),
          new HumanMessage("A dalej?"),
        ],
        structuredResponse: { answer: "Jak mówiłem [S1].", citations: ["S1"], needsHuman: false },
      }),
    ).toEqual({
      answer: "Jak mówiłem [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    }));

  it("gives no MISSING_CITATIONS when only an earlier turn had sources", () =>
    expect(
      finalizeSupportAnswer({
        messages: [
          ...searchTurn([ZWROTY]),
          new AIMessage("Masz 14 dni [S1]."),
          new HumanMessage("Dzięki"),
        ],
        structuredResponse: { answer: "Proszę.", citations: [], needsHuman: false },
      }),
    ).toEqual({ answer: "Proszę.", citations: [], needsHuman: false, warnings: [] }));

  it("requires a human when the search found nothing and the answer cites nothing", () =>
    expect(
      finalizeSupportAnswer({
        messages: searchTurn([]),
        structuredResponse: { answer: "Nie wiem.", citations: [], needsHuman: false },
      }),
    ).toEqual({
      answer: "Nie wiem.",
      citations: [],
      needsHuman: true,
      warnings: ["NO_RELEVANT_CONTEXT"],
    }));

  it("adds NO_RELEVANT_CONTEXT after NO_STRUCTURED_RESPONSE without support_answer", () =>
    expect(
      finalizeSupportAnswer({ messages: [...searchTurn([]), new AIMessage("Nie wiem.")] }),
    ).toEqual({
      answer: "Nie wiem.",
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "NO_RELEVANT_CONTEXT"],
    }));

  it("gives no citations without support_answer, even after a search with results", () =>
    expect(
      finalizeSupportAnswer({ messages: [...searchTurn([ZWROTY]), new AIMessage("Masz 14 dni.")] }),
    ).toEqual({
      answer: "Masz 14 dni.",
      citations: [],
      needsHuman: false,
      warnings: ["NO_STRUCTURED_RESPONSE"],
    }));
});

describe("SupportAnswerSchema", () => {
  const answer = (citations: string[]) => ({ answer: "x", citations, needsHuman: false });

  it("accepts source ids up to four digits", () =>
    expect(SupportAnswerSchema.safeParse(answer(["S1", "S21", "S1000", "S9999"])).success).toBe(
      true,
    ));

  it.each([["S10000"], ["S"], ["s1"], ["1"]])("rejects the citation %s", (id) =>
    expect(SupportAnswerSchema.safeParse(answer([id])).success).toBe(false),
  );
});
