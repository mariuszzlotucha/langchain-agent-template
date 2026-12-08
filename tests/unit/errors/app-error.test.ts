import { GraphRecursionError } from "@langchain/langgraph";
import { MiddlewareError, ToolCallLimitExceededError } from "langchain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AppError,
  type AppErrorCode,
  HTTP_STATUS,
  toAppError,
} from "../../../src/errors/app-error.js";
import { CircuitOpenError } from "../../../src/middleware/circuit-breaker.js";

const SECRET = "db password=123";

const withStatus = (status: unknown) => Object.assign(new Error(SECRET), { status });
const named = (name: string) => Object.assign(new Error(SECRET), { name });

function zodError() {
  const result = z
    .object({ user: z.object({ email: z.email() }), items: z.array(z.number()) })
    .safeParse({ user: { email: SECRET }, items: ["a", "b"] });
  if (result.success) throw new Error("expected a ZodError");
  return result.error;
}

describe("AppError", () => {
  it("takes httpStatus from HTTP_STATUS and keeps details and cause", () => {
    const cause = new Error("root");
    const error = new AppError("THREAD_BUSY", "Thread busy", { threadId: "t1" }, { cause });
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "AppError",
      code: "THREAD_BUSY",
      httpStatus: 409,
      message: "Thread busy",
      details: { threadId: "t1" },
    });
    expect(error.cause).toBe(cause);
  });

  it("has no details or cause when none are given", () => {
    const error = new AppError("NOT_FOUND", "Not found");
    expect(error.details).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });
});

describe("HTTP_STATUS", () => {
  const table: Record<AppErrorCode, number> = {
    VALIDATION_FAILED: 400,
    UNAUTHENTICATED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    THREAD_BUSY: 409,
    APPROVAL_PENDING: 409,
    NO_PENDING_APPROVAL: 409,
    APPROVAL_EXPIRED: 409,
    IDEMPOTENCY_IN_PROGRESS: 409,
    PAYLOAD_TOO_LARGE: 413,
    IDEMPOTENCY_KEY_REUSED: 422,
    INVALID_DECISION: 422,
    RUN_LIMIT_EXCEEDED: 422,
    RATE_LIMITED: 429,
    BUDGET_EXCEEDED: 429,
    RUN_ABORTED: 499,
    INTERNAL: 500,
    UPSTREAM_UNAVAILABLE: 503,
    INDEX_NOT_READY: 503,
    RUN_TIMEOUT: 504,
  };

  it("maps all 20 codes to the documented statuses", () => {
    expect(Object.keys(HTTP_STATUS)).toHaveLength(20);
    expect(HTTP_STATUS).toEqual(table);
  });

  it("is frozen", () => expect(Object.isFrozen(HTTP_STATUS)).toBe(true));
});

describe("toAppError", () => {
  // Examples from docs/plan-implementacji/etap-00-fundament.md, task 0.3.
  it("maps GraphRecursionError", () =>
    expect(toAppError(new GraphRecursionError("x"))).toMatchObject({
      code: "RUN_LIMIT_EXCEEDED",
      httpStatus: 422,
    }));
  it("unwraps MiddlewareError", () =>
    expect(toAppError(MiddlewareError.wrap(new GraphRecursionError("x"), "m")).code).toBe(
      "RUN_LIMIT_EXCEEDED",
    ));
  it("maps provider 503", () =>
    expect(toAppError(Object.assign(new Error("x"), { status: 503 })).code).toBe(
      "UPSTREAM_UNAVAILABLE",
    ));
  it("hides unknown messages", () =>
    expect(toAppError(new Error("db password=123")).message).toBe("Internal error"));

  it("rule 1: returns an AppError unchanged", () => {
    const error = new AppError("FORBIDDEN", "Forbidden");
    expect(toAppError(error)).toBe(error);
  });

  it("rule 2: unwraps nested MiddlewareError recursively", () => {
    const original = new AppError("THREAD_BUSY", "Thread busy");
    const wrapped = MiddlewareError.wrap(MiddlewareError.wrap(original, "inner"), "outer");
    expect(MiddlewareError.isInstance(wrapped)).toBe(true);
    expect(toAppError(wrapped)).toBe(original);
  });

  it("rule 2: MiddlewareError without cause falls through to INTERNAL", () => {
    const wrapped = MiddlewareError.wrap(SECRET, "m");
    expect(MiddlewareError.isInstance(wrapped)).toBe(true);
    expect(wrapped.cause).toBeUndefined();
    const result = toAppError(wrapped);
    expect(result).toMatchObject({ code: "INTERNAL", message: "Internal error" });
    expect(result.cause).toBe(wrapped);
  });

  it("rule 2 before rule 4: MiddlewareError wrapping GraphRecursionError", () => {
    const original = new GraphRecursionError(SECRET);
    const result = toAppError(MiddlewareError.wrap(original, "m"));
    expect(result.code).toBe("RUN_LIMIT_EXCEEDED");
    expect(result.cause).toBe(original);
  });

  it("rule 3: ZodError gives VALIDATION_FAILED with unique dotted paths", () => {
    const error = zodError();
    expect(error.issues.length).toBeGreaterThanOrEqual(3);
    expect(toAppError(error)).toMatchObject({
      code: "VALIDATION_FAILED",
      httpStatus: 400,
      message: "Invalid input",
      details: { paths: ["user.email", "items.0", "items.1"] },
    });
  });

  it("rule 3: drops duplicate paths", () => {
    const error = new z.ZodError([
      { code: "custom", path: ["a", "b"], message: "one", input: undefined },
      { code: "custom", path: ["a", "b"], message: "two", input: undefined },
      { code: "custom", path: ["c"], message: "three", input: undefined },
    ]);
    expect(toAppError(error).details).toEqual({ paths: ["a.b", "c"] });
  });

  it("rule 3: caps paths at 20 and drops the empty root path", () => {
    const issues = Array.from({ length: 25 }, (_, i) => ({
      code: "custom" as const,
      path: [`k${i}`],
      message: "x",
      input: undefined,
    }));
    const error = new z.ZodError([
      { code: "custom", path: [], message: "root", input: undefined },
      ...issues,
    ]);
    const details = toAppError(error).details;
    expect(details).toMatchObject({ truncated: true });
    expect(details?.paths).toHaveLength(20);
    expect(details?.paths).not.toContain("");
    expect(toAppError(new z.ZodError(issues.slice(0, 2))).details).toEqual({ paths: ["k0", "k1"] });
  });

  it.each([["GraphRecursionError"], ["ToolCallLimitExceededError"]])(
    "rule 4: %s from another package copy matches by name",
    (name) => expect(toAppError({ name }).code).toBe("RUN_LIMIT_EXCEEDED"),
  );

  it("rule 4: GraphRecursionError gives RUN_LIMIT_EXCEEDED", () =>
    expect(toAppError(new GraphRecursionError(SECRET))).toMatchObject({
      code: "RUN_LIMIT_EXCEEDED",
      message: "Run limit exceeded",
    }));

  it("rule 4: ToolCallLimitExceededError gives RUN_LIMIT_EXCEEDED", () =>
    expect(toAppError(new ToolCallLimitExceededError(5, 5, 5, 5, "search"))).toMatchObject({
      code: "RUN_LIMIT_EXCEEDED",
      httpStatus: 422,
      message: "Run limit exceeded",
    }));

  it("rule 4: ModelCallLimitMiddlewareError (not exported by langchain) matches by name", () => {
    expect(toAppError({ name: "ModelCallLimitMiddlewareError" })).toMatchObject({
      code: "RUN_LIMIT_EXCEEDED",
      httpStatus: 422,
    });
    expect(toAppError(named("ModelCallLimitMiddlewareError"))).toMatchObject({
      code: "RUN_LIMIT_EXCEEDED",
      message: "Run limit exceeded",
    });
  });

  it("rule 5: TimeoutError gives RUN_TIMEOUT", () =>
    expect(toAppError(named("TimeoutError"))).toMatchObject({
      code: "RUN_TIMEOUT",
      httpStatus: 504,
      message: "Run timed out",
    }));

  it("rule 6: AbortError gives RUN_ABORTED", () =>
    expect(toAppError(named("AbortError"))).toMatchObject({
      code: "RUN_ABORTED",
      httpStatus: 499,
      message: "Run aborted",
    }));

  it("rule 5 and 6 read name from a plain object", () => {
    expect(toAppError({ name: "TimeoutError" }).code).toBe("RUN_TIMEOUT");
    expect(toAppError({ name: "AbortError" }).code).toBe("RUN_ABORTED");
  });

  it.each([429, 500, 503])("rule 7: status %i gives UPSTREAM_UNAVAILABLE", (status) =>
    expect(toAppError(withStatus(status))).toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      httpStatus: 503,
      message: "Upstream service unavailable",
    }),
  );

  it.each([404, 499])("rule 7: status %i gives INTERNAL", (status) =>
    expect(toAppError(withStatus(status)).code).toBe("INTERNAL"),
  );

  it("rule 7: status that is not a number does not match", () =>
    expect(toAppError(withStatus("503")).code).toBe("INTERNAL"));

  it("rule 5: provider APIConnectionTimeoutError gives RUN_TIMEOUT", () => {
    expect(toAppError({ name: "APIConnectionTimeoutError" })).toMatchObject({
      code: "RUN_TIMEOUT",
      httpStatus: 504,
      message: "Run timed out",
    });
    expect(toAppError(named("APIConnectionTimeoutError")).code).toBe("RUN_TIMEOUT");
  });

  it("rule 7: APIConnectionError gives UPSTREAM_UNAVAILABLE", () => {
    expect(toAppError(named("APIConnectionError")).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(toAppError({ name: "APIConnectionError" })).toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      httpStatus: 503,
    });
  });

  it("rule 7: reads status from a plain object", () =>
    expect(toAppError({ status: 502 }).code).toBe("UPSTREAM_UNAVAILABLE"));

  it("rule 7: CircuitOpenError gives UPSTREAM_UNAVAILABLE", () => {
    const original = new CircuitOpenError("x");
    const result = toAppError(original);
    expect(result).toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      httpStatus: 503,
      message: "Upstream service unavailable",
    });
    expect(result.cause).toBe(original);
  });

  it("rule 2 before rule 7: MiddlewareError wrapping CircuitOpenError", () => {
    const original = new CircuitOpenError("x");
    const wrapped = MiddlewareError.wrap(original, "CircuitBreaker");
    expect(MiddlewareError.isInstance(wrapped)).toBe(true);
    const result = toAppError(wrapped);
    expect(result.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(result.cause).toBe(original);
  });

  it("rule 7: CircuitOpenError matches by name, also on a plain object", () => {
    expect(toAppError(named("CircuitOpenError")).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(toAppError({ name: "CircuitOpenError" }).code).toBe("UPSTREAM_UNAVAILABLE");
  });

  // OpenRouter's SDK reports the HTTP status as `statusCode`, not `status`.
  it.each([429, 500, 503])("rule 7: statusCode %i gives UPSTREAM_UNAVAILABLE", (statusCode) =>
    expect(toAppError(Object.assign(new Error("x"), { statusCode })).code).toBe(
      "UPSTREAM_UNAVAILABLE",
    ),
  );

  it.each([400, 401, 404])("rule 7: statusCode %i gives INTERNAL", (statusCode) =>
    expect(toAppError(Object.assign(new Error("x"), { statusCode })).code).toBe("INTERNAL"),
  );

  it("rule 7: status wins over statusCode", () =>
    expect(toAppError(Object.assign(new Error("x"), { status: 400, statusCode: 503 })).code).toBe(
      "INTERNAL",
    ));

  // The OpenAI SDK does not set `name` on its errors: only the class says what failed.
  it("rule 7: an APIConnectionError class with name Error gives UPSTREAM_UNAVAILABLE", () => {
    class APIConnectionError extends Error {}
    const error = new APIConnectionError("Connection error.");
    expect(error.name).toBe("Error");
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("rule 5 before rule 7: an APIConnectionTimeoutError class with name Error gives RUN_TIMEOUT", () => {
    class APIConnectionTimeoutError extends Error {}
    expect(toAppError(new APIConnectionTimeoutError("Request timed out.")).code).toBe(
      "RUN_TIMEOUT",
    );
  });

  // undici: a refused connection is `fetch failed`, a connection cut mid-response `terminated`.
  it.each(["fetch failed", "terminated"])(
    "rule 7: TypeError '%s' of fetch gives UPSTREAM_UNAVAILABLE",
    (message) => expect(toAppError(new TypeError(message)).code).toBe("UPSTREAM_UNAVAILABLE"),
  );

  it("rule 8: any other TypeError stays INTERNAL", () => {
    expect(toAppError(new TypeError("x is not a function")).code).toBe("INTERNAL");
    expect(toAppError(new Error("fetch failed")).code).toBe("INTERNAL");
  });

  it.each([["str"], [null], [undefined], [42]])("rule 8: %p gives INTERNAL", (input) => {
    const result = toAppError(input);
    expect(result).toMatchObject({ code: "INTERNAL", httpStatus: 500, message: "Internal error" });
    expect(result.cause).toBe(input);
  });

  it("rule 8: name that is not a string does not match", () =>
    expect(toAppError({ name: 1, status: null }).code).toBe("INTERNAL"));

  it.each([
    ["rule 3", () => zodError()],
    ["rule 4", () => new GraphRecursionError(SECRET)],
    ["rule 5", () => named("TimeoutError")],
    ["rule 6", () => named("AbortError")],
    ["rule 7 status", () => withStatus(429)],
    ["rule 7 name", () => named("APIConnectionError")],
    ["rule 7 circuit", () => named("CircuitOpenError")],
    ["rule 8", () => new Error(SECRET)],
    ["rule 8 string", () => SECRET],
  ])("%s: keeps the original as cause and never leaks its text", (_rule, make) => {
    const original = make();
    const result = toAppError(original);
    expect(result).toBeInstanceOf(AppError);
    expect(result.cause).toBe(original);
    expect(result.message).not.toContain(SECRET);
    expect(JSON.stringify(result.details ?? {})).not.toContain(SECRET);
  });

  it("never throws on a cyclic MiddlewareError cause", () => {
    const wrapped = MiddlewareError.wrap(new Error(SECRET), "m");
    Object.defineProperty(wrapped, "cause", { value: wrapped });
    const result = toAppError(wrapped);
    expect(result).toMatchObject({ code: "INTERNAL", message: "Internal error" });
  });

  it.each([
    [
      "throwing getter",
      () =>
        Object.defineProperty(new Error(SECRET), "name", {
          get() {
            throw new Error("boom");
          },
        }),
    ],
    [
      "revoked proxy",
      () => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return proxy;
      },
    ],
  ])("never throws on a %s", (_case, make) => {
    const original = make();
    const result = toAppError(original);
    expect(result).toMatchObject({ code: "INTERNAL", message: "Internal error" });
    expect(result.cause).toBe(original);
  });
});
