import type pg from "pg";
import {
  IDEMPOTENCY_TTL_MS,
  type IdempotencyBegin,
  type IdempotencyStore,
} from "../ports/idempotency-store.js";

interface IdempotencyRow {
  request_hash: string;
  state: "in_progress" | "completed";
  status_code: number | null;
  response: unknown;
}

/** Idempotency shared by every app instance on one database (table `idempotency_keys`, task 4.3). */
export class PgIdempotencyStore implements IdempotencyStore {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /**
   * Three steps: drop an entry older than the TTL, claim the key with an insert that a racing
   * insert cannot duplicate, else read the entry that holds the key.
   */
  async begin(tenantId: string, key: string, requestHash: string): Promise<IdempotencyBegin> {
    return this.#begin(tenantId, key, requestHash, 1);
  }

  async #begin(
    tenantId: string,
    key: string,
    requestHash: string,
    retriesLeft: number,
  ): Promise<IdempotencyBegin> {
    await this.#pool.query(
      `DELETE FROM idempotency_keys
       WHERE tenant_id = $1 AND key = $2
         AND created_at < now() - make_interval(secs => $3::double precision / 1000.0)`,
      [tenantId, key, IDEMPOTENCY_TTL_MS],
    );
    const inserted = await this.#pool.query(
      `INSERT INTO idempotency_keys (tenant_id, key, request_hash, state)
       VALUES ($1, $2, $3, 'in_progress')
       ON CONFLICT DO NOTHING
       RETURNING key`,
      [tenantId, key, requestHash],
    );
    if (inserted.rowCount === 1) return { kind: "new" };

    const { rows } = await this.#pool.query<IdempotencyRow>(
      `SELECT request_hash, state, status_code, response FROM idempotency_keys
       WHERE tenant_id = $1 AND key = $2`,
      [tenantId, key],
    );
    const row = rows[0];
    if (row === undefined) {
      // The holder abandoned the key between the insert and the read: claim it once more. If it
      // vanishes again, another request is churning on this key; the caller retries later (409).
      if (retriesLeft > 0) return this.#begin(tenantId, key, requestHash, retriesLeft - 1);
      return { kind: "in_progress" };
    }
    if (row.request_hash !== requestHash) return { kind: "mismatch" };
    if (row.state === "in_progress") return { kind: "in_progress" };
    return { kind: "completed", statusCode: row.status_code ?? 0, response: row.response };
  }

  /** `response` goes in as JSON text, so arrays stay `jsonb` arrays and not Postgres arrays. */
  async complete(
    tenantId: string,
    key: string,
    statusCode: number,
    response: unknown,
  ): Promise<void> {
    await this.#pool.query(
      `UPDATE idempotency_keys SET state = 'completed', status_code = $3, response = $4::jsonb
       WHERE tenant_id = $1 AND key = $2 AND state = 'in_progress'`,
      [tenantId, key, statusCode, JSON.stringify(response) ?? null],
    );
  }

  async abandon(tenantId: string, key: string): Promise<void> {
    await this.#pool.query(
      "DELETE FROM idempotency_keys WHERE tenant_id = $1 AND key = $2 AND state = 'in_progress'",
      [tenantId, key],
    );
  }

  /** Periodic cleanup (task 7.3): `begin` drops an old entry only when its key comes back. */
  async purgeExpired(): Promise<number> {
    const result = await this.#pool.query(
      `DELETE FROM idempotency_keys
       WHERE created_at < now() - make_interval(secs => $1::double precision / 1000.0)`,
      [IDEMPOTENCY_TTL_MS],
    );
    return result.rowCount ?? 0;
  }
}
