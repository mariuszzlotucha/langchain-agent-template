/**
 * One audit entry. Identifiers only: never ticket content, messages or raw user ids.
 */
export interface AuditEntry {
  /** Event type, e.g. `triage.escalated`. */
  type: string;
  tenantId: string;
  /** Hash of the user who made the decision. */
  actorUserIdHash: string;
  /** What the entry is about, e.g. a ticket id. */
  subjectId: string;
  details: Record<string, string>;
  at: Date;
}

/** Append-only audit log per tenant. In memory for now; S-06 adds a Postgres adapter. */
export interface AuditLog {
  append(entry: AuditEntry): Promise<void>;
  /** Entries of the tenant about `subjectId`, in insertion order. */
  list(tenantId: string, subjectId: string): Promise<AuditEntry[]>;
}
