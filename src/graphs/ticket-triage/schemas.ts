import { OutputParserException } from "@langchain/core/output_parsers";
import { ZodError, z } from "zod";
import {
  type EscalationReason,
  TRIAGE_CATEGORIES,
  TRIAGE_PRIORITIES,
  type TriageCategory,
  type TriagePriority,
} from "../../domain/triage.js";
import { ID_SEGMENT } from "../../memory/thread-id.js";

/** Longest draft reply the model may write. */
export const TRIAGE_DRAFT_MAX_CHARS = 2000;

/** Structured output of `classify`; the title names the model's tool (ustalenie 6). */
export const TriageClassificationSchema = z
  .object({
    category: z.enum(TRIAGE_CATEGORIES),
    priority: z.enum(TRIAGE_PRIORITIES),
    // No length limit: the node drops `rationale`, so a long one must not fail the run.
    rationale: z.string().describe("One or two sentences"),
  })
  .meta({ title: "triage_classification", description: "Category and priority of the ticket" });

export type TriageClassification = z.infer<typeof TriageClassificationSchema>;

/** A structured output reply that does not fit its schema. */
export function isStructuredOutputParseError(error: unknown): boolean {
  return error instanceof OutputParserException || error instanceof ZodError;
}

/** Structured output of `draft_reply`: the reply and the ids of the fragments it uses. */
export const TriageDraftSchema = z
  .object({
    draftReply: z.string().min(1).max(TRIAGE_DRAFT_MAX_CHARS),
    citedSourceIds: z.array(z.string().regex(/^S\d{1,2}$/)),
  })
  .meta({ title: "triage_draft", description: "Draft reply to the customer with cited sources" });

export type TriageDraft = z.infer<typeof TriageDraftSchema>;

/** Value of the `escalate` interrupt: what the lead sees before assigning the ticket. */
export interface EscalationRequest {
  type: "escalation";
  ticketId: string;
  category: TriageCategory;
  priority: TriagePriority;
  reason: EscalationReason;
}

/**
 * Resume value of the `escalate` interrupt; `decidedBy` is the lead's `userIdHash`. `interruptId`
 * is the id the value resumes (32 hex characters, ustalenie 75): a node cannot read its own
 * interrupt id through the public API of `@langchain/langgraph`, so the caller that matched the
 * pending interrupt passes it, and `escalate` audits it to make `triage.escalated` idempotent.
 */
export const EscalationResumeSchema = z.object({
  interruptId: z.string().regex(/^[0-9a-f]{32}$/),
  assignee: z.string().regex(ID_SEGMENT),
  decidedBy: z.string().min(1),
});

export type EscalationResume = z.infer<typeof EscalationResumeSchema>;
