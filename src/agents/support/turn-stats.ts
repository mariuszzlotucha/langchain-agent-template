import { type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { StructuredOutputOutcome } from "../../ports/metrics.js";

/**
 * Whether the structured answer of the current turn (after the last `HumanMessage`) came on the
 * first try. A `ToolMessage` named `toolName` with `status: "error"` is an invalid attempt
 * (`structuredAnswerRetryMiddleware`); one without it is the valid answer (`toolStrategy` leaves
 * `status` `undefined`). The cut is required: the stream's `model_request` update of a valid
 * answer carries the whole thread, so earlier turns may repeat in `messages`.
 */
export function structuredOutputOutcome(
  messages: readonly BaseMessage[],
  toolName: string,
): StructuredOutputOutcome {
  const turn = messages.slice(
    messages.findLastIndex((message) => HumanMessage.isInstance(message)) + 1,
  );
  let invalid = false;
  for (const message of turn) {
    if (!ToolMessage.isInstance(message) || message.name !== toolName) continue;
    if (message.status === "error") invalid = true;
    else return invalid ? "valid_after_retry" : "valid_first_try";
  }
  return "missing";
}
