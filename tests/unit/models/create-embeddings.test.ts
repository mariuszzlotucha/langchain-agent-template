import { OpenAIEmbeddings } from "@langchain/openai";
import { describe, expect, it } from "vitest";
import { createEmbeddings } from "../../../src/models/create-embeddings.js";
import { OPENROUTER_BASE_URL } from "../../../src/models/providers.js";

/** `clientConfig` is protected on OpenAIEmbeddings. */
function baseURLOf(embeddings: OpenAIEmbeddings): unknown {
  const config: unknown = Reflect.get(embeddings, "clientConfig");
  return typeof config === "object" && config !== null ? Reflect.get(config, "baseURL") : null;
}

describe("createEmbeddings", () => {
  it("openai: OpenAIEmbeddings with model and dimensions, default base URL", () => {
    const embeddings = createEmbeddings("openai:text-embedding-3-small", {
      dimensions: 512,
      apiKey: "sk-test-key",
    });
    expect(embeddings).toBeInstanceOf(OpenAIEmbeddings);
    if (!(embeddings instanceof OpenAIEmbeddings)) return;
    expect(embeddings.model).toBe("text-embedding-3-small");
    expect(embeddings.dimensions).toBe(512);
    expect(baseURLOf(embeddings)).toBeUndefined();
  });

  it("openrouter: OpenAIEmbeddings pointed at OpenRouter", () => {
    const embeddings = createEmbeddings("openrouter:openai/text-embedding-3-small", {
      dimensions: 1536,
      apiKey: "sk-test-key",
    });
    expect(embeddings).toBeInstanceOf(OpenAIEmbeddings);
    if (!(embeddings instanceof OpenAIEmbeddings)) return;
    expect(embeddings.model).toBe("openai/text-embedding-3-small");
    expect(baseURLOf(embeddings)).toBe(OPENROUTER_BASE_URL);
  });

  it("openrouter: requires an explicit key", () =>
    expect(() =>
      createEmbeddings("openrouter:openai/text-embedding-3-small", { dimensions: 1536 }),
    ).toThrow("OPENROUTER_API_KEY is required for openrouter embeddings"));

  it("anthropic: has no embeddings", () =>
    expect(() =>
      createEmbeddings("anthropic:claude-sonnet-4-5", { dimensions: 1536, apiKey: "sk-test-key" }),
    ).toThrow("Provider anthropic has no embeddings"));
});
