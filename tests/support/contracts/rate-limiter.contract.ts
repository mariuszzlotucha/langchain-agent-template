import { describe, expect, it } from "vitest";
import type { RateLimiter } from "../../../src/ports/rate-limiter.js";

/**
 * Cases every `RateLimiter` adapter must pass: `InMemoryRateLimiter` and `PgRateLimiter`. The
 * factory gives a limiter without hits, early enough in a minute window that the case does not
 * cross into the next one.
 */
export function describeRateLimiterContract(
  name: string,
  factory: () => Promise<RateLimiter>,
): void {
  describe(`RateLimiter contract: ${name}`, () => {
    it("allows hits up to the limit and denies the next one with retryAfterSeconds 1-60", async () => {
      const limiter = await factory();

      expect(await limiter.hit("t1:h_a", 2)).toEqual({ allowed: true });
      expect(await limiter.hit("t1:h_a", 2)).toEqual({ allowed: true });
      const denied = await limiter.hit("t1:h_a", 2);

      expect(denied.allowed).toBe(false);
      if (denied.allowed) return;
      expect(Number.isInteger(denied.retryAfterSeconds)).toBe(true);
      expect(denied.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(denied.retryAfterSeconds).toBeLessThanOrEqual(60);
    });

    it("allows exactly the limit out of parallel hits on one key", async () => {
      const limiter = await factory();

      const decisions = await Promise.all(
        Array.from({ length: 10 }, () => limiter.hit("t1:h_race", 3)),
      );

      expect(decisions.filter((d) => d.allowed)).toHaveLength(3);
    });

    it("counts each key on its own", async () => {
      const limiter = await factory();
      await limiter.hit("t1:h_a", 1);

      expect((await limiter.hit("t1:h_a", 1)).allowed).toBe(false);
      expect(await limiter.hit("t1:h_b", 1)).toEqual({ allowed: true });
    });
  });
}
