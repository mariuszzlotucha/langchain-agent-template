import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { threadIds } from "../../memory/thread-id.js";

export interface TriageRunConfigInput {
  tenantId: string;
  ticketId: string;
  requestId: string;
  signal: AbortSignal;
  /** `core.tracing.callbacks` and per-run handlers; always passed (see `buildSupportRunConfig`). */
  callbacks: BaseCallbackHandler[];
  recursionLimit: number;
}

/**
 * Config of one triage run (task 10.7). The thread is `triage:<tenantId>:<ticketId>`. Tags do
 * not pass through the trace anonymizer (ustalenie 65): only ids there. Metadata carries the
 * `requestId` of the request log, so the run is found in LangSmith.
 */
export function buildTriageRunConfig(input: TriageRunConfigInput) {
  const { tenantId, ticketId, requestId, signal, callbacks, recursionLimit } = input;
  return {
    configurable: { thread_id: threadIds.triage(tenantId, ticketId) },
    recursionLimit,
    signal,
    callbacks,
    runName: "ticket-triage",
    tags: ["graph:triage", `tenant:${tenantId}`],
    metadata: { tenantId, ticketId, requestId },
  };
}
