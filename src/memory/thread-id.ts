import type { Identity } from "../domain/identity.js";
import { AppError } from "../errors/app-error.js";

/** One identifier segment: tenant ids, conversation ids and other thread id parts. */
export const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

/** `value` when it is one `ID_SEGMENT`; otherwise `VALIDATION_FAILED` with `details.field`. */
export function assertIdSegment(field: string, value: string): string {
  if (!ID_SEGMENT.test(value)) {
    throw new AppError("VALIDATION_FAILED", `Invalid ${field}`, { field });
  }
  return value;
}

/** Thread ids: one source of their shape for the lease now and the checkpointer in S-04. */
export const threadIds = {
  /** `conv:<tenantId>:<userIdHash>:<conversationId>`. Only the hash goes in, never the raw userId. */
  conversation(
    identity: Pick<Identity, "tenantId" | "userIdHash">,
    conversationId: string,
  ): string {
    return `conv:${identity.tenantId}:${identity.userIdHash}:${assertIdSegment("conversationId", conversationId)}`;
  },
  /** `triage:<tenantId>:<ticketId>`: checkpointer thread and lease of one ticket's triage. */
  triage(tenantId: string, ticketId: string): string {
    return `triage:${assertIdSegment("tenantId", tenantId)}:${assertIdSegment("ticketId", ticketId)}`;
  },
};
