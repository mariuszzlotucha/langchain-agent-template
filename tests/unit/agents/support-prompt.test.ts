import { describe, expect, it } from "vitest";
import { SUPPORT_SYSTEM_PROMPT } from "../../../src/agents/support/support.prompt.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

describe("SUPPORT_SYSTEM_PROMPT", () => {
  it("has the rule for a rejected or expired request_refund", () => {
    const rule = SUPPORT_SYSTEM_PROMPT.split("\n").find((line) =>
      line.startsWith(`If ${TOOL_NAMES.requestRefund} was rejected`),
    );
    expect(rule).toContain("the approval expired");
    expect(rule).toContain("was not made");
    expect(rule).toContain("never say");
  });
});
