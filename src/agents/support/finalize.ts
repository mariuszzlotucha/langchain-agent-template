import { AIMessage, type BaseMessage, HumanMessage } from "@langchain/core/messages";
import {
  type CitationWarning,
  collectThreadSources,
  collectTurnSources,
  turnSearchOutcome,
  validateCitations,
} from "../../retrieval/citations.js";
import type { SourceRef } from "../../tools/search-knowledge-base.tool.js";
import { SUPPORT_ANSWER_MAX_CHARS, type SupportAnswer } from "./support.schema.js";

export type AnswerWarning = "NO_STRUCTURED_RESPONSE" | CitationWarning | "NO_RELEVANT_CONTEXT";

export interface FinalAnswer {
  answer: string;
  /** Sources of the thread the answer cites, checked in code; never an id the thread did not have. */
  citations: SourceRef[];
  needsHuman: boolean;
  warnings: AnswerWarning[];
}

export const FALLBACK_ANSWER_TEXT =
  "Nie udało się przygotować odpowiedzi. Spróbuj ponownie lub poproś o kontakt z konsultantem.";

/**
 * The answer for the client. With `support_answer` its citations are checked against the sources
 * of the whole thread (ids are unique in it, task 11.2); `MISSING_CITATIONS` looks only at the
 * sources of this turn. `UNKNOWN_CITATION`, `MISSING_CITATIONS` and a turn whose searches found nothing
 * (`NO_RELEVANT_CONTEXT`, answer without citations) set `needsHuman`, otherwise the model does.
 * Without `support_answer` it falls back to the text of the last AIMessage of this turn (after the
 * last HumanMessage), cut to `SUPPORT_ANSWER_MAX_CHARS`, and without that text to
 * `FALLBACK_ANSWER_TEXT` with `needsHuman: true`; such an answer has no citations.
 */
export function finalizeSupportAnswer(state: {
  messages: readonly BaseMessage[];
  structuredResponse?: SupportAnswer | undefined;
}): FinalAnswer {
  const noContext = turnSearchOutcome(state.messages) === "no_context";
  const structured = state.structuredResponse;
  if (structured) {
    const { citations, warnings } = validateCitations(
      structured,
      collectThreadSources(state.messages),
      collectTurnSources(state.messages).size > 0,
    );
    const contextMissing = noContext && citations.length === 0;
    return {
      answer: structured.answer,
      citations,
      needsHuman: structured.needsHuman || warnings.length > 0 || contextMissing,
      warnings: contextMissing ? [...warnings, "NO_RELEVANT_CONTEXT"] : warnings,
    };
  }
  const warnings: AnswerWarning[] = noContext
    ? ["NO_STRUCTURED_RESPONSE", "NO_RELEVANT_CONTEXT"]
    : ["NO_STRUCTURED_RESPONSE"];
  const lastHuman = state.messages.findLastIndex((message) => HumanMessage.isInstance(message));
  const lastAi = state.messages
    .slice(lastHuman + 1)
    .findLast((message) => AIMessage.isInstance(message));
  const text = (lastAi?.text.trim() ?? "").slice(0, SUPPORT_ANSWER_MAX_CHARS);
  if (text !== "") return { answer: text, citations: [], needsHuman: noContext, warnings };
  return { answer: FALLBACK_ANSWER_TEXT, citations: [], needsHuman: true, warnings };
}
