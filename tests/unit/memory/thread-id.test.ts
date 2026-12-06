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

describe("threadIds.triage", () => {
  it("builds triage ids", () => {
    expect(threadIds.triage("t1", "T-1001")).toBe("triage:t1:T-1001");
  });

  it.each(["a:b", "", "a b"])("rejects ticketId %j", (bad) => {
    expect(() => threadIds.triage("t1", bad)).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED", details: { field: "ticketId" } }),
    );
  });

  it("rejects a tenantId that is not an id segment", () => {
    expect(() => threadIds.triage("t:1", "T-1")).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED", details: { field: "tenantId" } }),
    );
  });
});
