/** Outcome of one request: denied requests wait `retryAfterSeconds` (1-60) for the next window. */
export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Fixed one-minute window per key (task 10.4): `PgRateLimiter` (table `rate_limits`, shared by
 * instances) with `PERSISTENCE=postgres`, `InMemoryRateLimiter` (one process) with `memory`.
 */
export interface RateLimiter {
  /** Counts one request of `key`; allowed while the window has at most `limitPerMinute` hits. */
  hit(key: string, limitPerMinute: number): Promise<RateLimitDecision>;
}
