import { describe, expect, it } from "vitest";
import type { IdempotencyStore } from "../../../src/ports/idempotency-store.js";

/** Cases every `IdempotencyStore` adapter must pass: in memory and Postgres. */
export function describeIdempotencyContract(
  name: string,
  factory: () => Promise<IdempotencyStore>,
): void {
  describe(`IdempotencyStore contract: ${name}`, () => {
    it("gives new for the first begin, then in_progress", async () => {
      const store = await factory();
      expect(await store.begin("t1", "k1", "hash-a")).toEqual({ kind: "new" });
      expect(await store.begin("t1", "k1", "hash-a")).toEqual({ kind: "in_progress" });
    });

    it("gives the stored response after complete", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");
      await store.complete("t1", "k1", 200, { a: 1 });

      expect(await store.begin("t1", "k1", "hash-a")).toEqual({
        kind: "completed",
        statusCode: 200,
        response: { a: 1 },
      });
    });

    it("gives mismatch for the same key with another request hash", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");
      expect(await store.begin("t1", "k1", "hash-b")).toEqual({ kind: "mismatch" });

      await store.complete("t1", "k1", 200, { a: 1 });
      expect(await store.begin("t1", "k1", "hash-b")).toEqual({ kind: "mismatch" });
    });

    it("gives new again after abandon", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");
      await store.abandon("t1", "k1");

      expect(await store.begin("t1", "k1", "hash-a")).toEqual({ kind: "new" });
    });

    it("keeps a completed entry after abandon", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");
      await store.complete("t1", "k1", 201, { id: "x" });
      await store.abandon("t1", "k1");

      expect(await store.begin("t1", "k1", "hash-a")).toEqual({
        kind: "completed",
        statusCode: 201,
        response: { id: "x" },
      });
    });

    it("a late complete does not overwrite a completed entry", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");
      await store.complete("t1", "k1", 201, { id: "x" });
      await store.complete("t1", "k1", 500, { error: "late" });

      expect(await store.begin("t1", "k1", "hash-a")).toEqual({
        kind: "completed",
        statusCode: 201,
        response: { id: "x" },
      });
    });

    it("gives new for the same key of another tenant", async () => {
      const store = await factory();
      await store.begin("t1", "k1", "hash-a");

      expect(await store.begin("t2", "k1", "hash-a")).toEqual({ kind: "new" });
    });

    it("gives exactly one new when two begins race", async () => {
      const store = await factory();

      const results = await Promise.all([
        store.begin("t1", "k1", "hash-a"),
        store.begin("t1", "k1", "hash-a"),
      ]);

      expect(results.filter((result) => result.kind === "new")).toHaveLength(1);
      expect(results.filter((result) => result.kind === "in_progress")).toHaveLength(1);
    });
  });
}
