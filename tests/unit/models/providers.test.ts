import { describe, expect, it } from "vitest";
import { apiKeyFor, isModelProvider, parseModelSpec } from "../../../src/models/providers.js";
import { testEnv } from "../../support/test-env.js";

describe("parseModelSpec", () => {
  it("splits provider and model", () =>
    expect(parseModelSpec("openai:gpt-4.1-mini")).toEqual({
      provider: "openai",
      model: "gpt-4.1-mini",
    }));

  it("splits on the first colon and keeps the model path", () =>
    expect(parseModelSpec("openrouter:anthropic/claude-sonnet-4.5")).toEqual({
      provider: "openrouter",
      model: "anthropic/claude-sonnet-4.5",
    }));

  it("rejects a spec without a colon", () =>
    expect(() => parseModelSpec("gpt-4.1-mini")).toThrow("Model spec must match provider:model"));

  it("rejects an unknown provider without echoing it", () => {
    expect(() => parseModelSpec("foo:x")).toThrow("Unknown model provider");
    try {
      parseModelSpec("foo:x");
    } catch (e) {
      expect(String(e)).not.toContain("foo");
    }
  });
});

describe("apiKeyFor", () => {
  const env = testEnv({
    OPENAI_API_KEY: "openai-key",
    ANTHROPIC_API_KEY: "anthropic-key",
    OPENROUTER_API_KEY: "openrouter-key",
  });

  it("returns the key of the spec's provider", () => {
    expect(apiKeyFor(env, "openrouter:anthropic/claude-sonnet-4.5")).toBe("openrouter-key");
    expect(apiKeyFor(env, "anthropic:claude-sonnet-4-5")).toBe("anthropic-key");
    expect(apiKeyFor(env, "openai:gpt-4.1-mini")).toBe("openai-key");
  });
});

describe("isModelProvider", () => {
  it("accepts registered providers", () => {
    for (const name of ["openai", "anthropic", "openrouter"]) {
      expect(isModelProvider(name)).toBe(true);
    }
  });

  it("rejects prototype keys", () => {
    expect(isModelProvider("toString")).toBe(false);
    expect(isModelProvider("constructor")).toBe(false);
  });
});
