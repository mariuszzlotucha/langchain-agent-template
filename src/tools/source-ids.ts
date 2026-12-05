import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { SOURCE_TOOL_NAMES } from "./tool-names.js";

/** Ids per source tool call: at least the largest `RETRIEVAL_TOP_K` (20). */
export const SOURCE_IDS_PER_CALL = 20;

/**
 * First source number of one source tool call minus one (task 11.2). Source tool calls of the
 * whole thread (all AIMessages in `messages`, earlier turns included) are counted in message order
 * and `tool_calls` order; the call at index `i` gets `S{i * 20 + 1}` … `S{i * 20 + 20}`. The
 * checkpointer keeps earlier turns' documents in context, so ids must not repeat across turns.
 * Unknown `toolCallId` → 0.
 */
export function sourceIdOffset(messages: readonly BaseMessage[], toolCallId: string): number {
  const callIds = messages
    .flatMap((message) => (AIMessage.isInstance(message) ? (message.tool_calls ?? []) : []))
    .filter((call) => SOURCE_TOOL_NAMES.includes(call.name))
    .map((call) => call.id);
  const index = callIds.indexOf(toolCallId);
  return index === -1 ? 0 : index * SOURCE_IDS_PER_CALL;
}
