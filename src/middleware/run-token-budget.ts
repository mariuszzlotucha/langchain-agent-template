import {
  AIMessage,
  type BaseMessage,
  type StandardMessageStructure,
} from "@langchain/core/messages";
import { createMiddleware } from "langchain";
import { isEmployeeMessage } from "../agents/support/refund-approval.js";
import { ToolContextSchema } from "../tools/tool-context.js";

/** The answer of a turn whose model replies used the run token budget (task 11.11). */
export const RUN_BUDGET_ANSWER_TEXT =
  "Ta sprawa wymaga więcej pracy, niż pozwala limit jednej odpowiedzi. Przekażę ją konsultantowi.";

/** The answer of a turn whose first model reply alone used the budget: the thread is too long. */
export const THREAD_TOO_LONG_ANSWER_TEXT =
  "Ta rozmowa jest za długa, żeby ją kontynuować. Zacznij nową rozmowę albo przekaż sprawę konsultantowi.";

/**
 * `additional_kwargs.lc_source` of the message the budget returns. The agent overwrites `name` of
 * a returned message with its own name, so the marker is here, like the one of a summary
 * (`isEmployeeMessage`).
 */
export const RUN_TOKEN_BUDGET_SOURCE = "run_token_budget";

/**
 * Why the budget stopped the turn: `thread` when the first model reply of the turn already used
 * the budget (the history of the thread is too long), `turn` when several replies did.
 */
export type RunBudgetReason = "turn" | "thread";

export interface RunBudgetExceededInfo {
  /** From the run context; `undefined` when the run has no valid context. */
  requestId: string | undefined;
  /** From the run context; `undefined` when the run has no valid context. */
  tenantId: string | undefined;
  /** Input and output tokens of the model replies of the turn. */
  usedTokens: number;
  maxTokens: number;
  /** Model replies of the turn. */
  modelCalls: number;
  reason: RunBudgetReason;
}

export type OnRunBudgetExceeded = (info: RunBudgetExceededInfo) => void;

/** The reason in a message the budget returned, or `undefined` for any other message. */
export function runBudgetReason(message: BaseMessage): RunBudgetReason | undefined {
  if (!AIMessage.isInstance(message)) return undefined;
  if (message.additional_kwargs?.lc_source !== RUN_TOKEN_BUDGET_SOURCE) return undefined;
  const reason = message.additional_kwargs.budget_reason;
  return reason === "turn" || reason === "thread" ? reason : undefined;
}

/**
 * Stops a turn before the next model call once the model replies of the turn used `maxTokens`
 * tokens (task 11.11). The use is counted from the messages: `usage_metadata.input_tokens +
 * output_tokens` of every AI message after the last employee message, so it needs no counter in
 * the state and covers the part of a turn after an approval. A reply without `usage_metadata`
 * counts as 0. Every model call sends the whole thread, so the use of a turn grows with the
 * history: when the first reply of a turn alone reaches the budget, the reason is `thread`.
 *
 * Over the budget the model is not called. The middleware returns an AI message without tool
 * calls, which ends the run the usual way, with `RUN_BUDGET_ANSWER_TEXT` or
 * `THREAD_TOO_LONG_ANSWER_TEXT` and the marker `RUN_TOKEN_BUDGET_SOURCE`; `finalizeSupportAnswer`
 * turns it into the answer with `needsHuman`. It has only `wrapModelCall`, so it adds no graph
 * node. It must be the outermost `wrapModelCall` of the stack (before fallback, circuit breaker
 * and retry), or the stop would be retried, sent to the fallback model or counted by the circuit.
 *
 * `onExceeded` gets each stop with `requestId` and `tenantId` of the run context. An error it
 * throws is ignored, so the run still ends with the fixed text.
 */
export function runTokenBudgetMiddleware(options: {
  maxTokens: number;
  onExceeded?: OnRunBudgetExceeded | undefined;
}) {
  return createMiddleware({
    name: "RunTokenBudget",
    wrapModelCall: async (request, handler) => {
      const replies = turnReplies(request.messages);
      const usedTokens = replies.reduce((sum, reply) => sum + tokensOf(reply), 0);
      if (usedTokens < options.maxTokens) return handler(request);
      const reason: RunBudgetReason = replies.length === 1 ? "thread" : "turn";
      const context = ToolContextSchema.safeParse(request.runtime.context);
      try {
        options.onExceeded?.({
          requestId: context.data?.requestId,
          tenantId: context.data?.tenantId,
          usedTokens,
          maxTokens: options.maxTokens,
          modelCalls: replies.length,
          reason,
        });
      } catch {
        // A failing hook (metrics, a broken log stream) must not change how the run ends.
      }
      return new AIMessage({
        content: reason === "thread" ? THREAD_TOO_LONG_ANSWER_TEXT : RUN_BUDGET_ANSWER_TEXT,
        additional_kwargs: { lc_source: RUN_TOKEN_BUDGET_SOURCE, budget_reason: reason },
      });
    },
  });
}

/** The default `AIMessage` types `usage_metadata` as never; the standard structure types it. */
type ModelReply = AIMessage<StandardMessageStructure>;

/** AI messages of the current turn: after the last employee message (a summary is not one). */
function turnReplies(messages: readonly BaseMessage[]): ModelReply[] {
  return messages
    .slice(messages.findLastIndex(isEmployeeMessage) + 1)
    .filter((message): message is ModelReply => AIMessage.isInstance(message));
}

function tokensOf(reply: ModelReply): number {
  const usage = reply.usage_metadata;
  return usage === undefined ? 0 : countOf(usage.input_tokens) + countOf(usage.output_tokens);
}

/**
 * A token count a provider sent, or 0 when it is not a count: a missing field, NaN, Infinity or a
 * negative number. NaN would fail the `<` check and stop every turn; a negative number would hide
 * the tokens of later replies.
 */
function countOf(tokens: number | undefined): number {
  return typeof tokens === "number" && Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
}
