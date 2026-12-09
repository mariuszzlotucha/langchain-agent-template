import { type ArgumentsHost, Body, Controller, Get, Param, Post } from "@nestjs/common";
import { MiddlewareError } from "langchain";
import type { Logger } from "nestjs-pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Public } from "../../../src/api/common/auth/access.decorator.js";
import { AppExceptionFilter } from "../../../src/api/common/filters/app-exception.filter.js";
import { ZodValidationPipe } from "../../../src/api/common/pipes/zod-validation.pipe.js";
import { AppError, type AppErrorCode, HTTP_STATUS } from "../../../src/errors/app-error.js";
import { CircuitOpenError } from "../../../src/middleware/circuit-breaker.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";

const echoSchema = z.object({ name: z.string().min(1) });

// No constructor injection: Vitest (esbuild) emits no decorator metadata.
@Public()
@Controller("test")
class ErrorTestController {
  @Get("error/:code")
  error(@Param("code") code: string): never {
    throw new AppError(code as AppErrorCode, `msg-${code}`, { secretDetail: "x" });
  }

  @Get("rate-limited")
  rateLimited(): never {
    throw new AppError("RATE_LIMITED", "Too many requests", { retryAfterSeconds: 17 });
  }

  @Get("budget-exceeded/:seconds")
  budgetExceeded(@Param("seconds") seconds: string): never {
    throw new AppError("BUDGET_EXCEEDED", "Daily token budget exceeded", {
      retryAfterSeconds: Number(seconds),
    });
  }

  @Get("retry-details/:code")
  retryDetails(@Param("code") code: string): never {
    throw new AppError(code as AppErrorCode, `msg-${code}`, { retryAfterSeconds: 17 });
  }

  @Get("boom")
  boom(): never {
    throw new Error("db password=hunter2");
  }

  @Post("echo")
  echo(@Body(new ZodValidationPipe(echoSchema)) body: z.infer<typeof echoSchema>): unknown {
    return body;
  }
}

type ErrorBody = { error: { code: string; message: string; requestId: string } };

describe("AppExceptionFilter and ZodValidationPipe", () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ controllers: [ErrorTestController] });
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each(Object.entries(HTTP_STATUS))(
    "AppError %s maps to HTTP %i without details",
    async (code, status) => {
      const res = await fetch(`${app.url}/v1/test/error/${code}`);
      expect(res.status).toBe(status);
      const text = await res.text();
      const body = JSON.parse(text) as ErrorBody;
      expect(body.error.code).toBe(code);
      expect(body.error.message).toBe(`msg-${code}`);
      expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
      expect(text).not.toContain("details");
      expect(text).not.toContain("secretDetail");
      // Only RATE_LIMITED and BUDGET_EXCEEDED with `details.retryAfterSeconds` get the header.
      expect(res.headers.get("retry-after")).toBeNull();
    },
  );

  it("RATE_LIMITED sets Retry-After from details and keeps details out of the body", async () => {
    const res = await fetch(`${app.url}/v1/test/rate-limited`);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("17");
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error).toEqual({
      code: "RATE_LIMITED",
      message: "Too many requests",
      requestId: res.headers.get("x-request-id"),
    });
    expect(text).not.toContain("retryAfterSeconds");
  });

  it("BUDGET_EXCEEDED sets Retry-After from details and keeps details out of the body", async () => {
    const res = await fetch(`${app.url}/v1/test/budget-exceeded/50400`);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("50400");
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error).toEqual({
      code: "BUDGET_EXCEEDED",
      message: "Daily token budget exceeded",
      requestId: res.headers.get("x-request-id"),
    });
    expect(text).not.toContain("retryAfterSeconds");
  });

  it.each(["0", "-5", "1.5"])(
    "BUDGET_EXCEEDED with retryAfterSeconds %s, not a positive integer, sets no Retry-After",
    async (seconds) => {
      const res = await fetch(`${app.url}/v1/test/budget-exceeded/${seconds}`);
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBeNull();
    },
  );

  it.each(
    Object.keys(HTTP_STATUS).filter(
      (code) => code !== "RATE_LIMITED" && code !== "BUDGET_EXCEEDED",
    ),
  )("%s with details.retryAfterSeconds sets no Retry-After", async (code) => {
    const res = await fetch(`${app.url}/v1/test/retry-details/${code}`);
    expect(res.headers.get("retry-after")).toBeNull();
  });

  it("unknown Error is 500 INTERNAL without its message", async () => {
    const res = await fetch(`${app.url}/v1/test/boom`);
    expect(res.status).toBe(500);
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error.code).toBe("INTERNAL");
    expect(body.error.message).toBe("Internal error");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
    expect(text).not.toContain("hunter2");
  });

  it("valid body is echoed", async () => {
    const res = await fetch(`${app.url}/v1/test/echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ala" }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ name: "Ala" });
  });

  it.each([{ name: "" }, {}])(
    "invalid body %j is 400 VALIDATION_FAILED without paths",
    async (input) => {
      const res = await fetch(`${app.url}/v1/test/echo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      expect(res.status).toBe(400);
      const text = await res.text();
      const body = JSON.parse(text) as ErrorBody;
      expect(body.error.code).toBe("VALIDATION_FAILED");
      expect(body.error.message).toBe("Invalid input");
      expect(text).not.toContain("paths");
      expect(text).not.toContain("name");
    },
  );
});

describe("AppExceptionFilter log", () => {
  /** Runs the filter on `exception` with a recording logger and a response that keeps its body. */
  function run(exception: unknown) {
    const logger = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
    const res = {
      headersSent: false,
      statusCode: 0,
      body: undefined as unknown,
      setHeader: vi.fn(),
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
    };
    const req = { id: "req-1", headers: {} };
    const host = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    } as unknown as ArgumentsHost;
    new AppExceptionFilter(logger as unknown as Logger).catch(exception, host);
    return { logger, res };
  }

  it("logs a provider failure at error with the error", () => {
    const failure = Object.assign(new Error("503 provider down"), { status: 503 });

    const { logger, res } = run(failure);

    expect(res.statusCode).toBe(503);
    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, code: "UPSTREAM_UNAVAILABLE", requestId: "req-1" },
      "request failed",
      "AppExceptionFilter",
    );
    expect(logger.warn).not.toHaveBeenCalled();
  });

  // The opening of the circuit is logged once, as a transition. Every request it then rejects is
  // the same known state, not a new failure: one warn line each, without the error and its stack.
  it.each([
    ["the error itself", (error: Error) => error],
    ["wrapped by the middleware", (error: Error) => MiddlewareError.wrap(error, "CircuitBreaker")],
  ])(
    "logs a request rejected by the open model circuit at warn without the error: %s",
    (_case, wrap) => {
      const { logger, res } = run(wrap(new CircuitOpenError("Circuit open: primary")));

      expect(res.statusCode).toBe(503);
      expect(res.body).toEqual({
        error: {
          code: "UPSTREAM_UNAVAILABLE",
          message: "Upstream service unavailable",
          requestId: "req-1",
        },
      });
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        { code: "UPSTREAM_UNAVAILABLE", requestId: "req-1" },
        "request rejected: model circuit open",
        "AppExceptionFilter",
      );
      expect(logger.error).not.toHaveBeenCalled();
    },
  );
});
