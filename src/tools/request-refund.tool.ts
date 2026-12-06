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
 * when they are gone), then the workflow with `refundId` = the tool call id.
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
      const outcome = await deps.refundWorkflow.invoke(
        {
          tenantId: context.tenantId,
          ticketId: input.ticketId,
          refundId: runtime.toolCallId,
          amountMinor: input.amountMinor,
          reason,
          approvedBy: needsApproval ? "human" : "auto",
          actorIdHash: context.userIdHash,
        },
        { callbacks: deps.callbacks, runName: "refund-workflow" },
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
