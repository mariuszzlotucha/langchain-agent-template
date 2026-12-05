import { describe, expect, it } from "vitest";
import { createSupportMiddlewareStack, SUPPORT_LIMITS } from "../../../src/middleware/stack.js";

describe("createSupportMiddlewareStack", () => {
  it("orders middleware: run counters reset first, then call limits, then the tool error sanitizer", () =>
    expect(createSupportMiddlewareStack({}).map((m) => m.name)).toEqual([
      "RunLimitReset",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolErrorSanitizer",
    ]));

  it("has the default limits from task 5.3", () =>
    expect(SUPPORT_LIMITS).toEqual({ modelRunLimit: 8, modelThreadLimit: 200, toolRunLimit: 12 }));
});
