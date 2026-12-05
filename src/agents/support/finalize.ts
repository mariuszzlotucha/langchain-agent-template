import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { SupportAnswer } from "./support.schema.js";

export type AnswerWarning = "NO_STRUCTURED_RESPONSE";

export interface FinalAnswer {
  answer: string;
  needsHuman: boolean;
  warnings: AnswerWarning[];
}

export const FALLBACK_ANSWER_TEXT =
  "Nie udało się przygotować odpowiedzi. Spróbuj ponownie lub poproś o kontakt z konsultantem.";

/**
 * The answer for the client. Without `support_answer` it falls back to the text of the last
 * AIMessage, and without that text to `FALLBACK_ANSWER_TEXT` with `needsHuman: true`.
 */
export function finalizeSupportAnswer(state: {
  messages: readonly BaseMessage[];
  structuredResponse?: SupportAnswer | undefined;
}): FinalAnswer {
  const structured = state.structuredResponse;
  if (structured)
    return { answer: structured.answer, needsHuman: structured.needsHuman, warnings: [] };
  const lastAi = state.messages.findLast((message) => AIMessage.isInstance(message));
  const text = lastAi?.text.trim() ?? "";
  if (text !== "") return { answer: text, needsHuman: false, warnings: ["NO_STRUCTURED_RESPONSE"] };
  return { answer: FALLBACK_ANSWER_TEXT, needsHuman: true, warnings: ["NO_STRUCTURED_RESPONSE"] };
}
