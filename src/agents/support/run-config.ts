import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { ToolContext } from "../../tools/tool-context.js";

export interface SupportRunConfigInput {
  context: ToolContext;
  signal: AbortSignal;
  recursionLimit: number;
  /**
   * `core.tracing.callbacks` and per-turn handlers. Always passed: without the core tracer,
   * `LANGSMITH_TRACING=true` makes LangChain add its default tracer, which has no anonymizer.
   */
  callbacks: BaseCallbackHandler[];
}

/**
 * Config of one support agent run. Metadata reaches every model and tool run in LangSmith, so
 * the run is found by the `requestId` of the request log. Only ids go there: `userIdHash`, never
 * the raw user id; no `ls_*`, `langgraph_*` or `usage_metadata` keys (LangChain sets those).
 * Tags do not pass through the trace anonymizer (ustalenie 65): put only ids there. Metadata does,
 * except the top-level `requestId`, `tenantId` and `userIdHash` (`anonymizeTraceMetadata`).
 * S-03 and S-04 add `conversationId` and `configurable.thread_id`.
 */
export function buildSupportRunConfig(input: SupportRunConfigInput) {
  const { context, signal, recursionLimit, callbacks } = input;
  const { requestId, tenantId, userIdHash } = context;
  return {
    context,
    signal,
    recursionLimit,
    callbacks,
    runName: "support-agent",
    tags: ["agent:support", `tenant:${tenantId}`],
    metadata: { requestId, tenantId, userIdHash },
  };
}
