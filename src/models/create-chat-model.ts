import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { initChatModel } from "langchain";
import { parseModelSpec } from "./providers.js";
import { TimedChatOpenRouter } from "./timed-chat-openrouter.js";

export interface ChatModelOptions {
  timeoutMs: number;
  maxRetries: number;
  maxTokens: number;
  apiKey?: string;
  temperature?: number;
}

/**
 * Builds the chat model for a `<provider>:<model>` spec. Does not touch the network. The caller
 * passes the key from the validated env (`apiKeyFor`); this module does not read `process.env`.
 * The provider SDKs still do: without `apiKey` they take the key from env, and they always read
 * base URL and gateway variables (OPENAI_BASE_URL, ANTHROPIC_BASE_URL, LANGSMITH_GATEWAY*).
 */
export async function createChatModel(
  spec: string,
  options: ChatModelOptions,
): Promise<BaseChatModel> {
  const { provider, model } = parseModelSpec(spec);
  const { timeoutMs, maxRetries, maxTokens, apiKey, temperature } = options;
  const common = {
    maxRetries,
    maxTokens,
    ...(apiKey === undefined ? {} : { apiKey }),
    ...(temperature === undefined ? {} : { temperature }),
  };

  switch (provider) {
    case "openai":
      // ChatOpenAI takes `timeout` in milliseconds.
      return initChatModel(spec, { ...common, timeout: timeoutMs });
    case "anthropic":
      // ChatAnthropic has no top-level `timeout`; the SDK client takes it in milliseconds.
      return initChatModel(spec, { ...common, clientOptions: { timeout: timeoutMs } });
    case "openrouter":
      // ChatOpenRouter 0.4.27 has no `timeout` field, so the subclass adds one through
      // `signal`. Unlike OpenAI and Anthropic, it bounds the whole call with retries.
      // Do not wrap the model in withConfig: that returns a RunnableBinding, not a BaseChatModel.
      return new TimedChatOpenRouter({ model, ...common }, timeoutMs);
  }
}
