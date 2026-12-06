import { z } from "zod";
import type { TriageOutcome } from "../../domain/triage.js";
import type { EscalationRequest } from "../../graphs/ticket-triage/schemas.js";
import { ID_SEGMENT } from "../../memory/thread-id.js";
import type { SourceRef } from "../../tools/search-knowledge-base.tool.js";

/** `:ticketId` of the triage routes: the seed's shape (`T-1001`), also one `ID_SEGMENT`. */
export const ticketIdSchema = z.string().regex(/^T-\d{4,}$/);

/**
 * Body of `POST /v1/tickets/:ticketId/triage/resume`. `interruptId` has the 32 hex characters of
 * a LangGraph interrupt id: with any other key `Command({ resume: { [key]: value } })` is not a
 * resume map (ustalenie 75). `assignee` is one `ID_SEGMENT`, like in `EscalationResumeSchema`.
 * The lead's `decidedBy` comes from the identity, never from the body.
 */
export const resumeBodySchema = z.object({
  interruptId: z.string().regex(/^[0-9a-f]{32}$/),
  assignee: z.string().regex(ID_SEGMENT),
});

export type ResumeBody = z.infer<typeof resumeBodySchema>;

/** Response of both triage routes. */
export type TriageResult =
  | {
      status: "completed";
      outcome: TriageOutcome;
      category: string;
      priority: string;
      draftReply?: string;
      sources?: SourceRef[];
      assignee?: string;
    }
  | { status: "awaiting_input"; interruptId: string; request: EscalationRequest };
