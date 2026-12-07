import { performance } from "node:perf_hooks";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Metrics } from "../../../ports/metrics.js";

/** Route of the scrape: not measured, so scraping every 15-60 s does not fill the metrics. */
export const METRICS_ROUTE = "/metrics";

/** Path of the Nest 404 handler, `router.all('*path')`: a request no controller matched. */
const NOT_FOUND_ROUTE = "*path";

/**
 * Route pattern of a finished request, never the raw URL: the label must stay bounded. A request
 * without a route, or caught by the Nest 404 handler, is `unmatched`.
 */
function routeLabel(req: Request): string {
  const path: unknown = req.route?.path;
  return typeof path === "string" && path !== NOT_FOUND_ROUTE ? path : "unmatched";
}

/**
 * Records `http_request` for every request until the response closes (sent, failed or the client
 * went away). Registered before the routes, so it sees each one; `req.route` is read on close,
 * after routing has set it. A sink that throws loses the measurement and never fails the request.
 */
export function httpMetricsMiddleware(metrics: Metrics): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = performance.now();
    res.on("close", () => {
      const route = routeLabel(req);
      if (route === METRICS_ROUTE) return;
      try {
        metrics.record({
          type: "http_request",
          method: req.method,
          route,
          statusCode: res.statusCode,
          durationMs: performance.now() - start,
        });
      } catch {
        // A throw in an EventEmitter listener is an uncaught exception that ends the process. The
        // response is already sent, so a broken metrics sink only loses this one measurement.
      }
    });
    next();
  };
}
