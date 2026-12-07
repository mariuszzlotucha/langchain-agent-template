import { randomUUID } from "node:crypto";
import type { Core } from "../composition.js";
import type { Env } from "../config/env.js";
import { hmacId } from "../observability/redact.js";
import { type RunVersions, supportRunVersions, triageRunVersions } from "../prompts/registry.js";
import { type ToolContext, ToolContextSchema } from "../tools/tool-context.js";

/**
 * Context of a Studio run that brings none: the seed tenant, a fixed user hash, a new request id
 * and no roles, so no permissions (a refund ends with `REFUND_REJECTED reason=FORBIDDEN`). A run
 * that needs a role passes `roles` in its own context.
 */
export function studioDefaultContext(
  env: Pick<Env, "SEED_TENANT_ID" | "REDACTION_HMAC_SECRET">,
): ToolContext {
  return {
    tenantId: env.SEED_TENANT_ID,
    userIdHash: hmacId("studio", env.REDACTION_HMAC_SECRET),
    // `studio_` and a UUID: 43 characters of `REQUEST_ID_PATTERN`.
    requestId: `studio_${randomUUID()}`,
    roles: [],
  };
}

/** The options of one run this module reads; every other option passes through unchanged. */
interface RunOptions {
  callbacks?: unknown;
  context?: unknown;
  metadata?: Record<string, unknown>;
  tags?: string[];
}

/** A compiled graph as far as this module needs it: `withConfig` and a `stream` to wrap. */
interface PreparableGraph {
  withConfig(config: StaticRunConfig): this;
  stream(input: unknown, options?: RunOptions): Promise<unknown>;
}

interface StaticRunConfig {
  recursionLimit: number;
  callbacks: Core["tracing"]["callbacks"];
  runName: string;
  tags: string[];
  metadata: { model: string; promptVersion: string; indexVersion: string };
}

/** The same run name, tags and version metadata as `buildSupportRunConfig` and `buildTriageRunConfig`. */
function staticRunConfig(
  core: Core,
  runName: string,
  kindTag: string,
  versions: RunVersions,
): StaticRunConfig {
  return {
    recursionLimit: core.env.RECURSION_LIMIT,
    callbacks: core.tracing.callbacks,
    runName,
    tags: [kindTag, "source:studio", `prompt:${versions.prompt}`],
    metadata: {
      // The configured model; the one that answered is in `ls_model_name` of the LLM run.
      model: versions.model,
      promptVersion: versions.prompt,
      indexVersion: versions.index,
    },
  };
}

/**
 * Binds `config` and makes every run go through `perRun`. `withConfig` comes first because it
 * returns a new instance; `stream` is replaced on that instance, and `invoke` and `streamEvents`
 * (`v2` and `v3`) all reach the graph through it. The dev server always sends a `context` (at
 * least `{}`), which replaces a `context` bound with `withConfig`, so the default context cannot
 * be bound: it has to be merged into the options of each call. Do not call `withConfig` on the
 * result: it returns an instance without the replaced `stream`.
 */
function prepareForStudio<G extends PreparableGraph>(
  graph: G,
  config: StaticRunConfig,
  perRun: (options: RunOptions) => RunOptions,
): G {
  const bound = graph.withConfig(config);
  const stream = bound.stream.bind(bound);
  // `async`, so an invalid run context rejects like any other failure of `stream`, never throws.
  const wrapped: PreparableGraph["stream"] = async (input, options) =>
    stream(input, perRun(options ?? {}));
  // The return type of the graph's own `stream` depends on `streamMode`; the wrapper returns
  // whatever that `stream` returns, so it is assigned as the graph's `stream` type.
  bound.stream = wrapped as G["stream"];
  return bound;
}

function isLangChainTracer(handler: unknown): boolean {
  return (
    typeof handler === "object" &&
    handler !== null &&
    "name" in handler &&
    handler.name === "langchain_tracer"
  );
}

/**
 * Graphs of `langgraph.json`, prepared for runs the platform starts. Such a run skips
 * `buildSupportRunConfig` and `buildTriageRunConfig`, so this gives it what the API gives: the
 * core tracer (with the anonymizer), `RECURSION_LIMIT`, the run name, tags and version metadata,
 * and for the agent a context, without which the run fails.
 *
 * Both graphs lose every `langchain_tracer` of the run callbacks that is not the core's own: the
 * dev server adds a `LangChainTracer` with the default client, without the anonymizer, when a run
 * has `configurable.langsmith_project`. Other handlers stay. The server passes an array; another
 * shape passes through unchanged.
 *
 * The agent's context is `ToolContextSchema.parse` of the default context with the run context
 * on top, key by key. Parsing drops keys outside the schema: LangGraph keeps them, and
 * `humanInTheLoopMiddleware` reads its own options from the context, so `interruptOn` in a run
 * context would switch the refund approval off. A context that does not match the schema ends
 * the run with the validation error. Studio skips the API's authentication, rate limit, thread
 * lease, idempotency and approval TTL: for a developer's machine only.
 */
export function createStudioGraphs(core: Core): {
  supportAgent: Core["conversationAgent"]["graph"];
  ticketTriage: Core["triageGraph"];
} {
  const { env } = core;
  const coreCallbacks = new Set<unknown>(core.tracing.callbacks);
  const withoutForeignTracers = (callbacks: unknown): unknown =>
    Array.isArray(callbacks)
      ? callbacks.filter((handler) => !isLangChainTracer(handler) || coreCallbacks.has(handler))
      : callbacks;

  const supportAgent = prepareForStudio(
    core.conversationAgent.graph,
    staticRunConfig(core, "support-agent", "agent:support", supportRunVersions(env)),
    (options) => {
      const runContext =
        typeof options.context === "object" && options.context !== null ? options.context : {};
      const context = ToolContextSchema.parse({ ...studioDefaultContext(env), ...runContext });
      const { requestId, tenantId, userIdHash } = context;
      return {
        ...options,
        callbacks: withoutForeignTracers(options.callbacks),
        context,
        // Tags and ids as in `buildSupportRunConfig`. The ids come last: these three metadata keys
        // skip the trace anonymizer, so they are never taken from the run's own metadata.
        tags: [...(options.tags ?? []), `tenant:${tenantId}`],
        metadata: { ...options.metadata, requestId, tenantId, userIdHash },
      };
    },
  );
  const ticketTriage = prepareForStudio(
    core.triageGraph,
    staticRunConfig(core, "ticket-triage", "graph:triage", triageRunVersions(env)),
    (options) => ({ ...options, callbacks: withoutForeignTracers(options.callbacks) }),
  );
  return { supportAgent, ticketTriage };
}
