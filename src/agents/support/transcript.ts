import { AIMessage, type BaseMessage, ToolMessage } from "@langchain/core/messages";
import { FALLBACK_ANSWER_TEXT } from "./finalize.js";
import { isEmployeeMessage } from "./refund-approval.js";
import { SUPPORT_ANSWER_TOOL } from "./support.schema.js";

/** One line of a conversation as the client sees it: no tool calls and no tool results. */
export interface TranscriptEntry {
  role: "user" | "assistant";
  text: string;
}

/**
 * A conversation thread as text (task 5.4). An employee message is `user`; a conversation summary
 * is not one (`isEmployeeMessage`). An `AIMessage` with a `support_answer` call is `assistant`
 * with the call's `answer`; an `AIMessage` with text and no tool calls is `assistant` with that
 * text. Tool calls, tool results and empty replies are left out, and so is the closing
 * `AIMessage` that `toolStrategy` adds after the `support_answer` result ("Returning structured
 * response: …", ustalenie 67): it repeats the answer. An `assistant` entry whose text contains
 * `options.canary` (the prompt canary, task 11.8) shows `FALLBACK_ANSWER_TEXT` instead, as
 * `finalizeSupportAnswer` does; `user` entries stay as they are.
 */
export function toTranscript(
  messages: readonly BaseMessage[],
  options: { canary: string },
): TranscriptEntry[] {
  const assistant = (text: string): TranscriptEntry => ({
    role: "assistant",
    text: text.includes(options.canary) ? FALLBACK_ANSWER_TEXT : text,
  });
  const entries: TranscriptEntry[] = [];
  let previous: BaseMessage | undefined;
  for (const message of messages) {
    const afterAnswer = ToolMessage.isInstance(previous) && previous.name === SUPPORT_ANSWER_TOOL;
    previous = message;
    if (isEmployeeMessage(message)) {
      entries.push({ role: "user", text: message.text });
      continue;
    }
    if (!AIMessage.isInstance(message)) continue;
    const calls = message.tool_calls ?? [];
    const answer = calls.find((call) => call.name === SUPPORT_ANSWER_TOOL)?.args.answer;
    if (typeof answer === "string") {
      entries.push(assistant(answer));
    } else if (calls.length === 0 && !afterAnswer && message.text.trim() !== "") {
      entries.push(assistant(message.text));
    }
  }
  return entries;
}
