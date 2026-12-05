import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { SOURCE_IDS_PER_CALL, sourceIdOffset } from "../../../src/tools/source-ids.js";
import { SOURCE_TOOL_NAMES, TOOL_NAMES } from "../../../src/tools/tool-names.js";

const search = (id: string) => ({
  name: TOOL_NAMES.searchKnowledgeBase,
  args: { query: "zwrot" },
  id,
  type: "tool_call" as const,
});
const ticket = (id: string) => ({
  name: TOOL_NAMES.getTicket,
  args: { ticketId: "T-1001" },
  id,
  type: "tool_call" as const,
});
type Call = { name: string; args: Record<string, unknown>; id: string; type: "tool_call" };
const calls = (...toolCalls: Call[]) => new AIMessage({ content: "", tool_calls: toolCalls });
const result = (id: string, name: string) =>
  new ToolMessage({ content: "x", tool_call_id: id, name });

describe("sourceIdOffset", () => {
  const messages: BaseMessage[] = [
    new HumanMessage("poprzednia tura"),
    calls(search("old")),
    result("old", TOOL_NAMES.searchKnowledgeBase),
    new HumanMessage("pytanie"),
    calls(search("c1"), ticket("t1"), search("c2")),
    result("c1", TOOL_NAMES.searchKnowledgeBase),
    result("t1", TOOL_NAMES.getTicket),
    result("c2", TOOL_NAMES.searchKnowledgeBase),
    calls(ticket("t2")),
    result("t2", TOOL_NAMES.getTicket),
    calls(search("c3")),
  ];

  it("lists search_knowledge_base as a source tool", () =>
    expect(SOURCE_TOOL_NAMES).toEqual([TOOL_NAMES.searchKnowledgeBase]));

  it("gives 20 ids to each call", () => expect(SOURCE_IDS_PER_CALL).toBe(20));

  it("numbers searches of one AIMessage in tool_calls order", () =>
    expect([sourceIdOffset(messages, "c1"), sourceIdOffset(messages, "c2")]).toEqual([20, 40]));

  it("continues in the next AIMessage; get_ticket calls between them do not count", () =>
    expect(sourceIdOffset(messages, "c3")).toBe(60));

  it("counts calls of earlier turns too, so ids are unique in the whole thread", () =>
    expect(sourceIdOffset(messages, "old")).toBe(0));

  it("gives 0 for an unknown tool call id", () => expect(sourceIdOffset(messages, "nope")).toBe(0));
});
