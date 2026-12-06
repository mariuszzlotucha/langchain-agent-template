import type { AuditEntry, AuditLog } from "../ports/audit-log.js";

/** Deep copy: `details` may hold nested objects (arguments of a decision). */
function copy(entry: AuditEntry): AuditEntry {
  return { ...entry, details: structuredClone(entry.details), at: new Date(entry.at) };
}

/** Same `triage.escalated` interrupt: the unique index `audit_events_triage_escalated_once`. */
function sameEscalation(a: AuditEntry, b: AuditEntry): boolean {
  return (
    a.type === "triage.escalated" &&
    b.type === "triage.escalated" &&
    a.tenantId === b.tenantId &&
    a.subjectId === b.subjectId &&
    a.details.interruptId !== undefined &&
    a.details.interruptId === b.details.interruptId
  );
}

/** Audit log for one process, lost on restart. */
export class InMemoryAuditLog implements AuditLog {
  readonly #entries: AuditEntry[] = [];

  async append(entry: AuditEntry): Promise<void> {
    if (this.#entries.some((existing) => sameEscalation(existing, entry))) return;
    // Copies, so a caller changing its object later does not change the log.
    this.#entries.push(copy(entry));
  }

  async list(tenantId: string, subjectId: string): Promise<AuditEntry[]> {
    return this.#entries
      .filter((entry) => entry.tenantId === tenantId && entry.subjectId === subjectId)
      .map(copy);
  }
}
