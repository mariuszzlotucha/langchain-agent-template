import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgent } from "langchain";
import { type ToolContext, ToolContextSchema } from "../../src/tools/tool-context.js";
import { TEST_CONTEXT } from "./test-identity.js";

export interface RunToolOptions {
  /** The employee's message before the tool call; `"go"` by default. */
  userMessage?: string;
  signal?: AbortSignal;
  callbacks?: BaseCallbackHandler[];
  /** `configurable.thread_id` of the run; none by default, as in a run without a checkpointer. */
  threadId?: string;
}

/**
 * Calls `tool` once through a real agent with a fake model and returns its ToolMessage. The
 * default context is `TEST_CONTEXT`, with the roles of `TEST_IDENTITY`.
 */
export async function runToolViaAgent(
  tool: StructuredToolInterface,
  args: Record<string, unknown>,
  context: ToolContext = TEST_CONTEXT,
  options: RunToolOptions = {},
): Promise<ToolMessage> {
  const model = fakeModel()
    .respondWithTools([{ name: tool.name, args, id: "call_test" }])
    .respond(new AIMessage("done"));
  const agent = createAgent({ model, tools: [tool], contextSchema: ToolContextSchema });
  const result = await agent.invoke(
    { messages: [{ role: "user", content: options.userMessage ?? "go" }] },
    {
      context,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.callbacks === undefined ? {} : { callbacks: options.callbacks }),
      ...(options.threadId === undefined ? {} : { configurable: { thread_id: options.threadId } }),
    },
  );
  const message = result.messages.find(
    (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "call_test",
  );
  if (!message) throw new Error(`Agent produced no ToolMessage for ${tool.name}`);
  return message;
}
