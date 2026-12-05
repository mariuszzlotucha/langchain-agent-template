import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { REQUEST_ID_PATTERN } from "../../observability/request-id.js";

/**
 * Returns the request id, assigning one on first use. pino-http calls this as `genReqId`.
 * The exception filter calls it too: body-parser errors happen before the pino middleware
 * runs, so on a parser 413 or 400 `req.id` is not set yet.
 */
export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
  // pino-http types `req.id` as always present; it is absent until pino-http or this function runs.
  const existing: unknown = req.id;
  if (typeof existing === "string" && existing !== "") return existing;

  const header = req.headers["x-request-id"];
  const id = typeof header === "string" && REQUEST_ID_PATTERN.test(header) ? header : randomUUID();
  req.id = id;
  if (!res.headersSent) res.setHeader("x-request-id", id);
  return id;
}
