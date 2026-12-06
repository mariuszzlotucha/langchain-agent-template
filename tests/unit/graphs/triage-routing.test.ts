import { describe, expect, it } from "vitest";
import { routeAfterClassify } from "../../../src/graphs/ticket-triage/routing.js";

const rule = { categories: ["refund"], priorities: ["high", "urgent"] } as const;

describe("routeAfterClassify", () => {
  it("drafts when neither category nor priority is in the rule", () => {
    expect(routeAfterClassify({ category: "billing", priority: "normal" }, rule)).toBe(
      "draft_reply",
    );
  });

  it("escalates a category from the rule", () => {
    expect(routeAfterClassify({ category: "refund", priority: "low" }, rule)).toBe("escalate");
  });

  it("escalates a priority from the rule", () => {
    expect(routeAfterClassify({ category: "technical", priority: "urgent" }, rule)).toBe(
      "escalate",
    );
  });

  it("drafts high priority when the rule has no high", () => {
    expect(
      routeAfterClassify(
        { category: "billing", priority: "high" },
        { categories: ["refund"], priorities: ["urgent"] },
      ),
    ).toBe("draft_reply");
  });

  it("never escalates with an empty rule", () => {
    expect(
      routeAfterClassify(
        { category: "refund", priority: "urgent" },
        { categories: [], priorities: [] },
      ),
    ).toBe("draft_reply");
  });
});
