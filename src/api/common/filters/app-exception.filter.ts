import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Logger } from "nestjs-pino";
import { AppError, type AppErrorCode, toAppError } from "../../../errors/app-error.js";
import { resolveRequestId } from "../request-id.js";

/** Fixed messages: `HttpException.message` may carry parser text (e.g. JSON position) or input. */
const HTTP_STATUS_TO_ERROR: ReadonlyMap<number, { code: AppErrorCode; message: string }> = new Map([
  [HttpStatus.NOT_FOUND, { code: "NOT_FOUND", message: "Not found" }],
  [HttpStatus.PAYLOAD_TOO_LARGE, { code: "PAYLOAD_TOO_LARGE", message: "Payload too large" }],
  [HttpStatus.BAD_REQUEST, { code: "VALIDATION_FAILED", message: "Invalid input" }],
  [HttpStatus.UNAUTHORIZED, { code: "UNAUTHENTICATED", message: "Unauthenticated" }],
  [HttpStatus.FORBIDDEN, { code: "FORBIDDEN", message: "Forbidden" }],
]);

/** Any other client error (405, 409, 422, 429…) from Nest: never reported as a server failure. */
const OTHER_CLIENT_ERROR = { code: "VALIDATION_FAILED", message: "Invalid input" } as const;

function toResponseError(exception: unknown): AppError {
  if (exception instanceof HttpException) {
    // Nest wraps body-parser errors too: too large body is 413, malformed JSON is 400.
    const status = exception.getStatus();
    const mapped =
      HTTP_STATUS_TO_ERROR.get(status) ??
      (status >= 400 && status < 500 ? OTHER_CLIENT_ERROR : undefined);
    if (mapped !== undefined) {
      return new AppError(mapped.code, mapped.message, undefined, { cause: exception });
    }
  }
  // Only 5xx HttpException and non-HTTP errors reach the shared mapping.
  return toAppError(exception);
}

/** Codes of a refusal that ends by itself: the client is told when to try again. */
const RETRY_AFTER_CODES: ReadonlySet<AppErrorCode> = new Set(["RATE_LIMITED", "BUDGET_EXCEEDED"]);

/**
 * Seconds of `Retry-After`: only RATE_LIMITED and BUDGET_EXCEEDED with a positive integer
 * `details.retryAfterSeconds`.
 */
function retryAfterSeconds({ code, details }: AppError): number | undefined {
  if (!RETRY_AFTER_CODES.has(code)) return undefined;
  const value = details?.retryAfterSeconds;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * The open model circuit rejected the request (`CircuitOpenError` of
 * `src/middleware/circuit-breaker.ts`, matched by name like in `toAppError`, which keeps the
 * unwrapped error as `cause`).
 */
function isCircuitOpen(appError: AppError): boolean {
  const cause: unknown = appError.cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { name?: unknown }).name === "CircuitOpenError"
  );
}

/** Every error, from Nest or from the core, ends as `{ error: { code, message, requestId } }`. */
@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    if (res.headersSent) {
      // Mid-stream failure (e.g. SSE): the status is already sent, so only log and close.
      this.logger.error(
        { err: exception, requestId: resolveRequestId(req, res) },
        "request failed after headers were sent",
        AppExceptionFilter.name,
      );
      res.end();
      return;
    }

    const appError = toResponseError(exception);
    const requestId = resolveRequestId(req, res);
    const { code, details, httpStatus, message } = appError;
    if (isCircuitOpen(appError)) {
      // The opening is logged once, as a transition (`createCore`). Every request rejected until
      // the circuit closes is that same known state: one warn line, without the error and stack.
      this.logger.warn(
        { code, requestId },
        "request rejected: model circuit open",
        AppExceptionFilter.name,
      );
    } else if (httpStatus >= 500) {
      this.logger.error(
        { err: exception, code, requestId },
        "request failed",
        AppExceptionFilter.name,
      );
    } else {
      // `details` (e.g. capped `paths` from ZodValidationPipe) go to the log only.
      this.logger.log({ code, details, requestId }, "request rejected", AppExceptionFilter.name);
    }
    const retryAfter = retryAfterSeconds(appError);
    if (retryAfter !== undefined) res.setHeader("Retry-After", String(retryAfter));
    // `details` stay out of the body: they may echo input keys.
    res.status(httpStatus).json({ error: { code, message, requestId } });
  }
}
