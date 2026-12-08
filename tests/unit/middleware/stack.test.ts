import { stampRetryable } from "@langchain/core/errors";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { MODEL_RETRY } from "../../../src/config/model-retry.js";
import { createCircuit } from "../../../src/middleware/circuit-breaker.js";
import {
  createSupportMiddlewareStack,
  isRetryableModelError,
  SUPPORT_LIMITS,
} from "../../../src/middleware/stack.js";
import { FixedClock } from "../../fakes/fixed-clock.js";

const refund = {
  policy: { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 },
  tickets: new InMemoryTicketRepository([]),
  untrustedToolNames: new Set<string>(),
};

const names = (deps: Parameters<typeof createSupportMiddlewareStack>[0]) =>
  createSupportMiddlewareStack(deps).map((m) => m.name);

/** `breaker` of the stack: a circuit of its own and a main model. */
const breaker = () => ({
  circuit: createCircuit({ failureThreshold: 3, openMs: 30_000, clock: new FixedClock() }),
  primaryModel: fakeModel(),
});

describe("createSupportMiddlewareStack", () => {
  it("orders middleware: run counters reset first, then PII redaction, call limits, model retry, the tool error sanitizer and tool retry", () =>
    expect(names({})).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("adds the refund limit and HITL after the tool limit and before the retries and the sanitizer", () =>
    expect(names({ refund })).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolCallLimitMiddleware[request_refund]",
      "HumanInTheLoopMiddleware",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("puts the fallback right before model retry, so it wraps every retry of the main model", () =>
    expect(names({ fallbackModel: fakeModel() })).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "modelFallbackMiddleware",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("orders the full stack with refund and fallback", () =>
    expect(names({ refund, fallbackModel: fakeModel() })).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "ToolCallLimitMiddleware[request_refund]",
      "HumanInTheLoopMiddleware",
      "modelFallbackMiddleware",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("has no fallback for a null fallbackModel", () =>
    expect(names({ fallbackModel: null })).not.toContain("modelFallbackMiddleware"));

  it("puts the circuit breaker between the fallback and model retry, so it counts whole calls and an open circuit goes straight to the fallback", () =>
    expect(names({ breaker: breaker(), fallbackModel: fakeModel() })).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "modelFallbackMiddleware",
      "CircuitBreaker",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("puts the circuit breaker right before model retry without a fallback", () =>
    expect(names({ breaker: breaker() })).toEqual([
      "RunLimitReset",
      "PiiRedaction",
      "ModelCallLimitMiddleware",
      "ToolCallLimitMiddleware",
      "CircuitBreaker",
      "modelRetryMiddleware",
      "ModelAttemptReset",
      "ToolErrorSanitizer",
      "toolRetryMiddleware",
    ]));

  it("has no circuit breaker without breaker", () => {
    expect(names({})).not.toContain("CircuitBreaker");
    expect(names({ refund, fallbackModel: fakeModel() })).not.toContain("CircuitBreaker");
  });

  describe("run token budget", () => {
    const runTokenBudget = { maxTokens: 60_000 };

    it("puts the budget after HITL and right before the fallback in the full stack, so a stop is never retried, sent to the fallback or counted by the circuit", () =>
      expect(
        names({ refund, fallbackModel: fakeModel(), breaker: breaker(), runTokenBudget }),
      ).toEqual([
        "RunLimitReset",
        "PiiRedaction",
        "ModelCallLimitMiddleware",
        "ToolCallLimitMiddleware",
        "ToolCallLimitMiddleware[request_refund]",
        "HumanInTheLoopMiddleware",
        "RunTokenBudget",
        "modelFallbackMiddleware",
        "CircuitBreaker",
        "modelRetryMiddleware",
        "ModelAttemptReset",
        "ToolErrorSanitizer",
        "toolRetryMiddleware",
      ]));

    it("puts the budget after the tool limit and right before model retry without refund, fallback and breaker", () =>
      expect(names({ runTokenBudget })).toEqual([
        "RunLimitReset",
        "PiiRedaction",
        "ModelCallLimitMiddleware",
        "ToolCallLimitMiddleware",
        "RunTokenBudget",
        "modelRetryMiddleware",
        "ModelAttemptReset",
        "ToolErrorSanitizer",
        "toolRetryMiddleware",
      ]));

    it("puts the budget right before the circuit breaker without a fallback", () => {
      const stack = names({ breaker: breaker(), runTokenBudget });
      expect(stack.indexOf("RunTokenBudget")).toBe(stack.indexOf("CircuitBreaker") - 1);
    });

    it("has no budget without runTokenBudget", () => {
      expect(names({})).not.toContain("RunTokenBudget");
      expect(names({ refund, fallbackModel: fakeModel(), breaker: breaker() })).not.toContain(
        "RunTokenBudget",
      );
    });
  });

  it("has the default limits from task 5.3", () =>
    expect(SUPPORT_LIMITS).toEqual({
      modelRunLimit: 8,
      modelThreadLimit: 200,
      toolRunLimit: 12,
      refundRunLimit: 1,
    }));
});

describe("MODEL_RETRY", () => {
  it("gives the main model 3 attempts with exponential backoff", () =>
    expect(MODEL_RETRY).toEqual({
      maxRetries: 2,
      initialDelayMs: 500,
      maxDelayMs: 8000,
      backoffFactor: 2,
    }));
});

describe("isRetryableModelError", () => {
  const withStatus = (fields: Record<string, unknown>) =>
    Object.assign(new Error("provider"), fields);

  it.each([400, 401, 402, 403, 404, 405, 406, 407, 409, 413])(
    "does not retry status %i",
    (status) => expect(isRetryableModelError(withStatus({ status }))).toBe(false),
  );

  it.each([408, 429, 500, 502, 503])("retries status %i", (status) =>
    expect(isRetryableModelError(withStatus({ status }))).toBe(true),
  );

  it("reads statusCode when there is no status (OpenRouter)", () => {
    expect(isRetryableModelError(withStatus({ statusCode: 429 }))).toBe(true);
    expect(isRetryableModelError(withStatus({ statusCode: 401 }))).toBe(false);
  });

  it("retries an error without a status", () =>
    expect(isRetryableModelError(new Error("socket hang up"))).toBe(true));

  it.each(["AbortError", "TimeoutError"])(
    "does not retry a %s (aborted or timed-out run)",
    (name) => {
      expect(isRetryableModelError(new DOMException("stop", name))).toBe(false);
      expect(isRetryableModelError(stampRetryable(new DOMException("stop", name), true))).toBe(
        false,
      );
    },
  );

  it("follows the retryable marker of AsyncCaller over the status", () => {
    expect(isRetryableModelError(stampRetryable(withStatus({ status: 503 }), false))).toBe(false);
    expect(isRetryableModelError(stampRetryable(withStatus({ status: 401 }), true))).toBe(true);
  });
});
