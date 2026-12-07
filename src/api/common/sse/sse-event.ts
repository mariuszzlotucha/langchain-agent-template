import type { PendingApproval } from "../../../agents/support/approvals.js";
import type { FinalAnswer } from "../../../agents/support/finalize.js";
import type { TurnUsage } from "../../../agents/support/turn-usage.js";
import type { AppErrorCode } from "../../../errors/app-error.js";

/**
 * A tool call that waits for a human decision: `PendingApproval` without `args` and
 * `description`, which carry model text. The client reads them from the conversation `GET`.
 */
export type ApprovalRequired = Pick<
  PendingApproval,
  "interruptId" | "toolName" | "allowedDecisions"
>;

/**
 * `token` events carry raw model text before the answer is validated; `final` replaces them with
 * the validated answer. A future output guardrail must sit before token streaming, not after it.
 * `retry` means a model attempt failed: the client drops the text built from `token` so far,
 * because the next attempt (a retry or the fallback model) streams its answer again.
 * `usage` comes once after a run that ended without an error: before `final`, or after
 * `approval_required` when the run waits on a decision. A run error sends no `usage`.
 */
export type SseEvent =
  | { type: "token"; data: { text: string } }
  | { type: "retry"; data: Record<string, never> }
  | { type: "progress"; data: { stage: string; detail?: string } }
  | { type: "tool_call"; data: { name: string } }
  | { type: "tool_result"; data: { name: string; ok: boolean } }
  | { type: "approval_required"; data: ApprovalRequired }
  | { type: "usage"; data: TurnUsage }
  | { type: "final"; data: FinalAnswer }
  | { type: "error"; data: { code: AppErrorCode; message: string; requestId: string } }
  | { type: "done"; data: Record<string, never> };

/** `event: <type>\nid: <id>\ndata: <json>\n\n` */
export function formatSseEvent(event: SseEvent, id: number): string {
  return `event: ${event.type}\nid: ${id}\ndata: ${JSON.stringify(event.data)}\n\n`;
}
