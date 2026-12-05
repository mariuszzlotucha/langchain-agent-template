import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { LeaseHandle, ThreadLease } from "../ports/thread-lease.js";

/** Lease shared by every app instance on one database (table `thread_leases`, task 4.3). */
export class PgThreadLease implements ThreadLease {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /** Takes over only an expired row; an unexpired one gives `null`. Time comes from the database. */
  async acquire(threadId: string, ttlMs: number): Promise<LeaseHandle | null> {
    const owner = randomUUID();
    const { rowCount } = await this.#pool.query(
      `INSERT INTO thread_leases (thread_id, owner, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3::double precision / 1000.0))
       ON CONFLICT (thread_id) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
       WHERE thread_leases.expires_at < now()
       RETURNING owner`,
      [threadId, owner, ttlMs],
    );
    if (rowCount !== 1) return null;
    return {
      // Deletes only its own row: a stale handle never frees a lease taken over after expiry.
      release: async () => {
        await this.#pool.query("DELETE FROM thread_leases WHERE thread_id = $1 AND owner = $2", [
          threadId,
          owner,
        ]);
      },
    };
  }
}
