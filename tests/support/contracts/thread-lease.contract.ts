import { describe, expect, it } from "vitest";
import type { ThreadLease } from "../../../src/ports/thread-lease.js";

const TTL_MS = 60_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Cases every `ThreadLease` adapter must pass: in memory and Postgres. */
export function describeThreadLeaseContract(
  name: string,
  factory: () => Promise<ThreadLease>,
): void {
  describe(`ThreadLease contract: ${name}`, () => {
    it("gives null for a second acquire of the same thread", async () => {
      const lease = await factory();
      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).not.toBeNull();
      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).toBeNull();
    });

    it("gives a handle for another thread", async () => {
      const lease = await factory();
      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).not.toBeNull();
      expect(await lease.acquire("conv:t1:h_a:c2", TTL_MS)).not.toBeNull();
    });

    it("acquires again after release", async () => {
      const lease = await factory();
      const handle = await lease.acquire("conv:t1:h_a:c1", TTL_MS);
      await handle?.release();
      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).not.toBeNull();
    });

    it("acquires again after the lease expires", async () => {
      const lease = await factory();
      expect(await lease.acquire("conv:t1:h_a:c1", 50)).not.toBeNull();
      await sleep(80);
      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).not.toBeNull();
    });

    it("release of a stale handle does not free the new owner's lease", async () => {
      const lease = await factory();
      const stale = await lease.acquire("conv:t1:h_a:c1", 50);
      await sleep(80);
      const current = await lease.acquire("conv:t1:h_a:c1", TTL_MS);
      expect(current).not.toBeNull();

      await stale?.release();

      expect(await lease.acquire("conv:t1:h_a:c1", TTL_MS)).toBeNull();
    });

    it("gives exactly one handle when two acquires of the same thread race", async () => {
      const lease = await factory();

      const results = await Promise.all([
        lease.acquire("conv:t1:h_a:c1", TTL_MS),
        lease.acquire("conv:t1:h_a:c1", TTL_MS),
      ]);

      expect(results.filter((handle) => handle !== null)).toHaveLength(1);
    });
  });
}
