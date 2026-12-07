import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { RunVersions } from "../../prompts/registry.js";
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
  /**
   * Thread of an agent with a checkpointer (`threadIds.*`). Only such a run gets it: a checkpointer
   * run without `configurable.thread_id` throws, and a run without a checkpointer has no use for it.
   */
  threadId?: string | undefined;
  /** `supportRunVersions(env)`: the model, prompt and index versions of the run. */
  versions: RunVersions;
}

/**
 * Config of one support agent run. Metadata reaches every model and tool run in LangSmith, so
 * the run is found by the `requestId` of the request log. Only ids go there: `userIdHash`, never
 * the raw user id; no `ls_*`, `langgraph_*` or `usage_metadata` keys (LangChain sets those).
 * Tags do not pass through the trace anonymizer (ustalenie 65): put only ids there. Metadata does,
 * except the top-level `requestId`, `tenantId` and `userIdHash` (`anonymizeTraceMetadata`).
 * `threadId` goes only to `configurable.thread_id`, never to tags or top-level metadata.
 *
 * Metadata also carries the version labels `model`, `promptVersion` and `indexVersion`, sent
 * unmasked like the ids, so runs can be filtered by them. `model` is the model set in `MODEL`,
 * not the one that answered: when `FALLBACK_MODEL` answers, the actual model is in
 * `ls_model_name` of the LLM run. `promptVersion` lists every prompt that may run in the run
 * (`support@1,multi_query@1`); the `prompt:<promptVersion>` tag repeats it, as an id, not data.
 */
export function buildSupportRunConfig(input: SupportRunConfigInput) {
  const { context, signal, recursionLimit, callbacks, threadId, versions } = input;
  const { requestId, tenantId, userIdHash } = context;
  return {
    context,
    signal,
    recursionLimit,
    callbacks,
    runName: "support-agent",
    tags: ["agent:support", `tenant:${tenantId}`, `prompt:${versions.prompt}`],
    metadata: {
      requestId,
      tenantId,
      userIdHash,
      // The configured model; the one that answered is in `ls_model_name` of the LLM run.
      model: versions.model,
      promptVersion: versions.prompt,
      indexVersion: versions.index,
    },
    ...(threadId === undefined ? {} : { configurable: { thread_id: threadId } }),
  };
}
