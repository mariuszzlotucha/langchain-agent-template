import { GraphRecursionError } from "@langchain/langgraph";
import { MiddlewareError, ToolCallLimitExceededError } from "langchain";
import { ZodError } from "zod";

export type AppErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "THREAD_BUSY"
  | "APPROVAL_PENDING"
  | "NO_PENDING_APPROVAL"
  | "IDEMPOTENCY_IN_PROGRESS"
  | "PAYLOAD_TOO_LARGE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "INVALID_DECISION"
  | "RUN_LIMIT_EXCEEDED"
  | "RUN_ABORTED"
  | "INTERNAL"
  | "UPSTREAM_UNAVAILABLE"
  | "RUN_TIMEOUT";

export const HTTP_STATUS: Readonly<Record<AppErrorCode, number>> = Object.freeze({
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  THREAD_BUSY: 409,
  APPROVAL_PENDING: 409,
  NO_PENDING_APPROVAL: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  PAYLOAD_TOO_LARGE: 413,
  IDEMPOTENCY_KEY_REUSED: 422,
  INVALID_DECISION: 422,
  RUN_LIMIT_EXCEEDED: 422,
  // Non-standard (nginx "client closed request").
  RUN_ABORTED: 499,
  INTERNAL: 500,
  UPSTREAM_UNAVAILABLE: 503,
  RUN_TIMEOUT: 504,
});

export class AppError extends Error {
  override readonly name = "AppError";
  readonly code: AppErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  /** `cause` reaches logs only; the HTTP body is built from `code`, `message` and `details`. */
  constructor(
    code: AppErrorCode,
    message: string,
    details?: Record<string, unknown>,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    if (details !== undefined) this.details = details;
  }
}

/** Reads a field from any object; anything else has no fields. */
function field(error: unknown, key: "name" | "status"): unknown {
  return typeof error === "object" && error !== null
    ? (error as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Rules run in order. From rule 3 on, the message is fixed per code and the
 * original goes to `cause` only: provider and DB messages may carry secrets.
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (MiddlewareError.isInstance(error) && error.cause !== undefined) {
    return toAppError(error.cause);
  }
  const cause = { cause: error };
  if (error instanceof ZodError) {
    const paths = [...new Set(error.issues.map((issue) => issue.path.map(String).join(".")))];
    return new AppError("VALIDATION_FAILED", "Invalid input", { paths }, cause);
  }
  if (error instanceof GraphRecursionError || error instanceof ToolCallLimitExceededError) {
    return new AppError("RUN_LIMIT_EXCEEDED", "Run limit exceeded", undefined, cause);
  }
  const name = field(error, "name");
  const status = field(error, "status");
  if (name === "TimeoutError")
    return new AppError("RUN_TIMEOUT", "Run timed out", undefined, cause);
  if (name === "AbortError") return new AppError("RUN_ABORTED", "Run aborted", undefined, cause);
  if (
    (typeof status === "number" && (status === 429 || status >= 500)) ||
    (typeof name === "string" && name.startsWith("APIConnection"))
  ) {
    return new AppError("UPSTREAM_UNAVAILABLE", "Upstream service unavailable", undefined, cause);
  }
  return new AppError("INTERNAL", "Internal error", undefined, cause);
}
