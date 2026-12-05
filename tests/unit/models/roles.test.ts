import { describe, expect, it } from "vitest";
import { loadEnv } from "../../../src/config/env.js";
import { modelRoleSettings } from "../../../src/models/roles.js";
import { testEnvSource } from "../../support/test-env.js";

const env = loadEnv({
  ...testEnvSource(),
  MODEL: "openai:gpt-4.1-mini",
  SUMMARY_MODEL: "openai:gpt-4.1-nano",
  FALLBACK_MODEL: "anthropic:claude-sonnet-4-5",
  JUDGE_MODEL: "openrouter:openai/gpt-4.1",
  MODEL_MAX_TOKENS: "1000",
  SUMMARY_MAX_TOKENS: "200",
  FALLBACK_MAX_TOKENS: "300",
  JUDGE_MAX_TOKENS: "400",
  MODEL_TIMEOUT_MS: "10000",
  SUMMARY_TIMEOUT_MS: "2000",
  FALLBACK_TIMEOUT_MS: "3000",
  JUDGE_TIMEOUT_MS: "4000",
});

describe("modelRoleSettings", () => {
  it.each([
    ["main", { spec: "openai:gpt-4.1-mini", maxTokens: 1000, timeoutMs: 10000 }],
    ["summary", { spec: "openai:gpt-4.1-nano", maxTokens: 200, timeoutMs: 2000 }],
    ["fallback", { spec: "anthropic:claude-sonnet-4-5", maxTokens: 300, timeoutMs: 3000 }],
    ["judge", { spec: "openrouter:openai/gpt-4.1", maxTokens: 400, timeoutMs: 4000 }],
  ] as const)("%s reads its own spec, max tokens and timeout", (role, expected) =>
    expect(modelRoleSettings(env, role)).toEqual(expected),
  );

  it("returns null for fallback without FALLBACK_MODEL", () =>
    expect(modelRoleSettings(loadEnv(testEnvSource()), "fallback")).toBeNull());

  it("unset summary and judge fall back to MODEL and MODEL_TIMEOUT_MS", () => {
    const defaults = loadEnv(testEnvSource());
    expect(modelRoleSettings(defaults, "summary")).toEqual({
      spec: defaults.MODEL,
      maxTokens: 512,
      timeoutMs: defaults.MODEL_TIMEOUT_MS,
    });
    expect(modelRoleSettings(defaults, "judge")).toEqual({
      spec: defaults.MODEL,
      maxTokens: 1024,
      timeoutMs: defaults.MODEL_TIMEOUT_MS,
    });
  });
});
