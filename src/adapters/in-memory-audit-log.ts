import type { AuditEntry, AuditLog } from "../ports/audit-log.js";

/** Audit log for one process, lost on restart. */
export class InMemoryAuditLog implements AuditLog {
  readonly #entries: AuditEntry[] = [];

  async append(entry: AuditEntry): Promise<void> {
    // Copies, so a caller changing its object later does not change the log.
    this.#entries.push({ ...entry, details: { ...entry.details }, at: new Date(entry.at) });
  }

  async list(tenantId: string, subjectId: string): Promise<AuditEntry[]> {
    return this.#entries
      .filter((entry) => entry.tenantId === tenantId && entry.subjectId === subjectId)
      .map((entry) => ({ ...entry, details: { ...entry.details }, at: new Date(entry.at) }));
  }
}
