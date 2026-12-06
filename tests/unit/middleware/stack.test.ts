import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { createSupportMiddlewareStack, SUPPORT_LIMITS } from "../../../src/middleware/stack.js";

const refund = {
  policy: { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 },
  tickets: new InMemoryTicketRepository([]),
  untrustedToolNames: new Set<string>(),
};

describe("createSupportMiddlewareStack", () => {
  it("orders middleware: run counters reset first, then call limits, then the tool error sanitizer", () =>
    expect(createSupportMiddlewareStack({}).map((m) => m.name)).toEqual([
      "RunLimitReset",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolErrorSanitizer",
    ]));

  it("adds the refund limit and HITL after the tool limit and before the sanitizer", () =>
    expect(createSupportMiddlewareStack({ refund }).map((m) => m.name)).toEqual([
      "RunLimitReset",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolCallLimitMiddleware[request_refund]",
      "HumanInTheLoopMiddleware",
      "ToolErrorSanitizer",
    ]));

  it("has the default limits from task 5.3", () =>
    expect(SUPPORT_LIMITS).toEqual({
      modelRunLimit: 8,
      modelThreadLimit: 200,
      toolRunLimit: 12,
      refundRunLimit: 1,
    }));
});
