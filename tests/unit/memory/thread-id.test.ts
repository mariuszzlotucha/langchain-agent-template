import { describe, expect, it } from "vitest";
import { threadIds } from "../../../src/memory/thread-id.js";

describe("threadIds.conversation", () => {
  it("builds conversation ids", () => {
    expect(threadIds.conversation({ tenantId: "t1", userIdHash: "h_ab" }, "c1")).toBe(
      "conv:t1:h_ab:c1",
    );
  });

  it("different users never share a thread", () => {
    expect(threadIds.conversation({ tenantId: "t1", userIdHash: "h_a" }, "c")).not.toBe(
      threadIds.conversation({ tenantId: "t1", userIdHash: "h_b" }, "c"),
    );
  });

  it("never puts the raw userId into the id", () => {
    const identity = { tenantId: "t1", userId: "jan_kowalski", userIdHash: "h_ab", roles: [] };
    expect(threadIds.conversation(identity, "c1")).not.toContain("jan_kowalski");
  });

  it.each(["a:b", "", "x".repeat(65), "a b", "ą"])("rejects conversationId %j", (bad) => {
    expect(() => threadIds.conversation({ tenantId: "t1", userIdHash: "h_ab" }, bad)).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED" }),
    );
  });
});
