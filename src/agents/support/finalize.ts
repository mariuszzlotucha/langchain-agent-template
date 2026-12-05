import { AIMessage, type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { SUPPORT_ANSWER_MAX_CHARS, type SupportAnswer } from "./support.schema.js";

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
 * AIMessage of this turn (after the last HumanMessage), cut to `SUPPORT_ANSWER_MAX_CHARS`, and
 * without that text to `FALLBACK_ANSWER_TEXT` with `needsHuman: true`.
 */
export function finalizeSupportAnswer(state: {
  messages: readonly BaseMessage[];
  structuredResponse?: SupportAnswer | undefined;
}): FinalAnswer {
  const structured = state.structuredResponse;
  if (structured)
    return { answer: structured.answer, needsHuman: structured.needsHuman, warnings: [] };
  const lastHuman = state.messages.findLastIndex((message) => HumanMessage.isInstance(message));
  const lastAi = state.messages
    .slice(lastHuman + 1)
    .findLast((message) => AIMessage.isInstance(message));
  const text = (lastAi?.text.trim() ?? "").slice(0, SUPPORT_ANSWER_MAX_CHARS);
  if (text !== "") return { answer: text, needsHuman: false, warnings: ["NO_STRUCTURED_RESPONSE"] };
  return { answer: FALLBACK_ANSWER_TEXT, needsHuman: true, warnings: ["NO_STRUCTURED_RESPONSE"] };
}
