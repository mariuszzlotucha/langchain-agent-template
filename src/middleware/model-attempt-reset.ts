import { createMiddleware } from "langchain";

/** What a failed model attempt writes to the `custom` stream; `mapStreamChunk` makes it `retry`. */
export const MODEL_RETRY_MARKER = { type: "model_retry" } as const;

/**
 * Marks every failed model attempt in the `custom` stream, then rethrows the same error. It sits
 * inside `modelRetryMiddleware` and `modelFallbackMiddleware`, so it sees each attempt: the client
 * gets an SSE `retry` and drops the `token` text of the failed attempt before the next one streams.
 * A successful attempt passes unchanged. Without a stream (`invoke`) there is no `writer`, so
 * nothing is written.
 */
export function modelAttemptResetMiddleware() {
  return createMiddleware({
    name: "ModelAttemptReset",
    wrapModelCall: async (request, handler) => {
      try {
        return await handler(request);
      } catch (error) {
        request.runtime.writer?.({ ...MODEL_RETRY_MARKER });
        throw error;
      }
    },
  });
}
