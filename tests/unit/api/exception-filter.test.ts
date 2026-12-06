import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { Public } from "../../../src/api/common/auth/public.decorator.js";
import { ZodValidationPipe } from "../../../src/api/common/pipes/zod-validation.pipe.js";
import { AppError, type AppErrorCode, HTTP_STATUS } from "../../../src/errors/app-error.js";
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
      // Only RATE_LIMITED with `details.retryAfterSeconds` gets the header.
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
