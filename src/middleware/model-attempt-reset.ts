import { stampRetryable } from "@langchain/core/errors";
import { createMiddleware } from "langchain";

/** What a failed model attempt writes to the `custom` stream; `mapStreamChunk` makes it `retry`. */
export const MODEL_RETRY_MARKER = { type: "model_retry" } as const;

/**
 * Marks every failed model attempt in the `custom` stream, then rethrows the same error. It sits
 * inside `modelRetryMiddleware` and `modelFallbackMiddleware`, so it sees each attempt: the client
 * gets an SSE `retry` and drops the `token` text of the failed attempt before the next one streams.
 * A successful attempt passes unchanged. Without a stream (`invoke`) there is no `writer`, so
 * nothing is written.
 *
 * After the run's signal is aborted (client gone, `RUN_TIMEOUT_MS`) no new attempt starts: the
 * signal's reason is thrown instead, and the error of an attempt that failed after the abort is
 * marked not retryable. So `modelRetryMiddleware` stops, and the attempts of
 * `modelFallbackMiddleware` end here without calling the fallback model.
 */
export function modelAttemptResetMiddleware() {
  return createMiddleware({
    name: "ModelAttemptReset",
    wrapModelCall: async (request, handler) => {
      const signal = request.runtime.signal;
      if (signal?.aborted) throw notRetryable(signal.reason ?? new Error("Aborted"));
      try {
        return await handler(request);
      } catch (error) {
        request.runtime.writer?.({ ...MODEL_RETRY_MARKER });
        throw signal?.aborted ? notRetryable(error) : error;
      }
    },
  });
}

/** The same error, marked not retryable when it is an object (the marker is a symbol property). */
function notRetryable(error: unknown): unknown {
  return typeof error === "object" && error !== null ? stampRetryable(error, false) : error;
}
