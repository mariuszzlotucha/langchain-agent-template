import type pg from "pg";
import { describe, expect, it } from "vitest";
import { PgIdempotencyStore } from "../../../src/adapters/pg-idempotency-store.js";

/**
 * Pool stand-in where every insert loses to another holder and the read finds no entry: the
 * holder abandons the key each time between the insert and the read. Stops after 20 queries,
 * so an unbounded retry fails the test instead of hanging it.
 */
function vanishingEntryPool() {
  const queries: string[] = [];
  const pool = {
    query: async (sql: string) => {
      queries.push(sql.trim().split(/\s+/)[0] ?? "");
      if (queries.length > 20) throw new Error("begin keeps retrying");
      return { rows: [], rowCount: 0 };
    },
  };
  return { pool: pool as unknown as pg.Pool, queries };
}

describe("PgIdempotencyStore.begin", () => {
  it("retries once when the entry vanishes between insert and read, then reports in_progress", async () => {
    const { pool, queries } = vanishingEntryPool();
    const store = new PgIdempotencyStore(pool);

    await expect(store.begin("t1", "k1", "hash-a")).resolves.toEqual({ kind: "in_progress" });

    expect(queries.filter((query) => query === "INSERT")).toHaveLength(2);
  });
});
