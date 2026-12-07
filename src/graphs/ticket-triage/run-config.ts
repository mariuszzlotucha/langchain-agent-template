import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { threadIds } from "../../memory/thread-id.js";
import type { RunVersions } from "../../prompts/registry.js";

export interface TriageRunConfigInput {
  tenantId: string;
  ticketId: string;
  requestId: string;
  signal: AbortSignal;
  /** `core.tracing.callbacks` and per-run handlers; always passed (see `buildSupportRunConfig`). */
  callbacks: BaseCallbackHandler[];
  recursionLimit: number;
  /** `triageRunVersions(env)`: the model, prompt and index versions of the run. */
  versions: RunVersions;
}

/**
 * Config of one triage run (task 10.7). The thread is `triage:<tenantId>:<ticketId>`. Tags do
 * not pass through the trace anonymizer (ustalenie 65): only ids there. Metadata carries the
 * `requestId` of the request log, so the run is found in LangSmith.
 *
 * Metadata also carries the version labels `model`, `promptVersion` and `indexVersion`, and they
 * reach every child run. `model` is the model set in `MODEL`, not the one that answered: the
 * actual model is in `ls_model_name` of the LLM run. `promptVersion` lists every prompt that may
 * run in the run (`triage_classify@1,triage_draft@1,multi_query@1`); the `prompt:<promptVersion>`
 * tag repeats it, as an id, not data.
 */
export function buildTriageRunConfig(input: TriageRunConfigInput) {
  const { tenantId, ticketId, requestId, signal, callbacks, recursionLimit, versions } = input;
  return {
    configurable: { thread_id: threadIds.triage(tenantId, ticketId) },
    recursionLimit,
    signal,
    callbacks,
    runName: "ticket-triage",
    tags: ["graph:triage", `tenant:${tenantId}`, `prompt:${versions.prompt}`],
    metadata: {
      tenantId,
      ticketId,
      requestId,
      // The configured model; the one that answered is in `ls_model_name` of the LLM run.
      model: versions.model,
      promptVersion: versions.prompt,
      indexVersion: versions.index,
    },
  };
}
