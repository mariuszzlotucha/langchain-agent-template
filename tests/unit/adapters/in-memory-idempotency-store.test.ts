import { describe, expect, it } from "vitest";
import { InMemoryIdempotencyStore } from "../../../src/adapters/in-memory-idempotency-store.js";
import { IDEMPOTENCY_TTL_MS } from "../../../src/ports/idempotency-store.js";
import { describeIdempotencyContract } from "../../support/contracts/idempotency-store.contract.js";

describeIdempotencyContract("InMemoryIdempotencyStore", async () => new InMemoryIdempotencyStore());

describe("InMemoryIdempotencyStore", () => {
  it("drops an entry older than the TTL by the injected clock", async () => {
    let now = 1_000;
    const store = new InMemoryIdempotencyStore(() => now);
    await store.begin("t1", "k1", "hash-a");
    await store.complete("t1", "k1", 200, { a: 1 });

    now = 1_000 + IDEMPOTENCY_TTL_MS;
    expect(await store.begin("t1", "k1", "hash-b")).toEqual({ kind: "mismatch" });

    now = 1_000 + IDEMPOTENCY_TTL_MS + 1;
    expect(await store.begin("t1", "k1", "hash-b")).toEqual({ kind: "new" });
  });
});
