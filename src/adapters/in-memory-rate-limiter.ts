import type { Clock } from "../ports/clock.js";
import type { RateLimitDecision, RateLimiter } from "../ports/rate-limiter.js";

const WINDOW_MS = 60_000;

/**
 * Rate limiter of one process, lost on restart. Keeps only the windows of the current minute:
 * the first hit in a new minute drops every older window.
 */
export class InMemoryRateLimiter implements RateLimiter {
  readonly #clock: Clock;
  readonly #hits = new Map<string, number>();
  #windowStart = Number.NaN;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /** Keys with hits in the current window. */
  get size(): number {
    return this.#hits.size;
  }

  async hit(key: string, limitPerMinute: number): Promise<RateLimitDecision> {
    const now = this.#clock.now().getTime();
    const windowStart = Math.floor(now / WINDOW_MS) * WINDOW_MS;
    if (windowStart !== this.#windowStart) {
      this.#hits.clear();
      this.#windowStart = windowStart;
    }
    const hits = (this.#hits.get(key) ?? 0) + 1;
    this.#hits.set(key, hits);
    if (hits <= limitPerMinute) return { allowed: true };
    // Same rounding as PgRateLimiter: at least 1 s, up to the end of the window.
    const retryAfterSeconds = Math.max(1, Math.ceil((windowStart + WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
}
