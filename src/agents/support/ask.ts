import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { runTimeoutError } from "../../errors/app-error.js";
import type { ModelUsage, UsageRecorder } from "../../observability/model-usage.js";
import type { ToolContext } from "../../tools/tool-context.js";
import { type FinalAnswer, finalizeSupportAnswer } from "./finalize.js";
import type { SupportAgent } from "./support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "./support.schema.js";

export interface AskSupportAgentDeps {
  agent: SupportAgent;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  usage: UsageRecorder;
}

export interface AskSupportAgentOptions {
  requestId: string;
  signal: AbortSignal;
  recursionLimit: number;
  context: ToolContext;
}

export interface SupportTurn {
  answer: FinalAnswer;
  /** Sum over the model calls of this turn; `null` when none of them reported usage. */
  usage: ModelUsage | null;
  /** Sum over the model calls of this turn; `null` when any of them has no known cost. */
  costUsd: number | null;
  modelCalls: number;
}

/**
 * One agent turn for one user message. The caller owns the time limit through `signal`: an abort
 * after the signal timed out becomes `RUN_TIMEOUT`, whatever error the provider SDK threw.
 * S-03 adds streaming here.
 */
export async function askSupportAgent(
  deps: AskSupportAgentDeps,
  message: string,
  opts: AskSupportAgentOptions,
): Promise<SupportTurn> {
  const state = await deps.agent
    .invoke(
      { messages: [new HumanMessage(message)] },
      { signal: opts.signal, recursionLimit: opts.recursionLimit, context: opts.context },
    )
    .catch((error: unknown) => {
      throw runTimeoutError(opts.signal, error);
    });

  const replies = modelReplies(state.messages);

  let usage: ModelUsage | null = null;
  let costUsd: number | null = 0;
  for (const reply of replies) {
    const recorded = deps.usage.record(deps.spec, reply, opts.requestId);
    if (recorded.usage !== null) {
      usage = usage === null ? { ...recorded.usage } : addUsage(usage, recorded.usage);
    }
    costUsd = costUsd === null || recorded.costUsd === null ? null : costUsd + recorded.costUsd;
  }

  return {
    answer: finalizeSupportAnswer(state),
    usage,
    costUsd: replies.length === 0 ? null : costUsd,
    modelCalls: replies.length,
  };
}

/**
 * Model replies of the last turn: every AIMessage after the last user message, except the one
 * `toolStrategy` appends after a valid `support_answer` ("Returning structured response: ...").
 * That message is not a model call and has no `usage_metadata`.
 */
function modelReplies(messages: readonly BaseMessage[]): AIMessage[] {
  const lastHuman = messages.findLastIndex((m) => HumanMessage.isInstance(m));
  const replies: AIMessage[] = [];
  for (let i = lastHuman + 1; i < messages.length; i++) {
    const message = messages[i];
    if (!AIMessage.isInstance(message)) continue;
    const previous = messages[i - 1];
    if (ToolMessage.isInstance(previous) && previous.name === SUPPORT_ANSWER_TOOL) continue;
    replies.push(message);
  }
  return replies;
}

function addUsage(a: ModelUsage, b: ModelUsage): ModelUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  };
}
