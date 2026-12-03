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
]);

function toResponseError(exception: unknown): AppError {
  if (exception instanceof HttpException) {
    // Nest wraps body-parser errors too: too large body is 413, malformed JSON is 400.
    const mapped = HTTP_STATUS_TO_ERROR.get(exception.getStatus());
    if (mapped !== undefined) {
      return new AppError(mapped.code, mapped.message, undefined, { cause: exception });
    }
  }
  return toAppError(exception);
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
      res.end();
      return;
    }

    const appError = toResponseError(exception);
    const requestId = resolveRequestId(req, res);
    const { code, httpStatus, message } = appError;
    if (httpStatus >= 500) {
      this.logger.error(
        { err: exception, code, requestId },
        "request failed",
        AppExceptionFilter.name,
      );
    } else {
      this.logger.log({ code, requestId }, "request rejected", AppExceptionFilter.name);
    }
    // `details` stay out of the body: they may echo input keys.
    res.status(httpStatus).json({ error: { code, message, requestId } });
  }
}
