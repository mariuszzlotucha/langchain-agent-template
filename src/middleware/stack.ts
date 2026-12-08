import { getRetryable } from "@langchain/core/errors";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ToolInputParsingException } from "@langchain/core/tools";
import {
  type AnyAgentMiddleware,
  type HumanInTheLoopMiddlewareConfig,
  humanInTheLoopMiddleware,
  type InterruptOnConfig,
  type ModelCallLimitMiddlewareConfig,
  type ModelRetryMiddlewareConfig,
  modelCallLimitMiddleware,
  modelFallbackMiddleware,
  modelRetryMiddleware,
  type ToolCallLimitConfig,
  ToolInvocationError,
  type ToolRetryMiddlewareConfig,
  toolCallLimitMiddleware,
  toolRetryMiddleware,
  type WhenPredicate,
} from "langchain";
import { createRefundApprovalDescription } from "../agents/support/approval-description.js";
import { APPROVAL_POLICY } from "../agents/support/approval-policy.js";
import { refundNeedsApproval } from "../agents/support/refund-approval.js";
import { MODEL_RETRY } from "../config/model-retry.js";
import type { RefundPolicy } from "../domain/refund.js";
import { AppError } from "../errors/app-error.js";
import type { TicketRepository } from "../ports/ticket-repository.js";
import { TOOL_NAMES } from "../tools/tool-names.js";
import { type Circuit, type CircuitLabel, circuitBreakerMiddleware } from "./circuit-breaker.js";
import { modelAttemptResetMiddleware } from "./model-attempt-reset.js";
import { piiRedactionMiddleware } from "./pii-redaction.js";
import { runLimitResetMiddleware } from "./run-limit-reset.js";
import { type OnRunBudgetExceeded, runTokenBudgetMiddleware } from "./run-token-budget.js";
import { type OnToolError, toolErrorSanitizerMiddleware } from "./tool-error-sanitizer.js";

export const SUPPORT_LIMITS = {
  modelRunLimit: 8,
  modelThreadLimit: 200,
  toolRunLimit: 12,
  /** Calls of `request_refund` per run; a second try after a rejection is blocked (task 11.24). */
  refundRunLimit: 1,
} as const;

export type SupportLimits = { [K in keyof typeof SUPPORT_LIMITS]: number };

/** What the stack needs to gate `request_refund`; only the agent with a checkpointer gets it. */
export interface RefundApprovalDeps {
  policy: RefundPolicy;
  tickets: TicketRepository;
  /** Tools whose output is untrusted (MCP, task 11.15); the core passes an empty set. */
  untrustedToolNames: ReadonlySet<string>;
}

/**
 * `humanInTheLoopMiddleware` in `per_call` mode for `request_refund` (task 5.3, ADR 0004). `when`
 * runs again on resume, so it reads only the call and the message history: the same predicate as
 * `approvedBy` in the tool. The interrupt value is `{ type: "tool_approval", ... }`.
 */
function refundApprovalMiddleware(deps: RefundApprovalDeps) {
  const policy = APPROVAL_POLICY[TOOL_NAMES.requestRefund];
  if (policy === undefined) throw new Error("APPROVAL_POLICY has no request_refund");
  const when: WhenPredicate = (request) =>
    refundNeedsApproval({
      messages: request.state.messages,
      ticketId: String(request.toolCall.args.ticketId),
      amountMinor: Number(request.toolCall.args.amountMinor),
      policy: deps.policy,
      untrustedToolNames: deps.untrustedToolNames,
    });
  const config: { interruptMode: "per_call"; interruptOn: Record<string, InterruptOnConfig> } = {
    interruptMode: "per_call",
    interruptOn: {
      [TOOL_NAMES.requestRefund]: {
        allowedDecisions: [...policy.allowedDecisions],
        when,
        description: createRefundApprovalDescription({
          tickets: deps.tickets,
          policy: deps.policy,
        }),
      },
    },
  };
  // Typed from zod/v3 like the limits: under exactOptionalPropertyTypes the config type collapses
  // to `never` (ustalenie 55), so the checked object above is cast. Runtime is unaffected.
  return humanInTheLoopMiddleware(config as HumanInTheLoopMiddlewareConfig);
}

/** Waits between retries of the model and of the tools; tests pass a few ms. */
export interface RetryDelays {
  initialDelayMs: number;
  maxDelayMs: number;
}

/**
 * HTTP statuses a model call is not retried on: the same list as `STATUS_NO_RETRY` of
 * `AsyncCaller` in `@langchain/core` (bad request, auth, not found, conflict, too large).
 */
const NO_RETRY_STATUS: ReadonlySet<number> = new Set([
  400, 401, 402, 403, 404, 405, 406, 407, 409, 413,
]);

/**
 * Error of an aborted run: the client went away (`AbortError`) or `RUN_TIMEOUT_MS` passed
 * (`TimeoutError`). `raceWithSignal` rejects with the signal's reason, which our services set to a
 * `DOMException` with one of these names.
 */
function isAbortError(error: Error): boolean {
  return error.name === "AbortError" || error.name === "TimeoutError";
}

/**
 * `retryOn` of `modelRetryMiddleware`. An aborted run is never retried. The retryable marker comes
 * only from `AsyncCaller`; an SDK that does not go through it (or `fakeModel()`) leaves it unset,
 * so the status decides then: `status` (OpenAI, Anthropic) or `statusCode` (OpenRouter). An error
 * without a status is retried. `ModelAttemptReset` marks any error after an abort as not retryable.
 */
export function isRetryableModelError(error: Error): boolean {
  if (isAbortError(error)) return false;
  const marked = getRetryable(error);
  if (marked !== undefined) return marked;
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  const code = status ?? statusCode;
  return !(typeof code === "number" && NO_RETRY_STATUS.has(code));
}

/**
 * Cuts a provider's `retryAfterMs` (e.g. `Retry-After` of a 429) to `initialDelayMs`.
 * `modelRetryMiddleware` reads it from the error right after `retryOn` and waits
 * `max(backoff, retryAfterMs)`, so a 60 s hint would outlast `RUN_TIMEOUT_MS` and the fallback
 * would never run. Capped at the first backoff wait, the hint never makes a wait longer than the
 * backoff that `worstCaseModelCallMs` (`src/config/model-retry.ts`) already counts. The price: a
 * retry may come sooner than the provider asked and fail again, and then the fallback answers.
 */
function capRetryAfter(error: Error, capMs: number): void {
  const hinted = error as Error & { retryAfterMs?: unknown };
  if (typeof hinted.retryAfterMs === "number" && hinted.retryAfterMs > capMs) {
    hinted.retryAfterMs = capMs;
  }
}

/**
 * `retryOn` of `toolRetryMiddleware`: an `AppError` is a decision of the app (not found, forbidden,
 * invalid input) and invalid arguments fail the same way again, so neither is retried. Nor is an
 * aborted run.
 */
function isRetryableToolError(error: Error): boolean {
  return !(
    isAbortError(error) ||
    error instanceof AppError ||
    ToolInvocationError.isInstance(error) ||
    error instanceof ToolInputParsingException
  );
}

/**
 * Names of the model circuits for `onTransition`: the main model is `primary`, the fallback model
 * (when there is one) `fallback`. Any other model instance of a request is `unknown`.
 */
function circuitLabels(
  primaryModel: BaseChatModel,
  fallbackModel: BaseChatModel | null | undefined,
): ReadonlyMap<object, CircuitLabel> {
  const labels = new Map<object, CircuitLabel>([[primaryModel, "primary"]]);
  if (fallbackModel != null) labels.set(fallbackModel, "fallback");
  return labels;
}

/**
 * Middleware of the support agent, in order. With `refund`, `runTokenBudget`, `fallbackModel` and
 * `breaker`: `RunLimitReset`, `PiiRedaction`, `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware`,
 * `ToolCallLimitMiddleware[request_refund]`, `HumanInTheLoopMiddleware`, `RunTokenBudget`,
 * `modelFallbackMiddleware`, `CircuitBreaker`, `modelRetryMiddleware`, `ModelAttemptReset`,
 * `ToolErrorSanitizer`, `toolRetryMiddleware`. Without `fallbackModel` there is no
 * `modelFallbackMiddleware`; without `refund` no refund limit and no HITL; without `breaker` no
 * `CircuitBreaker`; without `runTokenBudget` no `RunTokenBudget`. `RunLimitReset` goes
 * first (task 11.1). PII redaction comes next, before the limits, so the refund approval (`when`
 * of HITL) and every model call see the redacted messages: an amount the phone rule hides is no
 * longer an amount the employee ordered, so the refund waits for a human. `PiiRedaction` adds one
 * graph node (`beforeModel`) per model call (ustalenie 87).
 *
 * In `wrapModelCall` and `wrapToolCall` the first middleware in the array is the outermost
 * (ustalenia 1 and 2). Fallback wraps retry, so the main model gets 3 attempts and then the
 * fallback model gets 3; retry before fallback would give the main model a single attempt.
 * Retry uses `onFailure: "error"`: with `"continue"` it returns a "Model call failed" message and
 * the fallback never runs. `ModelAttemptReset` sits inside retry and sees every failed attempt.
 *
 * `CircuitBreaker` sits between fallback and retry (task 11.10). Outside retry, one failure of the
 * circuit is a model call that lost all its attempts, not a single attempt, and an open circuit
 * ends the call without any attempt or wait. Inside fallback, the `CircuitOpenError` of the main
 * model's circuit is an error the fallback catches, so the call goes straight to the fallback
 * model. The circuit is keyed by the model instance of the request: the fallback model has a
 * circuit of its own, labelled `fallback`, and the main model's is labelled `primary`.
 *
 * `RunTokenBudget` (task 11.11) is the first middleware with `wrapModelCall`, so the outermost:
 * after HITL (or the tool limit without `refund`) and right before the fallback (or the circuit
 * breaker or retry when those are missing). Over the budget it returns a message instead of
 * calling the model, and that stop must not pass through retry, the fallback model or the circuit:
 * inside them it would be retried, answered by the fallback model or counted as a model result.
 * The returned message still passes `afterModel` of `ModelCallLimitMiddleware`, so it counts as a
 * model call of the run and of the thread.
 *
 * With `refund`, the refund limit (`ToolCallLimitMiddleware[request_refund]`) and HITL come after
 * the general tool limit. The limits act in `afterModel` and HITL in `per_call` mode only in
 * `wrapToolCall`, so a refund call is counted before it waits, and the count survives the resume.
 * In `wrapToolCall` the order is HITL, `ToolErrorSanitizer`, `toolRetryMiddleware`: the sanitizer
 * never sees the interrupt, retries see the raw error, and only the final failure reaches the model
 * as a fixed text. Tool retry rethrows (`onFailure: "error"`) and covers only the read tools:
 * `request_refund` is never retried.
 */
export function createSupportMiddlewareStack(deps: {
  limits?: Partial<SupportLimits> | undefined;
  /** Gets the original error of each failed tool call; the model sees only `TOOL_ERROR`. */
  onToolError?: OnToolError | undefined;
  /** Gates `request_refund`; leave it out for an agent without the tool or a checkpointer. */
  refund?: RefundApprovalDeps | undefined;
  /** Answers after the main model's last failed attempt; `null` or unset: no fallback. */
  fallbackModel?: BaseChatModel | null | undefined;
  /** Default: `MODEL_RETRY`. */
  retryDelays?: RetryDelays | undefined;
  /**
   * Circuit of the model calls and the agent's main model, which names its circuit `primary`.
   * The caller owns the circuit, so several agents can share one. Unset: no breaker.
   */
  breaker?: { circuit: Circuit; primaryModel: BaseChatModel } | undefined;
  /**
   * Tokens the model replies of one turn may use before the turn ends with a fixed text, and the
   * hook that gets each stop. Unset: no budget.
   */
  runTokenBudget?: { maxTokens: number; onExceeded?: OnRunBudgetExceeded | undefined } | undefined;
}): readonly AnyAgentMiddleware[] {
  const limits: SupportLimits = { ...SUPPORT_LIMITS, ...deps.limits };
  const delays: RetryDelays = deps.retryDelays ?? {
    initialDelayMs: MODEL_RETRY.initialDelayMs,
    maxDelayMs: MODEL_RETRY.maxDelayMs,
  };
  // "error", not "end": the client gets RUN_LIMIT_EXCEEDED, not the English limit text (ustalenie 31).
  const modelLimits: { runLimit: number; threadLimit: number; exitBehavior: "error" } = {
    runLimit: limits.modelRunLimit,
    threadLimit: limits.modelThreadLimit,
    exitBehavior: "error",
  };
  const toolLimits: { runLimit: number; exitBehavior: "continue" } = {
    runLimit: limits.toolRunLimit,
    exitBehavior: "continue",
  };
  const refundLimits: { toolName: string; runLimit: number; exitBehavior: "continue" } = {
    toolName: TOOL_NAMES.requestRefund,
    runLimit: limits.refundRunLimit,
    exitBehavior: "continue",
  };
  const modelRetry: {
    maxRetries: number;
    backoffFactor: number;
    initialDelayMs: number;
    maxDelayMs: number;
    onFailure: "error";
    retryOn: (error: Error) => boolean;
  } = {
    maxRetries: MODEL_RETRY.maxRetries,
    backoffFactor: MODEL_RETRY.backoffFactor,
    ...delays,
    onFailure: "error",
    retryOn: (error) => {
      capRetryAfter(error, delays.initialDelayMs);
      return isRetryableModelError(error);
    },
  };
  const toolRetry: {
    maxRetries: number;
    tools: string[];
    backoffFactor: number;
    initialDelayMs: number;
    maxDelayMs: number;
    onFailure: "error";
    retryOn: (error: Error) => boolean;
  } = {
    maxRetries: 2,
    tools: [TOOL_NAMES.searchKnowledgeBase, TOOL_NAMES.getTicket],
    backoffFactor: MODEL_RETRY.backoffFactor,
    ...delays,
    onFailure: "error",
    retryOn: isRetryableToolError,
  };
  // The built-in limits and retries are typed from zod/v3 schemas. Under exactOptionalPropertyTypes
  // their config types collapse to `never` and the middleware is not assignable to
  // AnyAgentMiddleware (ustalenie 55), so the checked objects above and the stack are cast.
  // Runtime is unaffected.
  return [
    runLimitResetMiddleware(),
    piiRedactionMiddleware(),
    modelCallLimitMiddleware(modelLimits as ModelCallLimitMiddlewareConfig),
    toolCallLimitMiddleware(toolLimits as ToolCallLimitConfig),
    ...(deps.refund === undefined
      ? []
      : [
          toolCallLimitMiddleware(refundLimits as ToolCallLimitConfig),
          refundApprovalMiddleware(deps.refund),
        ]),
    ...(deps.runTokenBudget === undefined ? [] : [runTokenBudgetMiddleware(deps.runTokenBudget)]),
    ...(deps.fallbackModel == null ? [] : [modelFallbackMiddleware(deps.fallbackModel)]),
    ...(deps.breaker === undefined
      ? []
      : [
          circuitBreakerMiddleware({
            circuit: deps.breaker.circuit,
            labels: circuitLabels(deps.breaker.primaryModel, deps.fallbackModel),
          }),
        ]),
    modelRetryMiddleware(modelRetry as ModelRetryMiddlewareConfig),
    modelAttemptResetMiddleware(),
    toolErrorSanitizerMiddleware({ onToolError: deps.onToolError }),
    toolRetryMiddleware(toolRetry as ToolRetryMiddlewareConfig),
  ] as unknown as readonly AnyAgentMiddleware[];
}
