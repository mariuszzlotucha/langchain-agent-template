import { type Interrupt, isToolApprovalInterrupt } from "langchain";
import { redactText } from "../../observability/redact.js";
import { type ApprovalDecision, approvalPolicyFor } from "./approval-policy.js";
import type { SupportAgent } from "./support.agent.js";

/** One tool call that waits for a human decision, from a `per_call` HITL interrupt. */
export interface PendingApproval {
  interruptId: string;
  /** `tool_call_id` of the waiting call: with the thread id it gives the call's `refundIdFor`. */
  toolCallId: string;
  toolName: string;
  /** The arguments the model proposed; model text, never shown without redaction rules. */
  args: Record<string, unknown>;
  description: string;
  /** From `APPROVAL_POLICY`: the `per_call` interrupt value does not carry them. */
  allowedDecisions: readonly ApprovalDecision[];
}

/** Interrupts as LangGraph gives them: in a stream update and in `getState().tasks[].interrupts`. */
export type RawInterrupts = ReadonlyArray<{ id?: string | undefined; value?: unknown }>;

/** Decisions on a tool outside `APPROVAL_POLICY`: rejecting is the only safe one. */
const UNKNOWN_TOOL_DECISIONS: readonly ApprovalDecision[] = ["reject"];

/**
 * The `per_call` tool approvals among `interrupts` (`{ type: "tool_approval", tool_call_id, name,
 * args, description }`), in order. Interrupts without an id and other interrupt values are skipped.
 */
export function toPendingApprovals(interrupts: RawInterrupts): PendingApproval[] {
  const approvals: PendingApproval[] = [];
  for (const { id, value } of interrupts) {
    if (typeof id !== "string") continue;
    const interrupt: Interrupt = { id, value };
    if (!isToolApprovalInterrupt(interrupt)) continue;
    const { tool_call_id: toolCallId, name, args, description } = interrupt.value;
    approvals.push({
      interruptId: id,
      toolCallId,
      toolName: name,
      args,
      description,
      allowedDecisions: approvalPolicyFor(name)?.allowedDecisions ?? UNKNOWN_TOOL_DECISIONS,
    });
  }
  return approvals;
}

/**
 * `approval` for an API response: a text `args.reason` (model text) goes through `redactText`.
 * Only for views: the decision merges edits over the original, unredacted arguments.
 */
export function redactApprovalForView(approval: PendingApproval): PendingApproval {
  const { reason } = approval.args;
  if (typeof reason !== "string") return approval;
  return { ...approval, args: { ...approval.args, reason: redactText(reason) } };
}

/**
 * Approvals the conversation thread waits on now, from its checkpoint. The one source for the
 * conversation `GET`, the decision endpoint and `APPROVAL_PENDING`. `[]` when nothing waits.
 */
export async function getPendingApprovals(
  agent: Pick<SupportAgent, "graph">,
  config: { configurable: { thread_id: string } & Record<string, unknown> },
): Promise<PendingApproval[]> {
  const snapshot = await agent.graph.getState({ configurable: config.configurable });
  return toPendingApprovals(snapshot.tasks.flatMap((task) => task.interrupts));
}

/**
 * The pending approvals and the moment they were proposed: `snapshot.createdAt`, the time of the
 * checkpoint before the `tools` step, written right after the model's answer (system time, not
 * `Clock`). `null` when the thread has no checkpoint or LangGraph gives no time. Only for the
 * decision endpoint; `getPendingApprovals` stays the source where the time is not needed.
 */
export async function getPendingApprovalState(
  agent: Pick<SupportAgent, "graph">,
  config: { configurable: { thread_id: string } & Record<string, unknown> },
): Promise<{ approvals: PendingApproval[]; proposedAt: Date | null }> {
  const snapshot = await agent.graph.getState({ configurable: config.configurable });
  return {
    approvals: toPendingApprovals(snapshot.tasks.flatMap((task) => task.interrupts)),
    proposedAt: proposedAtOf(snapshot.createdAt),
  };
}

/** `snapshot.createdAt` as a `Date`; `null` when missing or not a valid time. */
export function proposedAtOf(createdAt: string | undefined): Date | null {
  if (createdAt === undefined) return null;
  const proposedAt = new Date(createdAt);
  return Number.isNaN(proposedAt.getTime()) ? null : proposedAt;
}
