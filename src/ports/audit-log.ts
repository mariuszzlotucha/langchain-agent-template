/** A JSON value: what `audit_events.details` (jsonb) stores and returns unchanged. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/**
 * Details of one audit entry: identifiers, amounts and redacted text only. Never message
 * content, ticket content or raw user ids.
 */
export type AuditDetails = Readonly<Record<string, JsonValue>>;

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
  /** Ids, amounts and redacted text; `triage.escalated` carries its `interruptId`. */
  details: AuditDetails;
  at: Date;
}

/**
 * Append-only audit log per tenant: `PgAuditLog` (table `audit_events`) with a pool,
 * `InMemoryAuditLog` without. A second `triage.escalated` with the same tenant, subject and
 * `details.interruptId` is skipped, so a repeated escalation is audited once.
 */
export interface AuditLog {
  append(entry: AuditEntry): Promise<void>;
  /** Entries of the tenant about `subjectId`, in insertion order. */
  list(tenantId: string, subjectId: string): Promise<AuditEntry[]>;
}
