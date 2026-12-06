import { createHash } from "node:crypto";
import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { type ToolRuntime, tool } from "langchain";
import { z } from "zod";
import { refundNeedsApproval } from "../agents/support/refund-approval.js";
import { ROLES } from "../domain/identity.js";
import type { RefundPolicy } from "../domain/refund.js";
import { redactText } from "../observability/redact.js";
import type { RefundWorkflow } from "../workflows/refund.workflow.js";
import { ToolContextSchema } from "./tool-context.js";
import { TOOL_NAMES } from "./tool-names.js";

const RequestRefundInput = z.object({
  ticketId: z.string().regex(/^T-\d{4,}$/),
  amountMinor: z.number().int().positive().describe("amountMinor is in grosze (1 PLN = 100)"),
  reason: z
    .string()
    .min(5)
    .max(300)
    .describe(
      "Why the refund is due. No personal data: no names, e-mails, phone numbers or addresses.",
    ),
});

export interface RequestRefundToolDeps {
  refundWorkflow: RefundWorkflow;
  policy: RefundPolicy;
  /** Tools whose output is untrusted (MCP, task 11.15); the core passes an empty set. */
  untrustedToolNames: ReadonlySet<string>;
  /** `core.tracing.callbacks`: the workflow run gets the core tracer, never the default one. */
  callbacks: BaseCallbackHandler[];
  /** `env.RECURSION_LIMIT`, like every agent, graph and workflow call (CODE_REVIEW.md). */
  recursionLimit: number;
}

/**
 * Arguments the model first proposed for this call: from the last AIMessage with a tool call of
 * this id. In `per_call` mode HITL does not rewrite the AIMessage, so after an edit these are still
 * the original arguments. `undefined` when the call is gone (for example after a summary).
 */
function originalCallArgs(
  messages: readonly BaseMessage[],
  toolCallId: string,
): Record<string, unknown> | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!AIMessage.isInstance(message)) continue;
    const call = message.tool_calls?.find((candidate) => candidate.id === toolCallId);
    if (call !== undefined) return call.args;
  }
  return undefined;
}

/**
 * Id of the refund of one tool call. The tool call id comes from the model provider, and some
 * providers repeat ids (`call_0`) across conversations, so the id also depends on the thread:
 * `rf_` and 32 hex characters of SHA-256 of `<threadId>:<toolCallId>`. No secret is needed: the id
 * only has to be unique and the same on a retry of the call, not unguessable. A run without a
 * thread (no checkpointer, e.g. Studio or tests) uses the tool call id as it is.
 */
export function refundIdFor(threadId: string | undefined, toolCallId: string): string {
  if (threadId === undefined || threadId === "") return toolCallId;
  return `rf_${createHash("sha256").update(`${threadId}:${toolCallId}`).digest("hex").slice(0, 32)}`;
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Run aborted before the refund", "AbortError");
}

/**
 * The model's only way to a refund (tasks 5.2, 10.3, 11.15, 11.22). Order: role `support:agent`
 * in the context (else `REFUND_REJECTED reason=FORBIDDEN` without the workflow), then an aborted
 * run signal (throws, nothing recorded: the lease may already be released), then the redacted
 * reason, then `approvedBy` from `refundNeedsApproval` on the original call arguments (`human`
 * when they are gone), then the workflow with `refundId` from `refundIdFor` (thread and tool call).
 */
export function createRequestRefundTool(deps: RequestRefundToolDeps) {
  return tool(
    async (input, runtime: ToolRuntime): Promise<string> => {
      const context = ToolContextSchema.parse(runtime.context);
      if (!context.roles.includes(ROLES.supportAgent)) return "REFUND_REJECTED reason=FORBIDDEN";
      if (runtime.signal?.aborted) throw abortError(runtime.signal);
      const reason = redactText(input.reason);
      const messages = (runtime.state as { messages?: BaseMessage[] } | undefined)?.messages ?? [];
      const original = originalCallArgs(messages, runtime.toolCallId);
      const needsApproval =
        original === undefined ||
        refundNeedsApproval({
          messages,
          ticketId: String(original.ticketId),
          amountMinor: Number(original.amountMinor),
          policy: deps.policy,
          untrustedToolNames: deps.untrustedToolNames,
        });
      const threadId: unknown = runtime.configurable?.thread_id;
      const { requestId, tenantId, userIdHash } = context;
      const outcome = await deps.refundWorkflow.invoke(
        {
          tenantId,
          ticketId: input.ticketId,
          refundId: refundIdFor(
            typeof threadId === "string" ? threadId : undefined,
            runtime.toolCallId,
          ),
          amountMinor: input.amountMinor,
          reason,
          approvedBy: needsApproval ? "human" : "auto",
          actorIdHash: userIdHash,
        },
        // Tags and metadata as in `buildSupportRunConfig`: ids only, never the raw user id.
        // No `signal` on purpose: an abort after this point must not cut the refund in the middle
        // of its write; the signal was checked above, before anything was recorded.
        {
          callbacks: deps.callbacks,
          runName: "refund-workflow",
          tags: ["workflow:refund", `tenant:${tenantId}`],
          metadata: { requestId, tenantId, userIdHash },
          recursionLimit: deps.recursionLimit,
        },
      );
      return outcome.status === "executed"
        ? `REFUND_EXECUTED remaining=${outcome.remainingMinor}`
        : `REFUND_REJECTED reason=${outcome.reason}`;
    },
    {
      name: TOOL_NAMES.requestRefund,
      description:
        "Refund part or all of a ticket's order. Amounts are in grosze (1 PLN = 100). " +
        "Returns REFUND_EXECUTED remaining=<grosze> or REFUND_REJECTED reason=<code>. " +
        "A refund may wait for a human decision before it runs.",
      schema: RequestRefundInput,
    },
  );
}
