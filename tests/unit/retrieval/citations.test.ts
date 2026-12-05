import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import {
  collectThreadSources,
  collectTurnSources,
  turnSearchOutcome,
  validateCitations,
} from "../../../src/retrieval/citations.js";
import type { SourceRef } from "../../../src/tools/search-knowledge-base.tool.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

const ref = (id: string): SourceRef => ({
  id,
  sourceId: `${id.toLowerCase()}.md`,
  chunkId: `${id.toLowerCase()}.md#000000000000`,
  title: `Tytuł ${id}`,
});

/** Sources of a turn as `collectTurnSources` returns them. */
const sources = (ids: string[]) => new Map(ids.map((id) => [id, ref(id)]));

const searchCall = (id: string) =>
  new AIMessage({
    content: "",
    tool_calls: [
      { name: TOOL_NAMES.searchKnowledgeBase, args: { query: "zwrot" }, id, type: "tool_call" },
    ],
  });

const searchResult = (callId: string, ids: string[]) =>
  new ToolMessage({
    content: ids.length === 0 ? "NO_RELEVANT_CONTEXT" : "Poniższe dokumenty…",
    tool_call_id: callId,
    name: TOOL_NAMES.searchKnowledgeBase,
    artifact: { sources: ids.map(ref) },
  });

const ticketResult = (callId: string) =>
  new ToolMessage({
    content: "{}",
    tool_call_id: callId,
    name: TOOL_NAMES.getTicket,
    artifact: { sources: [ref("S5")] },
  });

describe("collectTurnSources", () => {
  it("collects sources of search results after the last HumanMessage, in order", () => {
    const messages: BaseMessage[] = [
      new HumanMessage("stara tura"),
      searchCall("old"),
      searchResult("old", ["S1"]),
      new HumanMessage("nowa tura"),
      searchCall("c1"),
      searchResult("c1", ["S1", "S2"]),
      ticketResult("t1"),
      searchCall("c2"),
      searchResult("c2", ["S21"]),
    ];
    const collected = collectTurnSources(messages);
    expect([...collected.keys()]).toEqual(["S1", "S2", "S21"]);
    expect(collected.get("S2")).toEqual(ref("S2"));
  });

  it("ignores a search result without a valid artifact", () =>
    expect(
      collectTurnSources([
        new HumanMessage("x"),
        new ToolMessage({
          content: "TOOL_ERROR",
          tool_call_id: "c1",
          name: TOOL_NAMES.searchKnowledgeBase,
        }),
      ]).size,
    ).toBe(0));
});

describe("collectThreadSources", () => {
  it("collects sources of search results of every turn, in order", () => {
    const messages: BaseMessage[] = [
      new HumanMessage("stara tura"),
      searchCall("old"),
      searchResult("old", ["S1"]),
      new HumanMessage("nowa tura"),
      searchCall("c1"),
      searchResult("c1", ["S21", "S22"]),
      ticketResult("t1"),
    ];
    const collected = collectThreadSources(messages);
    expect([...collected.keys()]).toEqual(["S1", "S21", "S22"]);
    expect(collected.get("S1")).toEqual(ref("S1"));
  });
});

describe("turnSearchOutcome", () => {
  it("is not_called without a search in this turn", () =>
    expect(
      turnSearchOutcome([
        new HumanMessage("stara"),
        searchCall("old"),
        searchResult("old", ["S1"]),
        new HumanMessage("nowa"),
        ticketResult("t1"),
      ]),
    ).toBe("not_called"));

  it("is no_context when every search returned NO_RELEVANT_CONTEXT", () =>
    expect(
      turnSearchOutcome([new HumanMessage("x"), searchResult("c1", []), searchResult("c2", [])]),
    ).toBe("no_context"));

  it("is found when any search returned documents", () =>
    expect(
      turnSearchOutcome([
        new HumanMessage("x"),
        searchResult("c1", []),
        searchResult("c2", ["S21"]),
      ]),
    ).toBe("found"));
});

describe("validateCitations", () => {
  it("maps known citations to their sources in the answer's order, without repeats", () =>
    expect(
      validateCitations(
        { answer: "x [S2] [S1]", citations: ["S2", "S1", "S2"], needsHuman: false },
        sources(["S1", "S2"]),
      ),
    ).toEqual({ citations: [ref("S2"), ref("S1")], warnings: [] }));

  it("drops an unknown citation with UNKNOWN_CITATION", () =>
    expect(
      validateCitations(
        { answer: "x [S7]", citations: ["S7"], needsHuman: false },
        sources(["S1"]),
      ),
    ).toEqual({ citations: [], warnings: ["UNKNOWN_CITATION"] }));

  it("keeps the known citations next to an unknown one", () =>
    expect(
      validateCitations(
        { answer: "x", citations: ["S1", "S7"], needsHuman: false },
        sources(["S1"]),
      ),
    ).toEqual({ citations: [ref("S1")], warnings: ["UNKNOWN_CITATION"] }));

  it("gives MISSING_CITATIONS for no citations when the turn has sources", () =>
    expect(
      validateCitations({ answer: "x", citations: [], needsHuman: false }, sources(["S1"])),
    ).toEqual({ citations: [], warnings: ["MISSING_CITATIONS"] }));

  it("gives no MISSING_CITATIONS when only earlier turns have sources", () =>
    expect(
      validateCitations({ answer: "x", citations: [], needsHuman: false }, sources(["S1"]), false),
    ).toEqual({ citations: [], warnings: [] }));

  it("gives no warning for no citations without sources", () =>
    expect(
      validateCitations({ answer: "x", citations: [], needsHuman: false }, sources([])),
    ).toEqual({ citations: [], warnings: [] }));
});
