import type pg from "pg";
import type { RateLimitDecision, RateLimiter } from "../ports/rate-limiter.js";

interface HitRow {
  hits: number;
  retry_after: number;
}

/**
 * Rate limiter in table `rate_limits` (migration 006): one counter per key and minute, shared by
 * every instance on the database. The first hit of a window removes windows older than 10 minutes.
 */
export class PgRateLimiter implements RateLimiter {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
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
      await this.#pool.query(
        "DELETE FROM rate_limits WHERE window_start < now() - interval '10 minutes'",
      );
    }
    if (row.hits <= limitPerMinute) return { allowed: true };
    return { allowed: false, retryAfterSeconds: row.retry_after };
  }
}
