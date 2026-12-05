import { describe, expect, it } from "vitest";
import { InMemoryThreadLease } from "../../../src/adapters/in-memory-thread-lease.js";
import { describeThreadLeaseContract } from "../../support/contracts/thread-lease.contract.js";

describeThreadLeaseContract("InMemoryThreadLease", async () => new InMemoryThreadLease());

describe("InMemoryThreadLease", () => {
  it("expires by the injected clock", async () => {
    let now = 1_000;
    const lease = new InMemoryThreadLease(() => now);
    expect(await lease.acquire("conv:t1:h_a:c1", 100)).not.toBeNull();

    now = 1_099;
    expect(await lease.acquire("conv:t1:h_a:c1", 100)).toBeNull();

    now = 1_100;
    expect(await lease.acquire("conv:t1:h_a:c1", 100)).not.toBeNull();
  });

  it("ignores a second release of the same handle", async () => {
    const lease = new InMemoryThreadLease();
    const first = await lease.acquire("conv:t1:h_a:c1", 60_000);
    await first?.release();
    const second = await lease.acquire("conv:t1:h_a:c1", 60_000);

    await first?.release();

    expect(second).not.toBeNull();
    expect(await lease.acquire("conv:t1:h_a:c1", 60_000)).toBeNull();
  });
});
