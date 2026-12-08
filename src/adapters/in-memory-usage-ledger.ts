import type { UsageLedger } from "../ports/usage-ledger.js";

/** Usage ledger of one process, lost on restart. Keeps every day it was given: nothing is removed. */
export class InMemoryUsageLedger implements UsageLedger {
  /** Tokens per day, per tenant. */
  readonly #tenants = new Map<string, Map<string, number>>();

  async add(tenantId: string, day: string, tokens: number): Promise<void> {
    let days = this.#tenants.get(tenantId);
    if (days === undefined) {
      days = new Map();
      this.#tenants.set(tenantId, days);
    }
    days.set(day, (days.get(day) ?? 0) + tokens);
  }

  async get(tenantId: string, day: string): Promise<number> {
    return this.#tenants.get(tenantId)?.get(day) ?? 0;
  }
}
