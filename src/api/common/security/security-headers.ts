import type { NextFunction, Request, RequestHandler, Response } from "express";
import helmet from "helmet";

/**
 * Security headers for an API that serves no HTML, on every response. Register it before the
 * body parser and the routes: the headers are set on the response object before anything can
 * answer, so a parser 413, a Nest 404 and a guard's 401 carry them too.
 *
 * `helmet` with two changes to its defaults: the CSP has only `default-src 'none'` and
 * `frame-ancestors 'none'` (nothing here loads a resource or may be framed), and
 * `X-Frame-Options` is `DENY`. Its other defaults stay on, among them `Referrer-Policy:
 * no-referrer`, HSTS for a year with subdomains, `Cross-Origin-Resource-Policy: same-origin` and
 * `X-Content-Type-Options: nosniff`.
 *
 * `Cache-Control: no-store` is a default, set before the handler runs: a handler that sets its
 * own replaces it, as the SSE stream does (`no-cache, no-transform`).
 */
export function securityHeaders(): RequestHandler {
  const helmetHeaders = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    xFrameOptions: { action: "deny" },
  });
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("Cache-Control", "no-store");
    helmetHeaders(req, res, next);
  };
}
