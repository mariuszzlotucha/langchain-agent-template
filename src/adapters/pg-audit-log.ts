import type pg from "pg";
import type { AuditDetails, AuditEntry, AuditLog } from "../ports/audit-log.js";

/** The pool, or a client inside a transaction (`PgTicketRepository.recordRefund`). */
type Queryable = Pick<pg.Pool, "query"> | pg.PoolClient;

/**
 * The one `INSERT` into `audit_events`, shared by `PgAuditLog` and by `PgTicketRepository`, which
 * writes `refund.executed` in the transaction of the refund.
 */
export async function insertAuditEntry(db: Queryable, entry: AuditEntry): Promise<void> {
  // `details` goes as JSON text: pg would turn a top-level array into a Postgres array.
  await db.query(
    `INSERT INTO audit_events (tenant_id, type, actor_id_hash, subject_id, at, details)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT DO NOTHING`,
    [
      entry.tenantId,
      entry.type,
      entry.actorUserIdHash,
      entry.subjectId,
      entry.at,
      JSON.stringify(entry.details),
    ],
  );
}

interface AuditRow {
  type: string;
  tenant_id: string;
  actor_id_hash: string;
  subject_id: string;
  at: Date;
  details: AuditDetails;
}

/**
 * Audit log in table `audit_events` (migration 005). Only `INSERT` and `SELECT`: entries are
 * never changed or deleted. A second `triage.escalated` with the same tenant, subject and
 * `details.interruptId` hits the partial unique index and is skipped (`ON CONFLICT DO NOTHING`).
 */
export class PgAuditLog implements AuditLog {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async append(entry: AuditEntry): Promise<void> {
    await insertAuditEntry(this.#pool, entry);
  }

  async list(tenantId: string, subjectId: string): Promise<AuditEntry[]> {
    const { rows } = await this.#pool.query<AuditRow>(
      `SELECT type, tenant_id, actor_id_hash, subject_id, at, details FROM audit_events
       WHERE tenant_id = $1 AND subject_id = $2
       ORDER BY id`,
      [tenantId, subjectId],
    );
    return rows.map((row) => ({
      type: row.type,
      tenantId: row.tenant_id,
      actorUserIdHash: row.actor_id_hash,
      subjectId: row.subject_id,
      details: row.details,
      at: row.at,
    }));
  }
}
