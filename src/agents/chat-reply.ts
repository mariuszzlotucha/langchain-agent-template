import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage } from "@langchain/core/messages";
import { runTimeoutError } from "../errors/app-error.js";
import type { ModelUsage, UsageRecorder } from "../observability/model-usage.js";

export interface ChatReplyDeps {
  model: BaseChatModel;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  usage: UsageRecorder;
}

export interface ChatReply {
  reply: string;
  usage: ModelUsage | null;
  costUsd: number | null;
}

/**
 * One model reply to one user message, without a system prompt or history. S-02 replaces the
 * model call here with the agent. The caller owns the time limit through `signal`: an abort after
 * the signal timed out becomes `RUN_TIMEOUT`, whatever error the provider SDK threw.
 */
export async function replyOnce(
  deps: ChatReplyDeps,
  message: string,
  opts: { requestId: string; signal: AbortSignal },
): Promise<ChatReply> {
  const response = await deps.model
    .invoke([new HumanMessage(message)], { signal: opts.signal })
    .catch((error: unknown) => {
      throw runTimeoutError(opts.signal, error);
    });
  const { usage, costUsd } = deps.usage.record(deps.spec, response, opts.requestId);
  return { reply: response.text, usage, costUsd };
}
