import type { TicketStatus } from "./ticket.js";

/** Categories the triage classifier picks from; env, graph and API use this one list. */
export const TRIAGE_CATEGORIES = ["billing", "technical", "refund", "other"] as const;
export type TriageCategory = (typeof TRIAGE_CATEGORIES)[number];

/** Priorities the triage classifier picks from. */
export const TRIAGE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TriagePriority = (typeof TRIAGE_PRIORITIES)[number];

export type TriageOutcome = "auto_replied" | "escalated" | "not_found" | "skipped";

export type EscalationReason = "policy" | "no_relevant_context" | "unverified_citations";

/** Tickets in these statuses end with `skipped`, without a model call. */
export const TRIAGE_SKIPPED_STATUSES: readonly TicketStatus[] = ["closed", "resolved"];
