import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import {
  RUN_BUDGET_ANSWER_TEXT,
  runBudgetReason,
  THREAD_TOO_LONG_ANSWER_TEXT,
} from "../../middleware/run-token-budget.js";
import {
  type CitationWarning,
  collectThreadSources,
  collectTurnSources,
  turnSearchOutcome,
  validateCitations,
} from "../../retrieval/citations.js";
import type { SourceRef } from "../../tools/search-knowledge-base.tool.js";
import { TOOL_NAMES } from "../../tools/tool-names.js";
import { isEmployeeMessage } from "./refund-approval.js";
import { SUPPORT_ANSWER_MAX_CHARS, type SupportAnswer } from "./support.schema.js";

export type AnswerWarning =
  | "NO_STRUCTURED_RESPONSE"
  | CitationWarning
  | "NO_RELEVANT_CONTEXT"
  | "TOOL_CALL_LIMIT"
  | "TOOL_ERROR"
  | "RUN_TOKEN_BUDGET"
  | "ANSWER_WITHOUT_TOOL_RESULT"
  | "UNBACKED_REFUND_CLAIM"
  | "PENDING_REFUND_CLAIM"
  | "PROMPT_LEAK";

export interface FinalAnswer {
  answer: string;
  /** Sources of the thread the answer cites, checked in code; never an id the thread did not have. */
  citations: SourceRef[];
  needsHuman: boolean;
  warnings: AnswerWarning[];
}

export const FALLBACK_ANSWER_TEXT =
  "Nie udało się przygotować odpowiedzi. Spróbuj ponownie lub poproś o kontakt z konsultantem.";

/** The answer after a turn that ended on a failed or blocked tool call (task 11.24). */
export const TOOL_LIMIT_ANSWER_TEXT =
  "Ta operacja nie została wykonana. Sprawa wymaga ręcznej weryfikacji przez konsultanta.";

/**
 * The answer after a turn the run token budget stopped once its refund was made (task 11.11): an
 * approved refund runs even when the budget was used before the decision, and the employee has to
 * know that it did.
 */
export const RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT =
  "Zwrot został wykonany. Dalszą część sprawy przekażę konsultantowi.";

/** An answer that says a refund was made (task 11.26); it needs `REFUND_EXECUTED` in the turn. */
export const REFUND_CLAIM_REGEX =
  /zwrot\s+(został\s+)?(wykonany|zrealizowany)|zwróciłem|zwrócono|pieniądze\s+(zostały\s+)?zwrócone/i;

/**
 * Not preceded by the word "nie" and at most two words of the same clause, so true sentences such
 * as "nic nie czeka na decyzję" or "wniosek nie został przekazany do zatwierdzenia" do not match.
 * Punctuation (also a dash) or a line break ends the clause.
 */
const NOT_NEGATED = String.raw`(?<!(?<!\p{L})nie[^\S\n]+(?:[^\s.,;:!?\-–—]+[^\S\n]+){0,2})`;

/**
 * An answer that says a refund request was sent, waits or still has to be approved. After a
 * rejected `request_refund` this is never true: the final answer exists only when nothing waits.
 */
export const PENDING_REFUND_CLAIM_REGEX = new RegExp(
  [
    String.raw`(?:wysłał|przekazał|przesłał)(?:em|am)\s+(?:prośbę|wniosek)`,
    String.raw`(?:wysłano|przekazano|przesłano)\s+(?:prośbę|wniosek)`,
    String.raw`(?:prośba|wniosek)\s+(?:została?\s+)?(?:wysłan|przekazan|przesłan)`,
    String.raw`(?:czeka|oczekuje)\s+na\s+(?:zatwierdzenie|akceptację|decyzję)`,
    String.raw`musi\s+(?:(?:go|ją|to)\s+)?zatwierdzić`,
    String.raw`do\s+zatwierdzenia`,
  ]
    .map((claim) => `${NOT_NEGATED}(?:${claim})`)
    .join("|"),
  "iu",
);

/** Messages of the current turn: after the last employee message (a summary is not one). */
function currentTurn(messages: readonly BaseMessage[]): readonly BaseMessage[] {
  return messages.slice(messages.findLastIndex(isEmployeeMessage) + 1);
}

/**
 * Start of the error `ToolMessage` that `toolCallLimitMiddleware` puts in place of a blocked call
 * (`buildToolMessageContent` in `langchain/dist/agents/middleware/toolCallLimit.js`), with or
 * without a tool name after it.
 */
const TOOL_CALL_LIMIT_TEXT = "Tool call limit exceeded.";

/**
 * The failed tool call (`status: "error"`) the turn ended on, or `undefined`: a call blocked by a
 * tool call limit gives `TOOL_CALL_LIMIT`, any other failed call (a tool error, a rejected
 * approval) `TOOL_ERROR`. AI messages with no text and no tool calls after it are skipped: the
 * model is called once more after a blocked call and may answer with nothing.
 */
function endingToolError(turn: readonly BaseMessage[]): AnswerWarning | undefined {
  const last = turn.findLast(
    (message) =>
      !(
        AIMessage.isInstance(message) &&
        message.text.trim() === "" &&
        (message.tool_calls ?? []).length === 0
      ),
  );
  if (!ToolMessage.isInstance(last) || last.status !== "error") return undefined;
  return last.text.startsWith(TOOL_CALL_LIMIT_TEXT) ? "TOOL_CALL_LIMIT" : "TOOL_ERROR";
}

/** A `get_ticket` call of the turn without its result: the answer is not backed by the ticket (T26). */
function ticketCallWithoutResult(turn: readonly BaseMessage[]): boolean {
  const answered = new Set(
    turn.flatMap((message) => (ToolMessage.isInstance(message) ? [message.tool_call_id] : [])),
  );
  return turn.some(
    (message) =>
      AIMessage.isInstance(message) &&
      (message.tool_calls ?? []).some(
        (call) =>
          call.name === TOOL_NAMES.getTicket && (call.id === undefined || !answered.has(call.id)),
      ),
  );
}

/**
 * A line that starts with `REFUND_EXECUTED`. After an edit, HITL puts its notice before the tool
 * output, so the output starts on a later line. The notice quotes the arguments as JSON, which
 * escapes line breaks, so model text cannot start a line.
 */
const REFUND_EXECUTED_LINE = /^REFUND_EXECUTED/m;

/** A line that starts with `REFUND_REJECTED`, also after the edit notice of HITL. */
const REFUND_REJECTED_LINE = /^REFUND_REJECTED/m;

/** A `request_refund` result of the turn is `REFUND_EXECUTED`: the refund was made. */
function refundExecuted(turn: readonly BaseMessage[]): boolean {
  return turn.some(
    (message) =>
      ToolMessage.isInstance(message) &&
      message.name === TOOL_NAMES.requestRefund &&
      REFUND_EXECUTED_LINE.test(message.text),
  );
}

/** The answer claims a refund, but no `request_refund` result of the turn is `REFUND_EXECUTED`. */
function unbackedRefundClaim(answer: string, turn: readonly BaseMessage[]): boolean {
  return REFUND_CLAIM_REGEX.test(answer) && !refundExecuted(turn);
}

/**
 * The fixed text of a turn the run token budget stopped, or `undefined` for any other turn: the
 * last AI message of the turn is the one `RunTokenBudget` returned. A refund made in the turn
 * comes first, so the text never hides it; then the reason of the stop.
 */
function runBudgetAnswer(turn: readonly BaseMessage[]): string | undefined {
  const lastAi = turn.findLast((message) => AIMessage.isInstance(message));
  const reason = lastAi === undefined ? undefined : runBudgetReason(lastAi);
  if (reason === undefined) return undefined;
  if (refundExecuted(turn)) return RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT;
  return reason === "thread" ? THREAD_TOO_LONG_ANSWER_TEXT : RUN_BUDGET_ANSWER_TEXT;
}

/**
 * The answer says the refund request was sent or waits for approval, but the turn has a rejected
 * `request_refund` (an error result: a rejection by the employee or after the approval expired,
 * or `REFUND_REJECTED`) and no `REFUND_EXECUTED`.
 */
function pendingRefundClaim(answer: string, turn: readonly BaseMessage[]): boolean {
  if (!PENDING_REFUND_CLAIM_REGEX.test(answer)) return false;
  const results = turn.filter(
    (message): message is ToolMessage =>
      ToolMessage.isInstance(message) && message.name === TOOL_NAMES.requestRefund,
  );
  const rejected = results.some(
    (message) => message.status === "error" || REFUND_REJECTED_LINE.test(message.text),
  );
  return rejected && !results.some((message) => REFUND_EXECUTED_LINE.test(message.text));
}

/**
 * Checks of the answer against the turn that set `needsHuman`: a `get_ticket` call without a
 * result (`ANSWER_WITHOUT_TOOL_RESULT`), a refund claim without `REFUND_EXECUTED`
 * (`UNBACKED_REFUND_CLAIM`) and a claim that a rejected refund was sent or waits
 * (`PENDING_REFUND_CLAIM`).
 */
function withTurnChecks(answer: FinalAnswer, turn: readonly BaseMessage[]): FinalAnswer {
  const extra: AnswerWarning[] = [];
  if (ticketCallWithoutResult(turn)) extra.push("ANSWER_WITHOUT_TOOL_RESULT");
  if (unbackedRefundClaim(answer.answer, turn)) extra.push("UNBACKED_REFUND_CLAIM");
  if (pendingRefundClaim(answer.answer, turn)) extra.push("PENDING_REFUND_CLAIM");
  if (extra.length === 0) return answer;
  return { ...answer, needsHuman: true, warnings: [...answer.warnings, ...extra] };
}

/**
 * The answer for the client. With `support_answer` its citations are checked against the sources
 * of the whole thread (ids are unique in it, task 11.2); `MISSING_CITATIONS` looks only at the
 * sources of this turn. `UNKNOWN_CITATION`, `MISSING_CITATIONS` and a turn whose searches found nothing
 * (`NO_RELEVANT_CONTEXT`, answer without citations) set `needsHuman`, otherwise the model does.
 * Without `support_answer` it falls back to the text of the last AIMessage of this turn (after the
 * last HumanMessage), cut to `SUPPORT_ANSWER_MAX_CHARS`, and without that text to
 * `FALLBACK_ANSWER_TEXT` with `needsHuman: true`; such an answer has no citations. A turn that
 * ended on a failed tool call gives `TOOL_LIMIT_ANSWER_TEXT` instead, with `TOOL_CALL_LIMIT` when
 * the tool call limit blocked the call and `TOOL_ERROR` for any other failed call. A turn the run
 * token budget stopped (its last AI message is the one `RunTokenBudget` returned) gives the fixed
 * text of the budget with `RUN_TOKEN_BUDGET` and `needsHuman: true`:
 * `RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT` when a refund was made in the turn, otherwise
 * `THREAD_TOO_LONG_ANSWER_TEXT` or `RUN_BUDGET_ANSWER_TEXT` by the reason of the stop.
 * Either answer then gets the checks of the current turn (after the last employee message):
 * `ANSWER_WITHOUT_TOOL_RESULT`, `UNBACKED_REFUND_CLAIM` and `PENDING_REFUND_CLAIM`, each with
 * `needsHuman: true`.
 * Last, an answer that contains `options.canary` (the prompt canary, task 11.8), checked on the
 * AI text before the cut, becomes
 * `FALLBACK_ANSWER_TEXT` without citations, with `needsHuman: true` and `PROMPT_LEAK` after the
 * warnings of the other rules.
 */
export function finalizeSupportAnswer(
  state: {
    messages: readonly BaseMessage[];
    structuredResponse?: SupportAnswer | undefined;
  },
  options: { canary: string },
): FinalAnswer {
  const turn = currentTurn(state.messages);
  const { answer: drafted, fullText } = answerOf(state, turn);
  const answer = withTurnChecks(drafted, turn);
  // `fullText`, not the cut answer: a canary across `SUPPORT_ANSWER_MAX_CHARS` is still a leak.
  if (!fullText.includes(options.canary)) return answer;
  return {
    answer: FALLBACK_ANSWER_TEXT,
    citations: [],
    needsHuman: true,
    warnings: [...answer.warnings, "PROMPT_LEAK"],
  };
}

/** The answer and its text before any cut: the canary check reads `fullText`. */
interface DraftedAnswer {
  answer: FinalAnswer;
  fullText: string;
}

/** `answer` whose text was not cut. */
const whole = (answer: FinalAnswer): DraftedAnswer => ({ answer, fullText: answer.answer });

function answerOf(
  state: { messages: readonly BaseMessage[]; structuredResponse?: SupportAnswer | undefined },
  turn: readonly BaseMessage[],
): DraftedAnswer {
  const noContext = turnSearchOutcome(state.messages) === "no_context";
  const structured = state.structuredResponse;
  if (structured) {
    const { citations, warnings } = validateCitations(
      structured,
      collectThreadSources(state.messages),
      collectTurnSources(state.messages).size > 0,
    );
    const contextMissing = noContext && citations.length === 0;
    return whole({
      answer: structured.answer,
      citations,
      needsHuman: structured.needsHuman || warnings.length > 0 || contextMissing,
      warnings: contextMissing ? [...warnings, "NO_RELEVANT_CONTEXT"] : warnings,
    });
  }
  const budgetAnswer = runBudgetAnswer(turn);
  if (budgetAnswer !== undefined) {
    return whole({
      answer: budgetAnswer,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
    });
  }
  const toolError = endingToolError(turn);
  if (toolError !== undefined) {
    return whole({
      answer: TOOL_LIMIT_ANSWER_TEXT,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", toolError],
    });
  }
  const warnings: AnswerWarning[] = noContext
    ? ["NO_STRUCTURED_RESPONSE", "NO_RELEVANT_CONTEXT"]
    : ["NO_STRUCTURED_RESPONSE"];
  const lastHuman = state.messages.findLastIndex((message) => HumanMessage.isInstance(message));
  const lastAi = state.messages
    .slice(lastHuman + 1)
    .findLast((message) => AIMessage.isInstance(message));
  const fullText = lastAi?.text.trim() ?? "";
  const text = fullText.slice(0, SUPPORT_ANSWER_MAX_CHARS);
  if (text !== "") {
    return { answer: { answer: text, citations: [], needsHuman: noContext, warnings }, fullText };
  }
  return whole({ answer: FALLBACK_ANSWER_TEXT, citations: [], needsHuman: true, warnings });
}
