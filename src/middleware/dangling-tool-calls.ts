import { AIMessage, type BaseMessage, RemoveMessage, ToolMessage } from "@langchain/core/messages";
import { REMOVE_ALL_MESSAGES } from "@langchain/langgraph";
import { createMiddleware } from "langchain";

/** Content of the `ToolMessage` that closes a tool call cut off before its result. */
export const DANGLING_TOOL_CALL_TEXT = "Wywołanie przerwane przed wynikiem.";

/**
 * The history with an error `ToolMessage` right after each `AIMessage` for every tool call that has
 * no `ToolMessage`; `null` when every call has one. Order and ids of the other messages stay.
 */
export function closeDanglingToolCalls(messages: readonly BaseMessage[]): BaseMessage[] | null {
  const answered = new Set(
    messages.flatMap((m) => (ToolMessage.isInstance(m) ? [m.tool_call_id] : [])),
  );
  let changed = false;
  const fixed: BaseMessage[] = [];
  for (const message of messages) {
    fixed.push(message);
    if (!AIMessage.isInstance(message)) continue;
    for (const call of message.tool_calls ?? []) {
      if (call.id === undefined || answered.has(call.id)) continue;
      fixed.push(
        new ToolMessage({
          tool_call_id: call.id,
          name: call.name,
          content: DANGLING_TOOL_CALL_TEXT,
          status: "error",
        }),
      );
      changed = true;
    }
  }
  return changed ? fixed : null;
}

/**
 * Closes tool calls left open in the checkpoint by a run aborted after the model asked for a tool
 * and before the tool wrote its result (client gone, shutdown, timeout). Providers reject a history
 * where an `AIMessage` with `tool_calls` is not followed by a `ToolMessage` for each call.
 * The `messages` reducer appends new messages at the end, so the fixed list replaces the whole
 * history (`RemoveMessage(REMOVE_ALL_MESSAGES)`, like the built-in summarization). A complete
 * history is left as it is.
 */
export function danglingToolCallsMiddleware() {
  return createMiddleware({
    name: "DanglingToolCalls",
    beforeAgent: (state) => {
      const fixed = closeDanglingToolCalls(state.messages);
      if (fixed === null) return undefined;
      return { messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES }), ...fixed] };
    },
  });
}
