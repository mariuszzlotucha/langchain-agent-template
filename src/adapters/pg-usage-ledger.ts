import type pg from "pg";
import type { UsageLedger } from "../ports/usage-ledger.js";

/**
 * Usage ledger in table `usage_daily` (migration 007): one row per tenant and day, shared by
 * every instance on the database. `add` is one upsert, so parallel adds all count.
 */
export class PgUsageLedger implements UsageLedger {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async add(tenantId: string, day: string, tokens: number): Promise<void> {
    await this.#pool.query(
      `INSERT INTO usage_daily (tenant_id, day, tokens) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, day) DO UPDATE SET tokens = usage_daily.tokens + EXCLUDED.tokens`,
      [tenantId, day, tokens],
    );
  }

  async get(tenantId: string, day: string): Promise<number> {
    // `pg` returns a `bigint` column as text.
    const { rows } = await this.#pool.query<{ tokens: string }>(
      "SELECT tokens FROM usage_daily WHERE tenant_id = $1 AND day = $2",
      [tenantId, day],
    );
    const row = rows[0];
    return row === undefined ? 0 : Number(row.tokens);
  }
}
