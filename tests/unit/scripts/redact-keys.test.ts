import { describe, expect, it } from "vitest";
import { redactKeys } from "../../../scripts/redact-keys.js";

describe("redactKeys", () => {
  it("replaces a full key value with the variable name", () =>
    expect(redactKeys("Bad key sk-test-123 in request", { OPENAI_API_KEY: "sk-test-123" })).toBe(
      "Bad key [OPENAI_API_KEY] in request",
    ));

  it("replaces a key masked by the provider, including its visible tail", () => {
    const result = redactKeys("401 Incorrect API key provided: sk-fake-**********E123.", {});
    expect(result).toContain("[masked key]");
    expect(result).not.toContain("E123");
    expect(result).not.toContain("sk-fake");
    // Trailing punctuation belongs to the token and is replaced with it.
    expect(result).toBe("401 Incorrect API key provided: [masked key]");
  });

  it("ignores empty and unset key values", () => {
    const text = "Nothing to hide here.";
    expect(redactKeys(text, { OPENAI_API_KEY: "", ANTHROPIC_API_KEY: undefined })).toBe(text);
  });

  it("returns text without secrets and without asterisks unchanged", () => {
    const text = "Connection refused: 2 * 3 = 6";
    expect(redactKeys(text, { OPENAI_API_KEY: "sk-test-123" })).toBe(text);
  });

  it("replaces two different keys in one text", () =>
    expect(
      redactKeys("a=sk-openai-1 b=sk-ant-2", {
        OPENAI_API_KEY: "sk-openai-1",
        ANTHROPIC_API_KEY: "sk-ant-2",
      }),
    ).toBe("a=[OPENAI_API_KEY] b=[ANTHROPIC_API_KEY]"));
});
