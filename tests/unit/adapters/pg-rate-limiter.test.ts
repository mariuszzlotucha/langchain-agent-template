import type pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { PgRateLimiter } from "../../../src/adapters/pg-rate-limiter.js";

/** A pool whose upsert returns `hits` and whose cleanup `DELETE` runs `cleanup`. */
function poolWith(hits: number, cleanup: () => Promise<unknown>) {
  const query = vi.fn(async (sql: string) => {
    if (sql.startsWith("DELETE")) return cleanup();
    return { rows: [{ hits, retry_after: 30 }] };
  });
  return { pool: { query } as unknown as pg.Pool, query };
}

describe("PgRateLimiter cleanup", () => {
  it("answers the first hit of a window without waiting for the cleanup", async () => {
    const { pool, query } = poolWith(1, () => new Promise(() => {}));

    expect(await new PgRateLimiter(pool).hit("t1:h_a", 3)).toEqual({ allowed: true });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("passes a failed cleanup to onCleanupError and still answers", async () => {
    const failure = new Error("db down");
    const { pool } = poolWith(1, () => Promise.reject(failure));
    const onCleanupError = vi.fn();

    expect(await new PgRateLimiter(pool, { onCleanupError }).hit("t1:h_a", 3)).toEqual({
      allowed: true,
    });
    await vi.waitFor(() => expect(onCleanupError).toHaveBeenCalledWith(failure));
  });

  it("does not clean up on a later hit of the window", async () => {
    const { pool, query } = poolWith(2, async () => ({ rows: [] }));

    await new PgRateLimiter(pool).hit("t1:h_a", 3);

    expect(query).toHaveBeenCalledTimes(1);
  });
});
