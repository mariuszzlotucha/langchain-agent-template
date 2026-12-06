import { describe, expect, it } from "vitest";
import { InMemoryRateLimiter } from "../../../src/adapters/in-memory-rate-limiter.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { describeRateLimiterContract } from "../../support/contracts/rate-limiter.contract.js";

const T0 = new Date("2026-12-06T10:00:30.000Z");

describeRateLimiterContract(
  "InMemoryRateLimiter",
  async () => new InMemoryRateLimiter(new FixedClock(T0)),
);

describe("InMemoryRateLimiter", () => {
  it("gives the seconds left in the current minute", async () => {
    const limiter = new InMemoryRateLimiter(new FixedClock(T0));
    await limiter.hit("k", 1);

    expect(await limiter.hit("k", 1)).toEqual({ allowed: false, retryAfterSeconds: 30 });
  });

  it("allows the key again 61 s later, in the next window", async () => {
    const clock = new FixedClock(T0);
    const limiter = new InMemoryRateLimiter(clock);
    await limiter.hit("k", 1);
    expect((await limiter.hit("k", 1)).allowed).toBe(false);

    clock.set(new Date(T0.getTime() + 61_000));

    expect(await limiter.hit("k", 1)).toEqual({ allowed: true });
  });

  it("keeps only the windows of the current minute", async () => {
    const clock = new FixedClock(T0);
    const limiter = new InMemoryRateLimiter(clock);
    await limiter.hit("a", 5);
    await limiter.hit("b", 5);
    expect(limiter.size).toBe(2);

    clock.set(new Date(T0.getTime() + 60_000));
    await limiter.hit("c", 5);

    expect(limiter.size).toBe(1);
  });
});
