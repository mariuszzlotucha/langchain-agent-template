import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatModelStreamEvent } from "@langchain/core/language_models/event";
import type { BaseMessage } from "@langchain/core/messages";
import type { ChatGenerationChunk, ChatResult } from "@langchain/core/outputs";
import { ChatOpenRouter, type ChatOpenRouterInput } from "@langchain/openrouter";

/**
 * ChatOpenRouter with a timeout. ChatOpenRouter 0.4.27 has no `timeout` field, and `withConfig`
 * returns a RunnableBinding, not a BaseChatModel, so the timeout lives in a subclass.
 *
 * The timeout covers retries: ChatOpenRouter passes the same signal to `fetch` and to its
 * AsyncCaller, so `timeoutMs` bounds the whole call with all retries, not a single attempt as
 * with OpenAI and Anthropic. The caller's own `signal` still aborts earlier.
 *
 * `lc_name()` is inherited, so serialization and traces still show `ChatOpenRouter`.
 */
export class TimedChatOpenRouter extends ChatOpenRouter {
  readonly timeoutMs: number;

  constructor(fields: ChatOpenRouterInput, timeoutMs: number) {
    super(fields);
    this.timeoutMs = timeoutMs;
  }

  private withTimeout(options: this["ParsedCallOptions"]): this["ParsedCallOptions"] {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal =
      options.signal === undefined ? timeout : AbortSignal.any([options.signal, timeout]);
    return { ...options, signal };
  }

  override _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    return super._generate(messages, this.withTimeout(options), runManager);
  }

  override _streamResponseChunks(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    return super._streamResponseChunks(messages, this.withTimeout(options), runManager);
  }

  /** `streamEvents()` and LangGraph's messages-v2 stream go here, with ChatOpenRouter's own fetch. */
  override _streamChatModelEvents(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatModelStreamEvent> {
    return super._streamChatModelEvents(messages, this.withTimeout(options), runManager);
  }
}
