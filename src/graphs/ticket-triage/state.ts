import { ReducedValue, StateSchema } from "@langchain/langgraph";
import { z } from "zod";
import { TRIAGE_CATEGORIES, TRIAGE_PRIORITIES } from "../../domain/triage.js";

const TICKET_STATUSES = ["open", "pending", "resolved", "closed"] as const;
const OUTCOMES = ["auto_replied", "escalated", "not_found", "skipped"] as const;
const ESCALATION_REASONS = ["policy", "no_relevant_context", "unverified_citations"] as const;

/** The ticket fields the triage needs; the subject is customer text, data only. */
export const TriageTicketSchema = z.object({
  id: z.string(),
  subject: z.string(),
  status: z.enum(TICKET_STATUSES),
  remainingRefundableMinor: z.number(),
});

/** A draft source: `id` is the id the model saw (`S1`, …). */
export const TriageSourceSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  chunkId: z.string(),
  title: z.string(),
  url: z.string().optional(),
});

/**
 * State of one ticket's triage thread (task 6.1). Node names are `snake_case`, fields
 * `camelCase`, so no node shares a name with a field (ustalenie 29). `notes` is the ticket's
 * history and stays between runs; every other field belongs to one run and `load_ticket` resets
 * it (task 10.5). An update with `undefined` clears an optional field (ustalenie 24); it types
 * under `exactOptionalPropertyTypes`, so the fields need no `.nullable()`.
 */
export const TriageState = new StateSchema({
  tenantId: z.string(),
  ticketId: z.string(),
  ticket: TriageTicketSchema.optional(),
  category: z.enum(TRIAGE_CATEGORIES).default("other"),
  priority: z.enum(TRIAGE_PRIORITIES).default("normal"),
  draftReply: z.string().optional(),
  sources: z.array(TriageSourceSchema).optional(),
  escalationReason: z.enum(ESCALATION_REASONS).optional(),
  assignee: z.string().optional(),
  notes: new ReducedValue(
    z.array(z.string()).default(() => []),
    {
      inputSchema: z.string(),
      reducer: (current: string[], next: string) => [...current, next],
    },
  ),
  outcome: z.enum(OUTCOMES).optional(),
});

export type TriageStateValue = typeof TriageState.State;
export type TriageStateUpdate = typeof TriageState.Update;
