/**
 * Retries of the agent's model call by `modelRetryMiddleware` (`src/middleware/stack.ts`): 3
 * attempts with exponential backoff. The same numbers set the time budget `loadEnv` checks.
 */
export const MODEL_RETRY = {
  maxRetries: 2,
  initialDelayMs: 500,
  maxDelayMs: 8000,
  backoffFactor: 2,
} as const;

/** `modelRetryMiddleware` adds up to ±25% random jitter to every delay. */
const MAX_JITTER = 0.25;

/** Sum of the longest waits between the attempts of one model, jitter included. */
function maxRetryDelaysMs(): number {
  let total = 0;
  for (let retry = 0; retry < MODEL_RETRY.maxRetries; retry++) {
    const delay = Math.min(
      MODEL_RETRY.initialDelayMs * MODEL_RETRY.backoffFactor ** retry,
      MODEL_RETRY.maxDelayMs,
    );
    total += delay * (1 + MAX_JITTER);
  }
  return total;
}

/**
 * Longest time of one model call of the agent: every attempt of the main model times out, then
 * (when a fallback model is set) every attempt of the fallback model, plus the waits between
 * attempts. A `Retry-After` from the provider does not lengthen a wait: the support stack cuts
 * `retryAfterMs` to `initialDelayMs` (`capRetryAfter` in `src/middleware/stack.ts`), which is no
 * more than any backoff wait counted here.
 */
export function worstCaseModelCallMs(timeouts: {
  modelTimeoutMs: number;
  fallbackTimeoutMs: number | null;
}): number {
  const attempts = MODEL_RETRY.maxRetries + 1;
  const oneModel = (timeoutMs: number) => attempts * timeoutMs + maxRetryDelaysMs();
  return (
    oneModel(timeouts.modelTimeoutMs) +
    (timeouts.fallbackTimeoutMs === null ? 0 : oneModel(timeouts.fallbackTimeoutMs))
  );
}
