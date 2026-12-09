import type { CorsOptions } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import type { Core } from "../composition.js";
import { AppExceptionFilter } from "./common/filters/app-exception.filter.js";
import { httpMetricsMiddleware, METRICS_ROUTE } from "./common/metrics/http-metrics.middleware.js";
import { securityHeaders } from "./common/security/security-headers.js";
import { CORE } from "./tokens.js";

/**
 * CORS for browser clients at `origins`. An origin of the list gets itself back in
 * `Access-Control-Allow-Origin`; another origin gets no such header, so its browser refuses to
 * read the response. No `credentials`: the API takes its key from a header, never from a cookie.
 */
function corsOptions(origins: readonly string[]): CorsOptions {
  return {
    origin: [...origins],
    methods: ["GET", "POST"],
    allowedHeaders: [
      "authorization",
      "content-type",
      "x-tenant-id",
      "x-user-id",
      "x-user-roles",
      "idempotency-key",
      "x-request-id",
    ],
    exposedHeaders: ["x-request-id", "retry-after"],
    // Seconds a browser may reuse the answer to a preflight.
    maxAge: 600,
  };
}

/** Global app settings in one place, so `main.ts` stays short and a test app can repeat them. */
export function configureApp(app: NestExpressApplication): void {
  // The Prometheus scrape lives outside the API version: `GET /metrics`.
  app.setGlobalPrefix("v1", { exclude: [METRICS_ROUTE.slice(1)] });
  // Before the routes, so every request is measured. First of all, so a preflight that CORS
  // answers is measured too (as `unmatched`).
  const core = app.get<Core>(CORE);
  app.use(httpMetricsMiddleware(core.ports.metrics, core.logger));
  // Both before the body parser, so its 413 and 400 have the headers too.
  app.use(securityHeaders());
  // Without origins there is no CORS at all: no `access-control-*` header, and a preflight is 404.
  const origins = core.env.CORS_ALLOWED_ORIGINS;
  if (origins.length > 0) app.enableCors(corsOptions(origins));
  app.useBodyParser("json", { limit: "64kb" });
  app.disable("x-powered-by");
  app.useGlobalFilters(new AppExceptionFilter(app.get(Logger)));
}
