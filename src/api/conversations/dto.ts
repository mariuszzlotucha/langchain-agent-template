import { z } from "zod";
import type { PendingApproval } from "../../agents/support/approvals.js";
import type { FinalAnswer } from "../../agents/support/finalize.js";
import type { TranscriptEntry } from "../../agents/support/transcript.js";
import type { TurnUsage } from "../../agents/support/turn-usage.js";
import type { TicketStatus } from "../../domain/ticket.js";
import { ID_SEGMENT } from "../../memory/thread-id.js";

/** `POST /v1/conversations/:conversationId/messages` body. The limit comes from `MAX_INPUT_CHARS`. */
export const sendMessageBodySchema = (maxChars: number) =>
  z.object({ message: z.string().trim().min(1).max(maxChars) });

export type SendMessageBody = z.infer<ReturnType<typeof sendMessageBodySchema>>;

/** One `ID_SEGMENT`: the conversation id becomes a part of the thread id. */
export const conversationIdSchema = z.string().regex(ID_SEGMENT);

/**
 * Arguments an `edit` may carry: the fields of `request_refund`, each optional, and no other key
 * (400 before any audit entry). `ticketId` is accepted so that changing it is the service's
 * `INVALID_DECISION` (it is not in `editableArgs`); values are checked again by the tool's schema.
 */
export const EditArgsSchema = z.strictObject({
  ticketId: z.string().optional(),
  amountMinor: z.number().int().positive().optional(),
  reason: z.string().min(1).max(300).optional(),
});

/**
 * Body of `POST /v1/conversations/:conversationId/approvals/:interruptId` (task 7.5). `edit`
 * carries only the arguments that change; the service merges them over the proposed ones and
 * refuses a change outside `editableArgs`. `reject` without `message` gives the model
 * `defaultRejectMessage`.
 */
export const ApprovalDecisionBodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve") }),
  z.object({ type: z.literal("edit"), args: EditArgsSchema }),
  z.object({ type: z.literal("reject"), message: z.string().min(1).max(500).optional() }),
]);

export type ApprovalDecisionBody = z.infer<typeof ApprovalDecisionBodySchema>;

/**
 * The 32 hex characters of a LangGraph interrupt id: with any other key
 * `Command({ resume: { [key]: value } })` is not a resume map (ustalenie 75).
 */
export const InterruptIdSchema = z.string().regex(/^[0-9a-f]{32}$/);

/**
 * Response of the decision route: the run ended, or it waits on another approval. `usage` is the
 * token use of the resumed run.
 */
export type ApprovalResult =
  | { status: "completed"; final: FinalAnswer; usage: TurnUsage }
  | { status: "awaiting_approval"; approvals: PendingApproval[]; usage: TurnUsage };

/** Ticket state now, next to an approval proposed earlier (task 11.26). */
export interface TicketNow {
  status: TicketStatus;
  remainingMinor: number;
}

/** Response of `GET /v1/conversations/:conversationId`. */
export interface ConversationView {
  conversationId: string;
  messages: TranscriptEntry[];
  /**
   * `expiresAt`: ISO 8601 deadline (`createdAt` of the checkpoint plus `APPROVAL_TTL_HOURS`), `null`
   * without a checkpoint time. `expired`: a decision now would get `APPROVAL_EXPIRED`.
   */
  pendingApprovals: Array<
    PendingApproval & { ticketNow: TicketNow | null; expiresAt: string | null; expired: boolean }
  >;
}
