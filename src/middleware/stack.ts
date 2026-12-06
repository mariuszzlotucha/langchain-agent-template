import {
  type AnyAgentMiddleware,
  type HumanInTheLoopMiddlewareConfig,
  humanInTheLoopMiddleware,
  type InterruptOnConfig,
  type ModelCallLimitMiddlewareConfig,
  modelCallLimitMiddleware,
  type ToolCallLimitConfig,
  toolCallLimitMiddleware,
  type WhenPredicate,
} from "langchain";
import { createRefundApprovalDescription } from "../agents/support/approval-description.js";
import { APPROVAL_POLICY } from "../agents/support/approval-policy.js";
import { refundNeedsApproval } from "../agents/support/refund-approval.js";
import type { RefundPolicy } from "../domain/refund.js";
import type { TicketRepository } from "../ports/ticket-repository.js";
import { TOOL_NAMES } from "../tools/tool-names.js";
import { runLimitResetMiddleware } from "./run-limit-reset.js";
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

/**
 * Middleware of the support agent, in order. Target order: the table in task 5.3
 * (`docs/plan-implementacji/etap-05-agent.md`) with `RunLimitReset` first (task 11.1). Later
 * slices add their middleware here in that order. `ToolErrorSanitizer` is not in the table: it
 * goes after `humanInTheLoopMiddleware` (#12) and before `toolRetryMiddleware` (#13), so retries
 * see the raw error and only the final failure reaches the model as a fixed text.
 *
 * With `refund`, the refund limit (`ToolCallLimitMiddleware[request_refund]`) and HITL come after
 * the general tool limit. The limits act in `afterModel` and HITL in `per_call` mode only in
 * `wrapToolCall`, so a refund call is counted before it waits, and the count survives the resume.
 * HITL goes before `ToolErrorSanitizer`: in `wrapToolCall` the first middleware is the outermost,
 * so the sanitizer never sees the interrupt.
 */
export function createSupportMiddlewareStack(deps: {
  limits?: Partial<SupportLimits> | undefined;
  /** Gets the original error of each failed tool call; the model sees only `TOOL_ERROR`. */
  onToolError?: OnToolError | undefined;
  /** Gates `request_refund`; leave it out for an agent without the tool or a checkpointer. */
  refund?: RefundApprovalDeps | undefined;
}): readonly AnyAgentMiddleware[] {
  const limits: SupportLimits = { ...SUPPORT_LIMITS, ...deps.limits };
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
  // The built-in limits are typed from zod/v3 schemas. Under exactOptionalPropertyTypes their config
  // types collapse to `never` and the middleware is not assignable to AnyAgentMiddleware
  // (ustalenie 55), so the checked objects above and the stack are cast. Runtime is unaffected.
  return [
    runLimitResetMiddleware(),
    modelCallLimitMiddleware(modelLimits as ModelCallLimitMiddlewareConfig),
    toolCallLimitMiddleware(toolLimits as ToolCallLimitConfig),
    ...(deps.refund === undefined
      ? []
      : [
          toolCallLimitMiddleware(refundLimits as ToolCallLimitConfig),
          refundApprovalMiddleware(deps.refund),
        ]),
    toolErrorSanitizerMiddleware({ onToolError: deps.onToolError }),
  ] as unknown as readonly AnyAgentMiddleware[];
}
