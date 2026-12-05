import type { FinalAnswer } from "../../../agents/support/finalize.js";
import type { AppErrorCode } from "../../../errors/app-error.js";

/** A tool call that waits for a human decision. Task 5.4 replaces it with `PendingApproval`. */
export interface ApprovalRequired {
  interruptId: string;
  toolName: string;
  allowedDecisions: string[];
}

/**
 * `token` events carry raw model text before the answer is validated; `final` replaces them with
 * the validated answer. A future output guardrail must sit before token streaming, not after it.
 */
export type SseEvent =
  | { type: "token"; data: { text: string } }
  | { type: "progress"; data: { stage: string; detail?: string } }
  | { type: "tool_call"; data: { name: string } }
  | { type: "tool_result"; data: { name: string; ok: boolean } }
  | { type: "approval_required"; data: ApprovalRequired }
  | { type: "final"; data: FinalAnswer }
  | { type: "error"; data: { code: AppErrorCode; message: string; requestId: string } }
  | { type: "done"; data: Record<string, never> };

/** `event: <type>\nid: <id>\ndata: <json>\n\n` */
export function formatSseEvent(event: SseEvent, id: number): string {
  return `event: ${event.type}\nid: ${id}\ndata: ${JSON.stringify(event.data)}\n\n`;
}
