import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgent } from "langchain";
import { type ToolContext, ToolContextSchema } from "../../src/tools/tool-context.js";
import { TEST_CONTEXT } from "./test-identity.js";

/** Calls `tool` once through a real agent with a fake model and returns its ToolMessage. */
export async function runToolViaAgent(
  tool: StructuredToolInterface,
  args: Record<string, unknown>,
  context: ToolContext = TEST_CONTEXT,
): Promise<ToolMessage> {
  const model = fakeModel()
    .respondWithTools([{ name: tool.name, args, id: "call_test" }])
    .respond(new AIMessage("done"));
  const agent = createAgent({ model, tools: [tool], contextSchema: ToolContextSchema });
  const result = await agent.invoke({ messages: [{ role: "user", content: "go" }] }, { context });
  const message = result.messages.find(
    (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "call_test",
  );
  if (!message) throw new Error(`Agent produced no ToolMessage for ${tool.name}`);
  return message;
}
