import { randomUUID } from "node:crypto";
import type { Core } from "../composition.js";
import type { Env } from "../config/env.js";
import { METADATA_ID_KEYS } from "../observability/langsmith.js";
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
  configurable?: Record<string, unknown>;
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

/** A `CallbackManager` as far as this module needs it. */
interface CallbackManagerLike {
  handlers: unknown[];
  copy(): CallbackManagerLike;
  removeHandler(handler: unknown): void;
}

function isCallbackManager(callbacks: unknown): callbacks is CallbackManagerLike {
  return (
    typeof callbacks === "object" &&
    callbacks !== null &&
    "handlers" in callbacks &&
    Array.isArray(callbacks.handlers) &&
    "copy" in callbacks &&
    typeof callbacks.copy === "function" &&
    "removeHandler" in callbacks &&
    typeof callbacks.removeHandler === "function"
  );
}

/**
 * The run's `metadata` and `configurable` without the keys of `METADATA_ID_KEYS`. A value under
 * these keys reaches LangSmith unmasked, and run metadata wins over the metadata bound with
 * `withConfig`, so a run never sets them: they come from the configuration and, for the agent,
 * from the parsed context. `configurable` too: LangChain copies `configurable.model` into the
 * metadata, and every primitive value of `configurable` into the metadata of the LangSmith tracer,
 * under each key the metadata does not have (ustalenie 111).
 */
function withoutUnmaskedKeys(options: RunOptions): RunOptions {
  const strip = (record: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(record).filter(([key]) => !METADATA_ID_KEYS.has(key)));
  return {
    ...options,
    ...(options.metadata === undefined ? {} : { metadata: strip(options.metadata) }),
    ...(options.configurable === undefined ? {} : { configurable: strip(options.configurable) }),
  };
}

/**
 * Graphs of `langgraph.json`, prepared for runs the platform starts. Such a run skips
 * `buildSupportRunConfig` and `buildTriageRunConfig`, so this gives it what the API gives: the
 * core tracer (with the anonymizer), `RECURSION_LIMIT`, the run name, tags and version metadata,
 * and for the agent a context, without which the run fails.
 *
 * Both graphs lose every `langchain_tracer` of the run callbacks that is not the core's own: the
 * dev server adds a `LangChainTracer` with the default client, without the anonymizer, when a run
 * has `configurable.langsmith_project`. Other handlers stay. The server passes an array; a
 * `CallbackManager` is copied and filtered the same way. The run's metadata and `configurable`
 * lose the keys the trace anonymizer skips (`withoutUnmaskedKeys`).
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
  const isForeignTracer = (handler: unknown): boolean =>
    isLangChainTracer(handler) && !coreCallbacks.has(handler);
  const withoutForeignTracers = (callbacks: unknown): unknown => {
    if (Array.isArray(callbacks)) return callbacks.filter((handler) => !isForeignTracer(handler));
    if (isCallbackManager(callbacks)) {
      // A copy: the caller's manager keeps its handlers.
      const copy = callbacks.copy();
      for (const handler of [...copy.handlers]) {
        if (isForeignTracer(handler)) copy.removeHandler(handler);
      }
      return copy;
    }
    return callbacks;
  };

  const supportAgent = prepareForStudio(
    core.conversationAgent.graph,
    staticRunConfig(core, "support-agent", "agent:support", supportRunVersions(env)),
    (options) => {
      const runContext =
        typeof options.context === "object" && options.context !== null ? options.context : {};
      const context = ToolContextSchema.parse({ ...studioDefaultContext(env), ...runContext });
      const { requestId, tenantId, userIdHash } = context;
      const run = withoutUnmaskedKeys(options);
      return {
        ...run,
        callbacks: withoutForeignTracers(options.callbacks),
        context,
        // Tags and ids as in `buildSupportRunConfig`; the ids come from the parsed context.
        tags: [...(options.tags ?? []), `tenant:${tenantId}`],
        metadata: { ...run.metadata, requestId, tenantId, userIdHash },
      };
    },
  );
  const ticketTriage = prepareForStudio(
    core.triageGraph,
    staticRunConfig(core, "ticket-triage", "graph:triage", triageRunVersions(env)),
    (options) => ({
      ...withoutUnmaskedKeys(options),
      callbacks: withoutForeignTracers(options.callbacks),
    }),
  );
  return { supportAgent, ticketTriage };
}
