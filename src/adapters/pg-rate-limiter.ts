import type pg from "pg";
import type { RateLimitDecision, RateLimiter } from "../ports/rate-limiter.js";

interface HitRow {
  hits: number;
  retry_after: number;
}

export interface PgRateLimiterOptions {
  /** Gets the error of a failed cleanup; the hit's answer does not depend on it. Default: ignore. */
  onCleanupError?: ((error: unknown) => void) | undefined;
}

/**
 * Rate limiter in table `rate_limits` (migration 006): one counter per key and minute, shared by
 * every instance on the database. The first hit of a window starts removing windows older than
 * 10 minutes and answers without waiting for it: the cleanup is not on the request path.
 */
export class PgRateLimiter implements RateLimiter {
  readonly #pool: pg.Pool;
  readonly #onCleanupError: (error: unknown) => void;

  constructor(pool: pg.Pool, options: PgRateLimiterOptions = {}) {
    this.#pool = pool;
    this.#onCleanupError = options.onCleanupError ?? (() => {});
  }

  async hit(key: string, limitPerMinute: number): Promise<RateLimitDecision> {
    const { rows } = await this.#pool.query<HitRow>(
      `INSERT INTO rate_limits (key, window_start, hits) VALUES ($1, date_trunc('minute', now()), 1)
       ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limits.hits + 1
       RETURNING hits, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_start + interval '1 minute' - now()))))::int AS retry_after`,
      [key],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("rate_limits upsert returned no row");
    if (row.hits === 1) {
      void this.#pool
        .query("DELETE FROM rate_limits WHERE window_start < now() - interval '10 minutes'")
        .catch((error: unknown) => this.#onCleanupError(error));
    }
    if (row.hits <= limitPerMinute) return { allowed: true };
    return { allowed: false, retryAfterSeconds: row.retry_after };
  }
}
