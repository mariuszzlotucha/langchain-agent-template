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
  | "APPROVAL_EXPIRED"
  | "IDEMPOTENCY_IN_PROGRESS"
  | "PAYLOAD_TOO_LARGE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "INVALID_DECISION"
  | "RUN_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "BUDGET_EXCEEDED"
  | "RUN_ABORTED"
  | "INTERNAL"
  | "UPSTREAM_UNAVAILABLE"
  | "INDEX_NOT_READY"
  | "RUN_TIMEOUT";

export const HTTP_STATUS: Readonly<Record<AppErrorCode, number>> = Object.freeze({
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  THREAD_BUSY: 409,
  APPROVAL_PENDING: 409,
  NO_PENDING_APPROVAL: 409,
  APPROVAL_EXPIRED: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  PAYLOAD_TOO_LARGE: 413,
  IDEMPOTENCY_KEY_REUSED: 422,
  INVALID_DECISION: 422,
  RUN_LIMIT_EXCEEDED: 422,
  // `details.retryAfterSeconds` becomes the `Retry-After` header (AppExceptionFilter).
  RATE_LIMITED: 429,
  // The tenant's daily token budget (TenantBudgetGuard); the same `Retry-After` rule.
  BUDGET_EXCEEDED: 429,
  // Non-standard (nginx "client closed request").
  RUN_ABORTED: 499,
  INTERNAL: 500,
  UPSTREAM_UNAVAILABLE: 503,
  // `/v1/ready`: no manifest of INDEX_VERSION, or one built with other settings.
  INDEX_NOT_READY: 503,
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
function field(error: unknown, key: "name" | "status" | "statusCode" | "message"): unknown {
  return typeof error === "object" && error !== null
    ? (error as Record<string, unknown>)[key]
    : undefined;
}

/** Name of the error's class; `undefined` for anything that is not an object with a constructor. */
function className(error: unknown): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  return (Object.getPrototypeOf(error) as { constructor?: { name?: unknown } } | null)?.constructor
    ?.name;
}

/** `TypeError` messages of Node's fetch for a connection that failed or was cut mid-response. */
const FETCH_FAILURES: ReadonlySet<unknown> = new Set(["fetch failed", "terminated"]);

function startsWithApiConnection(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("APIConnection");
}

/** Deeper chains are treated as a cycle: the current node falls through to rule 3. */
const MAX_UNWRAP = 10;
/** `details.paths` echoes input keys into the body and logs, so it stays short. */
const MAX_PATHS = 20;

/**
 * Rules run in order. From rule 3 on, the message is fixed per code and the
 * original goes to `cause` only: provider and DB messages may carry secrets.
 * Never throws: it runs inside error handlers, and hostile inputs (cyclic
 * `cause`, throwing getters, revoked proxies) end as INTERNAL.
 */
export function toAppError(error: unknown): AppError {
  try {
    let current = error;
    for (let depth = 0; depth < MAX_UNWRAP; depth++) {
      if (current instanceof AppError) return current;
      if (!MiddlewareError.isInstance(current) || current.cause === undefined) break;
      current = current.cause;
    }
    return classify(current);
  } catch {
    return new AppError("INTERNAL", "Internal error", undefined, { cause: error });
  }
}

/**
 * Rules 3-8 for an error that is neither an AppError nor a MiddlewareError with a cause:
 * 3 ZodError, 4 run limits, 5 timeouts (TimeoutError, provider APIConnectionTimeoutError),
 * 6 AbortError, 7 provider 429/5xx, connection errors and CircuitOpenError (the open model circuit
 * of `src/middleware/circuit-breaker.ts`, matched by name), 8 INTERNAL.
 *
 * Rules 5 and 7 are also what the model circuit counts as a failure of the provider
 * (`isModelFailure`), so they read every shape the provider SDKs use
 * (`tests/unit/models/provider-failures.test.ts` pins them): the HTTP status is `status` (OpenAI,
 * Anthropic) or `statusCode` (OpenRouter); a connection error is an `APIConnection*` name
 * (Anthropic), an `APIConnection*` class whose `name` is still `Error` (OpenAI), or the
 * `TypeError` of Node's fetch (OpenRouter, a stream cut mid-response).
 */
function classify(error: unknown): AppError {
  const cause = { cause: error };
  if (error instanceof ZodError) {
    const all = [...new Set(error.issues.map((issue) => issue.path.map(String).join(".")))];
    const paths = all.filter((path) => path !== "");
    const details =
      paths.length > MAX_PATHS ? { paths: paths.slice(0, MAX_PATHS), truncated: true } : { paths };
    return new AppError("VALIDATION_FAILED", "Invalid input", details, cause);
  }
  const name = field(error, "name");
  const kind = className(error);
  const status = field(error, "status") ?? field(error, "statusCode");
  // Rule 4: GraphRecursionError, ToolCallLimitExceededError and ModelCallLimitMiddlewareError.
  // Name fallback: instanceof fails if a second copy of the package is installed.
  // ModelCallLimitMiddlewareError matches by name only: langchain does not export its class.
  if (
    error instanceof GraphRecursionError ||
    error instanceof ToolCallLimitExceededError ||
    name === "GraphRecursionError" ||
    name === "ToolCallLimitExceededError" ||
    name === "ModelCallLimitMiddlewareError"
  ) {
    return new AppError("RUN_LIMIT_EXCEEDED", "Run limit exceeded", undefined, cause);
  }
  // Rule 5 runs before rule 7: the provider SDK timeout is also an "APIConnection*" error.
  if (
    name === "TimeoutError" ||
    name === "APIConnectionTimeoutError" ||
    kind === "APIConnectionTimeoutError"
  )
    return new AppError("RUN_TIMEOUT", "Run timed out", undefined, cause);
  if (name === "AbortError") return new AppError("RUN_ABORTED", "Run aborted", undefined, cause);
  if (
    (typeof status === "number" && (status === 429 || status >= 500)) ||
    startsWithApiConnection(name) ||
    startsWithApiConnection(kind) ||
    (name === "TypeError" && FETCH_FAILURES.has(field(error, "message"))) ||
    name === "CircuitOpenError"
  ) {
    return new AppError("UPSTREAM_UNAVAILABLE", "Upstream service unavailable", undefined, cause);
  }
  return new AppError("INTERNAL", "Internal error", undefined, cause);
}

/**
 * Error of a run whose `signal` reached its time limit. Provider SDKs report an abort by the
 * signal differently: `@langchain/openai` throws `AbortError` even when the signal timed out.
 * When an `AbortError` comes from a signal whose reason is a `TimeoutError`, the run timed out,
 * so this gives `RUN_TIMEOUT` with the original error as `cause`. Only `AbortError` is renamed;
 * any other error is returned unchanged for `toAppError`. On the agent path LangGraph aborts the
 * run itself once the signal fires and throws the signal's reason (`TimeoutError`), so a provider
 * error (e.g. 429) thrown at the moment of the deadline still ends as `RUN_TIMEOUT`.
 */
export function runTimeoutError(signal: AbortSignal, error: unknown): unknown {
  if (!(error instanceof Error) || error.name !== "AbortError") return error;
  const reason: unknown = signal.reason;
  if (signal.aborted && reason instanceof Error && reason.name === "TimeoutError") {
    return new AppError("RUN_TIMEOUT", "Run timed out", undefined, { cause: error });
  }
  return error;
}
