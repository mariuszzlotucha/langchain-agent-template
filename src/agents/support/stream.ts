import { type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { AppError, runTimeoutError } from "../../errors/app-error.js";
import { RunUsageCollector } from "../../observability/run-usage.js";
import {
  type AskSupportAgentDeps,
  type AskSupportAgentOptions,
  logFailedRun,
  type SupportTurn,
} from "./ask.js";
import { finalizeSupportAnswer } from "./finalize.js";
import { buildSupportRunConfig } from "./run-config.js";
import { SUPPORT_ANSWER_TOOL, type SupportAnswer } from "./support.schema.js";
import { structuredOutputOutcome } from "./turn-stats.js";

/** One raw element of the agent stream: `[streamMode, data]`. */
export type SupportStreamChunk = readonly ["updates" | "messages" | "custom", unknown];

export interface StreamSupportAgentOptions extends AskSupportAgentOptions {
  /** Conversation thread (`threadIds.conversation`); the agent must have a checkpointer. */
  threadId: string;
  /** Gets every stream element in order. A throw stops the run like any other run error. */
  onChunk(chunk: SupportStreamChunk): void;
}

interface ModelRequestUpdate {
  messages?: BaseMessage[] | undefined;
  structuredResponse?: SupportAnswer | undefined;
}

interface ToolsUpdate {
  messages?: BaseMessage[] | undefined;
}

/**
 * `after_model` nodes of the tool call limits (`ToolCallLimitMiddleware`,
 * `ToolCallLimitMiddleware[<tool>]`): with `exitBehavior: "continue"` they add an error
 * `ToolMessage` for each blocked call, which the router never runs.
 */
const TOOL_CALL_LIMIT_NODE = /^ToolCallLimitMiddleware(\[[^\]]*\])?\.after_model$/;

/**
 * `askSupportAgent` through `stream`: same cost, `chat run failed` log and timeout mapping.
 * The final answer comes from the `model_request`, tool call limit and `tools` updates of the
 * stream, in arrival order, because `structuredResponse` is an untracked channel and never reaches a checkpoint; the
 * `tools` updates carry the search results whose sources the citations are checked against.
 * An abort of `signal` that is not its time limit ends as `AbortError` (`RUN_ABORTED`), whatever
 * the stream threw: a string reason becomes `new Error(reason)`, the pregel runner throws
 * `new Error("Abort")`.
 */
export async function streamSupportAgent(
  deps: AskSupportAgentDeps,
  message: string,
  opts: StreamSupportAgentOptions,
): Promise<SupportTurn> {
  const { requestId, tenantId } = opts.context;
  const collector = new RunUsageCollector({
    usage: deps.usage,
    spec: deps.spec,
    fallbackSpec: deps.fallbackSpec,
    requestId,
    logger: deps.logger,
    metrics: deps.metrics,
    ledger: deps.usageLedger,
    tenantId,
    clock: deps.clock,
  });
  const messages: BaseMessage[] = [];
  let structuredResponse: SupportAnswer | undefined;
  try {
    const stream = await deps.agent.stream(
      { messages: [new HumanMessage(message)] },
      {
        ...buildSupportRunConfig({
          context: opts.context,
          signal: opts.signal,
          recursionLimit: opts.recursionLimit,
          callbacks: [...deps.callbacks, collector],
          threadId: opts.threadId,
          versions: deps.versions,
        }),
        streamMode: ["updates", "messages", "custom"],
      },
    );
    for await (const chunk of stream) {
      const [mode, data] = chunk as SupportStreamChunk;
      if (mode === "updates") {
        const updates = data as Record<string, unknown> & {
          model_request?: ModelRequestUpdate | undefined;
          tools?: ToolsUpdate | undefined;
        };
        const update = updates.model_request;
        if (update?.messages) messages.push(...update.messages);
        if (update?.structuredResponse) structuredResponse = update.structuredResponse;
        for (const [node, limitUpdate] of Object.entries(updates)) {
          if (!TOOL_CALL_LIMIT_NODE.test(node)) continue;
          const blocked = (limitUpdate as ToolsUpdate | null | undefined)?.messages;
          if (blocked) messages.push(...blocked);
        }
        if (updates.tools?.messages) messages.push(...updates.tools.messages);
      }
      opts.onChunk([mode, data]);
    }
  } catch (error: unknown) {
    throw logFailedRun(deps, requestId, collector, abortError(opts.signal, error));
  }

  return {
    answer: finalizeSupportAnswer({ messages, structuredResponse }, { canary: deps.canary }),
    // `messages` may repeat the thread (the `model_request` update of a valid answer carries it
    // all): `structuredOutputOutcome` looks only after the last `HumanMessage`.
    structuredOutput: structuredOutputOutcome(messages, SUPPORT_ANSWER_TOOL),
    ...collector.close(),
  };
}

/**
 * `RUN_TIMEOUT` for any error of a timed-out run (the pregel runner throws `new Error("Abort")`,
 * not the signal's reason), then any other error of an aborted run as `AbortError`.
 */
function abortError(signal: AbortSignal, error: unknown): unknown {
  if (!signal.aborted) return runTimeoutError(signal, error);
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.name === "TimeoutError") {
    return new AppError("RUN_TIMEOUT", "Run timed out", undefined, { cause: error });
  }
  if (reason instanceof Error && reason.name === "AbortError") return reason;
  return new DOMException("Run aborted", "AbortError");
}
