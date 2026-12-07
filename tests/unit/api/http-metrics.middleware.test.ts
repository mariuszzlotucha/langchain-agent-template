import { EventEmitter } from "node:events";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { httpMetricsMiddleware } from "../../../src/api/common/metrics/http-metrics.middleware.js";
import { createLogger } from "../../../src/observability/logger.js";

/** Request with a matched route and a response that emits `close` like Express does. */
function exchange(path: string) {
  const req = { method: "GET", route: { path }, url: `${path}?q=tajne` } as unknown as Request;
  const res = Object.assign(new EventEmitter(), { statusCode: 200 }) as unknown as Response;
  return { req, res };
}

describe("httpMetricsMiddleware", () => {
  it("logs a failing metrics sink at warn without the stack and never throws on close", () => {
    const lines: Array<Record<string, unknown>> = [];
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line)) },
    );
    const middleware = httpMetricsMiddleware(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      logger,
    );
    const { req, res } = exchange("/v1/health");
    const next = vi.fn() as unknown as NextFunction;

    middleware(req, res, next);
    expect(() => res.emit("close")).not.toThrow();

    expect(next).toHaveBeenCalledOnce();
    const warnings = lines.filter((line) => line.msg === "http metric failed");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 40, message: "sink down", route: "/v1/health" });
    expect(warnings[0]).not.toHaveProperty("stack");
    expect(JSON.stringify(warnings[0])).not.toContain("tajne");
  });

  it("swallows a failing logger too", () => {
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      {
        write: () => {
          throw new Error("log down");
        },
      },
    );
    const middleware = httpMetricsMiddleware(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      logger,
    );
    const { req, res } = exchange("/v1/health");

    middleware(req, res, vi.fn() as unknown as NextFunction);

    expect(() => res.emit("close")).not.toThrow();
  });
});
