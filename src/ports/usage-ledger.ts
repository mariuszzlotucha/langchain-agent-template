/**
 * Tokens of model calls per tenant and UTC day (`utcDay`): `PgUsageLedger` (table `usage_daily`,
 * shared by instances) with `PERSISTENCE=postgres`, `InMemoryUsageLedger` (one process, lost on
 * restart) with `memory`.
 */
export interface UsageLedger {
  /** Adds `tokens` to the counter of `tenantId` and `day`; parallel adds all count. */
  add(tenantId: string, day: string, tokens: number): Promise<void>;
  /** The counter of `tenantId` and `day`; 0 without an entry. */
  get(tenantId: string, day: string): Promise<number>;
}
