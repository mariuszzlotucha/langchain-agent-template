import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { type AnyAgentMiddleware, createAgent, toolStrategy } from "langchain";
import type { Circuit } from "../../middleware/circuit-breaker.js";
import { danglingToolCallsMiddleware } from "../../middleware/dangling-tool-calls.js";
import type { OnRunBudgetExceeded } from "../../middleware/run-token-budget.js";
import {
  createSupportMiddlewareStack,
  type RetryDelays,
  type SupportLimits,
} from "../../middleware/stack.js";
import { structuredAnswerRetryMiddleware } from "../../middleware/structured-answer-retry.js";
import type { OnToolError } from "../../middleware/tool-error-sanitizer.js";
import type { Retriever } from "../../ports/retriever.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import type { RequestRefundToolDeps } from "../../tools/request-refund.tool.js";
import { ToolContextSchema } from "../../tools/tool-context.js";
import { buildSystemPrompt, SUPPORT_SYSTEM_PROMPT } from "./support.prompt.js";
import { SUPPORT_ANSWER_TOOL, SupportAnswerSchema } from "./support.schema.js";
import { createSupportTools } from "./support.tools.js";

export interface SupportAgentDeps {
  model: BaseChatModel;
  /** Prompt canary (`promptCanary`) put in the system prompt by `buildSystemPrompt`. */
  canary: string;
  tickets: TicketRepository;
  /** Knowledge base search of `search_knowledge_base`. */
  retriever: Retriever;
  /** Estimated tokens of fragments one search returns; default `DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS`. */
  maxContextTokens?: number | undefined;
  checkpointer?: BaseCheckpointSaver | undefined;
  limits?: Partial<SupportLimits> | undefined;
  /** The core logs the original tool errors through it. */
  onToolError?: OnToolError | undefined;
  /**
   * `request_refund` behind `humanInTheLoopMiddleware` (ADR 0004). Only for an agent that runs on
   * a checkpointer, its own or the platform's (`platformManagedPersistence`): an agent without one
   * cannot wait for an approval, so `/v1/chat` gets no refunds.
   */
  refund?: RequestRefundToolDeps | undefined;
  /** Answers after the main model's last failed attempt (`FALLBACK_MODEL`); `null`: none. */
  fallbackModel?: BaseChatModel | null | undefined;
  /** Waits between model and tool retries; default `MODEL_RETRY`. Tests pass a few ms. */
  retryDelays?: RetryDelays | undefined;
  /**
   * Circuit breaker of the model calls, built outside so several agents can share one: the core
   * gives the same circuit to both of its agents. Unset: the stack has no breaker.
   */
  circuit?: Circuit | undefined;
  /**
   * Tokens the model replies of one turn may use (`RUN_TOKEN_BUDGET`); the next model call is
   * replaced by a fixed text, which `finalizeSupportAnswer` gives with `needsHuman`. `onExceeded`
   * gets each stop. Unset: the stack has no budget.
   */
  runTokenBudget?: { maxTokens: number; onExceeded?: OnRunBudgetExceeded | undefined } | undefined;
}

/** The core builds it once; tests pass their own model and checkpointer. */
export function createSupportAgent(deps: SupportAgentDeps) {
  // The answer retry goes last (innermost) and replaces the built-in retry of toolStrategy,
  // which breaks with afterModel middleware (ustalenie 56). Closing tool calls left open by an
  // aborted run goes first, before the limits, so no model call sees a broken history (ustalenie 71).
  const middleware: readonly AnyAgentMiddleware[] = [
    danglingToolCallsMiddleware(),
    ...createSupportMiddlewareStack({
      limits: deps.limits,
      onToolError: deps.onToolError,
      fallbackModel: deps.fallbackModel,
      retryDelays: deps.retryDelays,
      runTokenBudget: deps.runTokenBudget,
      breaker:
        deps.circuit === undefined
          ? undefined
          : { circuit: deps.circuit, primaryModel: deps.model },
      refund:
        deps.refund === undefined
          ? undefined
          : {
              policy: deps.refund.policy,
              tickets: deps.tickets,
              untrustedToolNames: deps.refund.untrustedToolNames,
            },
    }),
    structuredAnswerRetryMiddleware({ toolName: SUPPORT_ANSWER_TOOL, schema: SupportAnswerSchema }),
  ];
  return createAgent({
    name: "support",
    model: deps.model,
    tools: createSupportTools({
      tickets: deps.tickets,
      retriever: deps.retriever,
      refund: deps.refund,
      maxContextTokens: deps.maxContextTokens,
    }),
    systemPrompt: buildSystemPrompt(SUPPORT_SYSTEM_PROMPT, deps.canary),
    middleware,
    responseFormat: toolStrategy(SupportAnswerSchema, { handleError: false }),
    contextSchema: ToolContextSchema,
    ...(deps.checkpointer ? { checkpointer: deps.checkpointer } : {}),
  });
}

export type SupportAgent = ReturnType<typeof createSupportAgent>;
