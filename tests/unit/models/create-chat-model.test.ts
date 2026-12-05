import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import { ChatOpenRouter } from "@langchain/openrouter";
import { ConfigurableModel } from "langchain/chat_models/universal";
import { describe, expect, it } from "vitest";
import { createChatModel } from "../../../src/models/create-chat-model.js";
import { TimedChatOpenRouter } from "../../../src/models/timed-chat-openrouter.js";

const options = { timeoutMs: 1234, maxRetries: 3, maxTokens: 321, apiKey: "sk-test-key" };

/** `initChatModel` wraps the provider model; returns the concrete instance without network. */
async function concrete(model: BaseChatModel): Promise<BaseChatModel> {
  return model instanceof ConfigurableModel ? model._getModelInstance() : model;
}

/** `caller` is protected on every chat model. */
function maxRetriesOf(model: BaseChatModel): unknown {
  const caller: unknown = Reflect.get(model, "caller");
  return typeof caller === "object" && caller !== null ? Reflect.get(caller, "maxRetries") : null;
}

describe("createChatModel", () => {
  it("openai: ChatOpenAI with timeout, retries and key", async () => {
    const model = await concrete(await createChatModel("openai:gpt-4.1-mini", options));
    expect(model).toBeInstanceOf(ChatOpenAI);
    if (!(model instanceof ChatOpenAI)) return;
    expect(model.model).toBe("gpt-4.1-mini");
    expect(model.timeout).toBe(1234);
    expect(model.maxTokens).toBe(321);
    expect(model.apiKey).toBe("sk-test-key");
    expect(maxRetriesOf(model)).toBe(3);
  });

  it("anthropic: ChatAnthropic with client timeout, retries and key", async () => {
    const model = await concrete(await createChatModel("anthropic:claude-sonnet-4-5", options));
    expect(model).toBeInstanceOf(ChatAnthropic);
    if (!(model instanceof ChatAnthropic)) return;
    expect(model.model).toBe("claude-sonnet-4-5");
    expect(model.clientOptions.timeout).toBe(1234);
    expect(model.maxTokens).toBe(321);
    expect(model.apiKey).toBe("sk-test-key");
    expect(maxRetriesOf(model)).toBe(3);
  });

  it("openrouter: ChatOpenRouter directly, keeping the model path", async () => {
    const model = await createChatModel("openrouter:anthropic/claude-sonnet-4.5", options);
    expect(model).toBeInstanceOf(ChatOpenRouter);
    if (!(model instanceof ChatOpenRouter)) return;
    expect(model.model).toBe("anthropic/claude-sonnet-4.5");
    expect(model.apiKey).toBe("sk-test-key");
    expect(maxRetriesOf(model)).toBe(3);
  });

  it("openrouter: TimedChatOpenRouter with max tokens and timeout", async () => {
    const model = await createChatModel("openrouter:anthropic/claude-sonnet-4.5", options);
    expect(model).toBeInstanceOf(TimedChatOpenRouter);
    if (!(model instanceof TimedChatOpenRouter)) return;
    expect(model.maxTokens).toBe(321);
    expect(model.timeoutMs).toBe(1234);
  });

  it.each([
    {
      spec: "openai:gpt-4.1-mini",
      bare: () => new ChatOpenAI({ model: "gpt-4.1-mini", apiKey: options.apiKey }),
    },
    {
      spec: "anthropic:claude-sonnet-4-5",
      bare: () => new ChatAnthropic({ model: "claude-sonnet-4-5", apiKey: options.apiKey }),
    },
    {
      spec: "openrouter:anthropic/claude-sonnet-4.5",
      bare: () =>
        new ChatOpenRouter({ model: "anthropic/claude-sonnet-4.5", apiKey: options.apiKey }),
    },
  ])("$spec: passes temperature only when given", async ({ spec, bare }) => {
    const withTemperature = await concrete(
      await createChatModel(spec, { ...options, temperature: 0.2 }),
    );
    const without = await concrete(await createChatModel(spec, options));
    expect(Reflect.get(withTemperature, "temperature")).toBe(0.2);
    // Without the option the factory adds nothing: the class keeps its own default.
    expect(Reflect.get(without, "temperature")).toBe(Reflect.get(bare(), "temperature"));
  });
});
