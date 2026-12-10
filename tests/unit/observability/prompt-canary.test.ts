import { describe, expect, it } from "vitest";
import { ID_SEGMENT } from "../../../src/memory/thread-id.js";
import {
  CANARY_MASK,
  maskCanary,
  PROMPT_CANARY_LABEL,
  promptCanary,
} from "../../../src/observability/prompt-canary.js";
import { hmacId } from "../../../src/observability/redact.js";
import { TEST_CANARY } from "../../support/test-canary.js";

describe("promptCanary", () => {
  it("is h_ and 32 hex chars", () => {
    expect(promptCanary("s")).toMatch(/^h_[0-9a-f]{32}$/);
  });

  it("is the same for the same secret and differs for another one", () => {
    expect(promptCanary("s")).toBe(promptCanary("s"));
    expect(promptCanary("s")).not.toBe(promptCanary("t"));
  });

  it("comes from a label no user id can be, so no userIdHash equals the canary", () => {
    expect(ID_SEGMENT.test(PROMPT_CANARY_LABEL)).toBe(false);
    expect(promptCanary("s")).toBe(hmacId(PROMPT_CANARY_LABEL, "s"));
    expect(promptCanary("s")).not.toBe(hmacId("prompt-canary", "s"));
  });
});

describe("maskCanary", () => {
  it("replaces every occurrence of the canary with [CANARY]", () => {
    expect(maskCanary(`a ${TEST_CANARY} b ${TEST_CANARY}c`, TEST_CANARY)).toBe(
      `a ${CANARY_MASK} b ${CANARY_MASK}c`,
    );
    expect(CANARY_MASK).toBe("[CANARY]");
  });

  it("leaves another h_ id untouched", () => {
    const other = "h_ffffffffffffffffffffffffffffffff";
    expect(maskCanary(`user ${other}`, TEST_CANARY)).toBe(`user ${other}`);
  });
});
