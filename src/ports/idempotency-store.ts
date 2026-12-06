/** Result of `begin` for one `(tenantId, key)`. */
export type IdempotencyBegin =
  | { kind: "new" }
  | { kind: "in_progress" }
  | { kind: "mismatch" }
  | { kind: "completed"; statusCode: number; response: unknown };

/**
 * Store of idempotency keys per tenant. An entry older than `IDEMPOTENCY_TTL_MS` counts as
 * absent. In memory for one process; Postgres shares entries between instances.
 */
export interface IdempotencyStore {
  /**
   * `new` claims the key for this request. Otherwise: `mismatch` when the key came with another
   * `requestHash`, `in_progress` while the first request runs, `completed` with its response.
   */
  begin(tenantId: string, key: string, requestHash: string): Promise<IdempotencyBegin>;
  /** Stores the response of an `in_progress` entry; an already completed one stays as it is. */
  complete(tenantId: string, key: string, statusCode: number, response: unknown): Promise<void>;
  /** Deletes only an `in_progress` entry: a completed response stays. */
  abandon(tenantId: string, key: string): Promise<void>;
  /** Deletes every entry older than `IDEMPOTENCY_TTL_MS` and returns how many it deleted. */
  purgeExpired(): Promise<number>;
}

/** Lifetime of an idempotency entry: 24 hours. */
export const IDEMPOTENCY_TTL_MS = 86_400_000;
