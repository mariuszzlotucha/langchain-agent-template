import {
  type AnyAgentMiddleware,
  type ModelCallLimitMiddlewareConfig,
  modelCallLimitMiddleware,
  type ToolCallLimitConfig,
  toolCallLimitMiddleware,
} from "langchain";
import { runLimitResetMiddleware } from "./run-limit-reset.js";
import { type OnToolError, toolErrorSanitizerMiddleware } from "./tool-error-sanitizer.js";

export const SUPPORT_LIMITS = {
  modelRunLimit: 8,
  modelThreadLimit: 200,
  toolRunLimit: 12,
} as const;

export type SupportLimits = { [K in keyof typeof SUPPORT_LIMITS]: number };

/**
 * Middleware of the support agent, in order. Target order: the table in task 5.3
 * (`docs/plan-implementacji/etap-05-agent.md`) with `RunLimitReset` first (task 11.1). Later
 * slices add their middleware here in that order. `ToolErrorSanitizer` is not in the table: it
 * goes after `humanInTheLoopMiddleware` (#12) and before `toolRetryMiddleware` (#13), so retries
 * see the raw error and only the final failure reaches the model as a fixed text.
 */
export function createSupportMiddlewareStack(deps: {
  limits?: Partial<SupportLimits> | undefined;
  /** Gets the original error of each failed tool call; the model sees only `TOOL_ERROR`. */
  onToolError?: OnToolError | undefined;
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
  // The built-in limits are typed from zod/v3 schemas. Under exactOptionalPropertyTypes their config
  // types collapse to `never` and the middleware is not assignable to AnyAgentMiddleware
  // (ustalenie 55), so the checked objects above and the stack are cast. Runtime is unaffected.
  return [
    runLimitResetMiddleware(),
    modelCallLimitMiddleware(modelLimits as ModelCallLimitMiddlewareConfig),
    toolCallLimitMiddleware(toolLimits as ToolCallLimitConfig),
    toolErrorSanitizerMiddleware({ onToolError: deps.onToolError }),
  ] as unknown as readonly AnyAgentMiddleware[];
}
