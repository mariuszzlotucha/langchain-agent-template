import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  type BaseCheckpointSaver,
  type BaseStore,
  InMemoryStore,
  MemorySaver,
} from "@langchain/langgraph";
import type pg from "pg";
import type { Logger } from "pino";
import { InMemoryAuditLog } from "./adapters/in-memory-audit-log.js";
import { InMemoryIdempotencyStore } from "./adapters/in-memory-idempotency-store.js";
import { InMemoryRateLimiter } from "./adapters/in-memory-rate-limiter.js";
import { InMemoryThreadLease } from "./adapters/in-memory-thread-lease.js";
import { InMemoryTicketRepository } from "./adapters/in-memory-ticket-repository.js";
import { InMemoryUsageLedger } from "./adapters/in-memory-usage-ledger.js";
import { InMemoryVectorIndex } from "./adapters/in-memory-vector-index.js";
import { PgAuditLog } from "./adapters/pg-audit-log.js";
import { PgIdempotencyStore } from "./adapters/pg-idempotency-store.js";
import { PgIndexVersions } from "./adapters/pg-index-versions.js";
import { PgRateLimiter } from "./adapters/pg-rate-limiter.js";
import { PgThreadLease } from "./adapters/pg-thread-lease.js";
import { PgTicketRepository } from "./adapters/pg-ticket-repository.js";
import { PgUsageLedger } from "./adapters/pg-usage-ledger.js";
import { PgVectorIndex } from "./adapters/pg-vector-index.js";
import { PrometheusMetrics } from "./adapters/prometheus-metrics.js";
import { seedTickets } from "./adapters/seed-tickets.js";
import {
  createSupportAgent,
  type SupportAgent,
  type SupportAgentDeps,
} from "./agents/support/support.agent.js";
import type { Env } from "./config/env.js";
import { refundPolicyFrom } from "./config/refund-policy.js";
import type { RefundPolicy } from "./domain/refund.js";
import { createTicketTriageGraph, type TriageGraph } from "./graphs/ticket-triage/graph.js";
import {
  createPgPool,
  createPostgresCheckpointer,
  createPostgresStore,
} from "./memory/postgres.js";
import { createCircuit } from "./middleware/circuit-breaker.js";
import type { OnRunBudgetExceeded } from "./middleware/run-token-budget.js";
import { createChatModel } from "./models/create-chat-model.js";
import { createEmbeddings } from "./models/create-embeddings.js";
import { apiKeyFor } from "./models/providers.js";
import { type ModelRoleSettings, modelRoleSettings } from "./models/roles.js";
import { createTracing, type Tracing } from "./observability/langsmith.js";
import { createLogger } from "./observability/logger.js";
import { DEFAULT_MODEL_PRICES, type ModelPriceTable } from "./observability/model-prices.js";
import { createUsageRecorder, type UsageRecorder } from "./observability/model-usage.js";
import { promptCanary as computePromptCanary } from "./observability/prompt-canary.js";
import { describeErrorForLog, describeInvalidArgumentsForLog } from "./observability/redact.js";
import type { AuditLog } from "./ports/audit-log.js";
import { type Clock, systemClock } from "./ports/clock.js";
import type { IdempotencyStore } from "./ports/idempotency-store.js";
import type { IndexVersions } from "./ports/index-versions.js";
import type { Metrics } from "./ports/metrics.js";
import type { RateLimiter } from "./ports/rate-limiter.js";
import type { Retriever } from "./ports/retriever.js";
import type { ThreadLease } from "./ports/thread-lease.js";
import type { TicketRepository } from "./ports/ticket-repository.js";
import type { UsageLedger } from "./ports/usage-ledger.js";
import type { VectorIndex } from "./ports/vector-index.js";
import { createMultiQueryTransform } from "./retrieval/query-transforms.js";
import { createRetriever } from "./retrieval/retriever.js";
import { createRefundWorkflow, type RefundWorkflow } from "./workflows/refund.workflow.js";

/**
 * Chat models built from env. `agent` and `fallback` have no retries of their own: the
 * middleware retries them (S-10). `utility` and `summary` retry MODEL_MAX_RETRIES times.
 */
export interface CoreModels {
  agent: BaseChatModel;
  utility: BaseChatModel;
  summary: BaseChatModel;
  fallback: BaseChatModel | null;
}

/** Infrastructure ports the API uses directly. `tickets` stays on `Core` for now. */
export interface CorePorts {
  /** One run per conversation thread: `PgThreadLease` with `PERSISTENCE=postgres`. */
  readonly threadLease: ThreadLease;
  /** `Idempotency-Key` entries: `PgIdempotencyStore` with `PERSISTENCE=postgres`. */
  readonly idempotency: IdempotencyStore;
  /**
   * Audit entries of decisions and their effects: `PgAuditLog` (table `audit_events`) with
   * `PERSISTENCE=postgres`, `InMemoryAuditLog` (lost on restart) with `memory`.
   */
  readonly audit: AuditLog;
  /**
   * Requests per user and minute of the model and graph endpoints: `PgRateLimiter` (table
   * `rate_limits`, shared by instances) with `PERSISTENCE=postgres`, `InMemoryRateLimiter` on
   * `clock` with `memory`.
   */
  readonly rateLimiter: RateLimiter;
  /**
   * Tokens of the model calls of API runs per tenant and UTC day: `PgUsageLedger` (table
   * `usage_daily`, shared by instances) with `PERSISTENCE=postgres`, `InMemoryUsageLedger` (one
   * process, lost on restart) with `memory`. `RunUsageCollector` writes it.
   */
  readonly usageLedger: UsageLedger;
  /** Time of audit entries and of the usage ledger's day: `systemClock` unless overridden. */
  readonly clock: Clock;
  /**
   * Metric events of the core: `PrometheusMetrics` with its own registry (`GET /metrics`) unless
   * overridden. Events never carry a tenant, user, conversation or ticket id.
   */
  readonly metrics: Metrics;
}

/**
 * Conversation state. With `PERSISTENCE=postgres`, `pool` is the core's own Postgres pool,
 * `checkpointer` a `PostgresSaver` on it and `store` a `PostgresStore` with its own pool. With
 * `PERSISTENCE=memory`, `pool` is `null`, `checkpointer` a `MemorySaver` and `store` an
 * `InMemoryStore`, both lost on restart.
 *
 * `checkpointer` and `store` are `null` only with `platformManagedPersistence`: the platform
 * brings its own. `pool` still follows `PERSISTENCE`.
 */
export interface CorePersistence {
  readonly pool: pg.Pool | null;
  readonly checkpointer: BaseCheckpointSaver | null;
  readonly store: BaseStore | null;
}

/**
 * Framework-free composition root (ADR 0002). Nest, Studio, scripts and evals build the core
 * through `createCore`. Later tasks add fields (models, tracing, persistence) to this interface.
 *
 * With `platformManagedPersistence` (Studio) the core has no checkpointer or store, and
 * `conversationAgent` and `triageGraph` are built without a checkpointer: the platform gives
 * them its own on every run. Everything else is the same.
 */
export interface Core {
  readonly env: Env;
  readonly logger: Logger;
  readonly models: CoreModels;
  readonly embeddings: EmbeddingsInterface;
  /** LangSmith client and callbacks; `close()` flushes it. */
  readonly tracing: Tracing;
  /** Token and cost of model replies; counts replies without `usage_metadata`. */
  readonly usage: UsageRecorder;
  readonly tickets: TicketRepository;
  /**
   * Knowledge base chunks of `env.INDEX_VERSION`: `PgVectorIndex` on the core's pool with
   * `PERSISTENCE=postgres`, `InMemoryVectorIndex` (empty, lost on restart) with `memory`.
   */
  readonly vectorIndex: VectorIndex;
  /** Knowledge base search on `vectorIndex` with multi-query on `models.utility`. */
  readonly retriever: Retriever;
  /**
   * Index version manifests: `PgIndexVersions` on the core's pool, `null` without a pool. With a
   * value, `/v1/ready` checks the manifest of `env.INDEX_VERSION` against the env.
   */
  readonly indexVersions: IndexVersions | null;
  readonly ports: CorePorts;
  /**
   * Agent of `POST /v1/chat` on `models.agent`, without a checkpointer: a checkpointer run needs
   * `configurable.thread_id` and throws without it (ustalenie 70).
   */
  readonly supportAgent: SupportAgent;
  /**
   * Agent of the conversation stream: the same model, tools and middleware, with the checkpointer,
   * plus `request_refund` behind `humanInTheLoopMiddleware` (ADR 0004). With
   * `platformManagedPersistence` it keeps the refunds and has no checkpointer of its own.
   */
  readonly conversationAgent: SupportAgent;
  /**
   * Ticket triage graph on `models.utility` (classification and draft), the retriever, the audit
   * log and the checkpointer; thread `triage:<tenantId>:<ticketId>`. With
   * `platformManagedPersistence` it has no checkpointer of its own.
   */
  readonly triageGraph: TriageGraph;
  /** Refund limits from `REFUND_AUTO_APPROVE_LIMIT_MINOR` and `REFUND_MAX_AMOUNT_MINOR`. */
  readonly refundPolicy: RefundPolicy;
  /** Refund workflow on `tickets`, `ports.audit` and `ports.clock`; the only writer of refunds. */
  readonly refundWorkflow: RefundWorkflow;
  readonly persistence: CorePersistence;
  /**
   * Prompt canary (`promptCanary(REDACTION_HMAC_SECRET)`) in the system prompt of both agents.
   * Logs and traces mask it; it must never reach an answer.
   */
  readonly promptCanary: string;
  close(): Promise<void>;
}

/**
 * Replacements for what `createCore` builds by default, plus options of the build itself
 * (`platformManagedPersistence`, `tracingFlushTimeoutMs`).
 */
export interface CoreOverrides {
  logger?: Logger;
  models?: Partial<CoreModels>;
  embeddings?: EmbeddingsInterface;
  prices?: ModelPriceTable;
  tickets?: TicketRepository;
  threadLease?: ThreadLease;
  idempotency?: IdempotencyStore;
  audit?: AuditLog;
  rateLimiter?: RateLimiter;
  usageLedger?: UsageLedger;
  clock?: Clock;
  metrics?: Metrics;
  checkpointer?: BaseCheckpointSaver;
  store?: BaseStore;
  /**
   * The platform (LangGraph dev server, Studio) brings the checkpointer and the store, so the core
   * creates neither: `persistence.checkpointer` and `persistence.store` are `null`, and
   * `conversationAgent` and `triageGraph` have no checkpointer of their own. The pool, ports,
   * tickets, vector index and retriever still follow `PERSISTENCE`. Together with a `checkpointer`
   * or `store` override `createCore` throws.
   */
  platformManagedPersistence?: boolean;
  vectorIndex?: VectorIndex;
  indexVersions?: IndexVersions;
  tracing?: Tracing;
  /** How long `close()` waits for the trace flush; `TRACING_FLUSH_TIMEOUT_MS` when unset. */
  tracingFlushTimeoutMs?: number;
}

/** `close()` stops waiting for the trace flush after this; the client retries for minutes. */
export const TRACING_FLUSH_TIMEOUT_MS = 5_000;

/**
 * Waits for `flush` at most `timeoutMs`. The timer is unref'd and cleared, so it never keeps the
 * process alive. Rejects with `TracingFlushTimeoutError` on timeout.
 */
export async function flushWithTimeout(
  flush: () => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`tracing flush did not finish in ${timeoutMs} ms`);
      error.name = "TracingFlushTimeoutError";
      reject(error);
    }, timeoutMs);
    timer.unref();
  });
  try {
    await Promise.race([flush(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Builds only the models not overridden. No network calls: startup does not depend on providers. */
async function createModels(env: Env, overrides: Partial<CoreModels> = {}): Promise<CoreModels> {
  const chatModel = ({ spec, maxTokens, timeoutMs }: ModelRoleSettings, maxRetries: number) => {
    const apiKey = apiKeyFor(env, spec);
    return createChatModel(spec, {
      timeoutMs,
      maxRetries,
      maxTokens,
      ...(apiKey === undefined ? {} : { apiKey }),
    });
  };
  const main = modelRoleSettings(env, "main");
  const fallback = modelRoleSettings(env, "fallback");
  return {
    agent: overrides.agent ?? (await chatModel(main, 0)),
    utility: overrides.utility ?? (await chatModel(main, env.MODEL_MAX_RETRIES)),
    summary:
      overrides.summary ??
      (await chatModel(modelRoleSettings(env, "summary"), env.MODEL_MAX_RETRIES)),
    fallback:
      overrides.fallback !== undefined
        ? overrides.fallback
        : fallback === null
          ? null
          : await chatModel(fallback, 0),
  };
}

/** Embeddings of `EMBEDDING_MODEL`; also used by `scripts/ingest.ts`, which needs no full core. */
export function buildEmbeddings(env: Env): EmbeddingsInterface {
  const apiKey = apiKeyFor(env, env.EMBEDDING_MODEL);
  return createEmbeddings(env.EMBEDDING_MODEL, {
    dimensions: env.EMBEDDING_DIMENSIONS,
    ...(apiKey === undefined ? {} : { apiKey }),
  });
}

/** Resources the core opened itself; `close()` releases only these, never an override. */
interface OwnedResources {
  pool: pg.Pool | null;
  store: BaseStore | null;
  metrics: Metrics | null;
}

/**
 * Ports and persistence for `env.PERSISTENCE`; each override replaces its default. With
 * `platformManagedPersistence` no checkpointer or store is created, only the pool and the ports.
 */
async function createPersistence(
  env: Env,
  overrides: CoreOverrides,
  logger: Logger,
): Promise<{ ports: CorePorts; persistence: CorePersistence; owned: OwnedResources }> {
  const clock = overrides.clock ?? systemClock;
  const metrics = overrides.metrics ?? new PrometheusMetrics();
  const ownedMetrics = overrides.metrics === undefined ? metrics : null;
  const platformManaged = overrides.platformManagedPersistence === true;
  if (env.PERSISTENCE === "memory") {
    return {
      ports: {
        threadLease: overrides.threadLease ?? new InMemoryThreadLease(),
        idempotency: overrides.idempotency ?? new InMemoryIdempotencyStore(),
        audit: overrides.audit ?? new InMemoryAuditLog(),
        rateLimiter: overrides.rateLimiter ?? new InMemoryRateLimiter(clock),
        usageLedger: overrides.usageLedger ?? new InMemoryUsageLedger(),
        clock,
        metrics,
      },
      persistence: {
        pool: null,
        checkpointer: platformManaged ? null : (overrides.checkpointer ?? new MemorySaver()),
        store: platformManaged ? null : (overrides.store ?? new InMemoryStore()),
      },
      owned: { pool: null, store: null, metrics: ownedMetrics },
    };
  }
  // loadEnv requires DATABASE_URL with PERSISTENCE=postgres; Env still types it as optional.
  const databaseUrl = env.DATABASE_URL;
  if (databaseUrl === undefined) throw new Error("DATABASE_URL is required with postgres");
  const options = {
    statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    // An idle client failed (database restart, network cut); the pool replaces it on next use.
    onError: (error: Error) => {
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.warn(fields, "postgres pool error");
    },
  };
  const pool = createPgPool(databaseUrl, options);
  let store: BaseStore | null = overrides.store ?? null;
  let ownedStore: BaseStore | null = null;
  // With platformManagedPersistence the platform brings the store: none is created or started
  // here, so `close()` ends only the pool.
  if (!platformManaged && overrides.store === undefined) {
    const postgresStore = createPostgresStore(databaseUrl, options);
    try {
      await postgresStore.start();
    } catch (error: unknown) {
      // Close the store's own pool and ours before rethrowing, so a failed start leaks nothing.
      await postgresStore.stop().catch(() => {});
      await pool.end().catch(() => {});
      throw error;
    }
    store = postgresStore;
    ownedStore = postgresStore;
  }
  return {
    ports: {
      threadLease: overrides.threadLease ?? new PgThreadLease(pool),
      idempotency: overrides.idempotency ?? new PgIdempotencyStore(pool),
      audit: overrides.audit ?? new PgAuditLog(pool),
      rateLimiter:
        overrides.rateLimiter ??
        new PgRateLimiter(pool, {
          onCleanupError: (error) => {
            const { stack: _stack, ...fields } = describeErrorForLog(error);
            logger.warn(fields, "rate limit cleanup failed");
          },
        }),
      usageLedger: overrides.usageLedger ?? new PgUsageLedger(pool),
      clock,
      metrics,
    },
    persistence: {
      pool,
      checkpointer: platformManaged
        ? null
        : (overrides.checkpointer ?? createPostgresCheckpointer(pool)),
      store,
    },
    owned: { pool, store: ownedStore, metrics: ownedMetrics },
  };
}

export async function createCore(env: Env, overrides: CoreOverrides = {}): Promise<Core> {
  // A configuration error: checked first, before anything is built and before the pool opens.
  if (
    overrides.platformManagedPersistence === true &&
    (overrides.checkpointer !== undefined || overrides.store !== undefined)
  )
    throw new Error(
      "platformManagedPersistence cannot be combined with a checkpointer or store override",
    );
  const logger = overrides.logger ?? createLogger(env);
  // Models and embeddings may throw (provider SDKs check keys), so they come first. Tracing only
  // buffers runs and needs no release. The pool and store open late, in createPersistence; the
  // steps after it (vector index, retriever, both agents, triage graph) close them again when they throw.
  const models = await createModels(env, overrides.models);
  const embeddings = overrides.embeddings ?? buildEmbeddings(env);
  const tracing = overrides.tracing ?? createTracing(env);
  const usage = createUsageRecorder({ logger, prices: overrides.prices ?? DEFAULT_MODEL_PRICES });
  // One canary per process for both agents; the logger and the trace client compute the same one.
  const promptCanary = computePromptCanary(env.REDACTION_HMAC_SECRET);
  const agentDeps: Omit<SupportAgentDeps, "retriever" | "tickets"> = {
    model: models.agent,
    canary: promptCanary,
    // Both agents (`/v1/chat` and conversations) fall back to FALLBACK_MODEL after the retries.
    fallbackModel: models.fallback,
    // Fragments of one knowledge base search are cut to this estimated token budget.
    maxContextTokens: env.RETRIEVAL_MAX_CONTEXT_TOKENS,
    // The model sees only TOOL_ERROR; the redacted original goes to the log, the stack at debug.
    // Invalid arguments log no message or stack: both quote the arguments, which may carry PII
    // that redactText does not know (names, addresses).
    onToolError: (error, info) => {
      if (info.invalidArguments) {
        logger.warn({ ...info, ...describeInvalidArgumentsForLog(error) }, "tool error");
        return;
      }
      const { stack, ...fields } = describeErrorForLog(error);
      logger.warn({ ...info, ...fields }, "tool error");
      if (stack !== undefined)
        logger.debug({ requestId: info.requestId, stack }, "tool error stack");
    },
  };
  const { ports, persistence, owned } = await createPersistence(env, overrides, logger);
  // One circuit per process for both agents, so a provider failure seen in `/v1/chat` also cuts
  // the model calls of conversations. The state is keyed by the model instance: `models.agent` and
  // `models.fallback` have separate circuits. A transition carries only the label and the new
  // state, never the error that caused it.
  const circuit = createCircuit({
    failureThreshold: env.CIRCUIT_FAILURE_THRESHOLD,
    openMs: env.CIRCUIT_OPEN_MS,
    clock: ports.clock,
    onTransition: ({ label, to }) => {
      ports.metrics.record({ type: "circuit_transition", label, to });
      if (to === "open") logger.warn({ label, to }, "model circuit transition");
      else logger.info({ label, to }, "model circuit transition");
    },
  });
  // Both agents stop a turn at RUN_TOKEN_BUDGET. The log line carries the tenant; the metric has
  // only the scope. The log comes first, so a failing metrics sink does not lose it: the middleware
  // swallows what this hook throws and the turn still ends with the fixed text.
  const onRunBudgetExceeded: OnRunBudgetExceeded = (info) => {
    logger.warn(info, "run token budget exceeded");
    ports.metrics.record({ type: "budget_exceeded", scope: "run" });
  };
  const runTokenBudget = { maxTokens: env.RUN_TOKEN_BUDGET, onExceeded: onRunBudgetExceeded };
  // With PERSISTENCE=postgres tickets come from the `tickets` table (`npm run db:seed`); in memory
  // they are the seed of SEED_TENANT_ID, lost on restart. A new refund's `refund.executed` entry is
  // written by the repository with the refund: in Postgres to `audit_events` in the same
  // transaction, in memory to `ports.audit` in the same critical section.
  const tickets =
    overrides.tickets ??
    (persistence.pool === null
      ? new InMemoryTicketRepository(seedTickets(env.SEED_TENANT_ID), ports.audit)
      : new PgTicketRepository(persistence.pool));
  const refundPolicy = refundPolicyFrom(env);
  const refundWorkflow = createRefundWorkflow({
    tickets,
    audit: ports.audit,
    clock: ports.clock,
    policy: refundPolicy,
    onAuditError: (error, info) => {
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.error({ ...info, ...fields }, "refund audit append failed");
    },
  });
  let vectorIndex: VectorIndex;
  let indexVersions: IndexVersions | null;
  let retriever: Retriever;
  let supportAgent: SupportAgent;
  let conversationAgent: SupportAgent;
  let triageGraph: TriageGraph;
  try {
    // The pool exists only now, so the index, the retriever, both agents and the triage graph come after it.
    vectorIndex =
      overrides.vectorIndex ??
      (persistence.pool === null
        ? new InMemoryVectorIndex()
        : new PgVectorIndex(persistence.pool, {
            indexVersion: env.INDEX_VERSION,
            dimensions: env.EMBEDDING_DIMENSIONS,
          }));
    indexVersions =
      overrides.indexVersions ??
      (persistence.pool === null ? null : new PgIndexVersions(persistence.pool));
    retriever = createRetriever({
      vectorIndex,
      embeddings,
      transform: createMultiQueryTransform(models.utility, { variants: 2 }),
      minScore: env.RETRIEVAL_MIN_SCORE,
      topK: env.RETRIEVAL_TOP_K,
      tracingClient: tracing.client,
      metrics: ports.metrics,
      logger,
    });
    supportAgent = createSupportAgent({
      ...agentDeps,
      tickets,
      retriever,
      circuit,
      runTokenBudget,
    });
    // `null` (platformManagedPersistence): both get no checkpointer, the platform sets its own.
    const checkpointer = persistence.checkpointer ?? undefined;
    conversationAgent = createSupportAgent({
      ...agentDeps,
      tickets,
      retriever,
      checkpointer,
      circuit,
      runTokenBudget,
      // MCP tools do not exist yet (task 11.15), so no tool output is untrusted.
      refund: {
        refundWorkflow,
        policy: refundPolicy,
        untrustedToolNames: new Set(),
        callbacks: tracing.callbacks,
        recursionLimit: env.RECURSION_LIMIT,
      },
    });
    triageGraph = createTicketTriageGraph({
      tickets,
      retriever,
      classifyModel: models.utility,
      draftModel: models.utility,
      audit: ports.audit,
      clock: ports.clock,
      rule: {
        categories: env.TRIAGE_ESCALATE_CATEGORIES,
        priorities: env.TRIAGE_ESCALATE_PRIORITIES,
      },
      checkpointer,
    });
  } catch (error: unknown) {
    // Best effort: the original error is the one to report.
    await Promise.resolve()
      .then(() => owned.store?.stop())
      .catch(() => {});
    await owned.pool?.end().catch(() => {});
    throw error;
  }
  let closed = false;

  return {
    env,
    logger,
    models,
    embeddings,
    tracing,
    usage,
    tickets,
    vectorIndex,
    retriever,
    indexVersions,
    ports,
    supportAgent,
    conversationAgent,
    triageGraph,
    refundPolicy,
    refundWorkflow,
    persistence,
    promptCanary,
    async close() {
      if (closed) return;
      closed = true;
      // Close order: tracing, then store.stop(), then pool.end(). Each step has its own try, so
      // a failed or slow step never skips the next one. Never the checkpointer's end(): it ends
      // the pool (ustalenie 17). Overrides belong to the caller and stay open.
      try {
        await flushWithTimeout(
          () => tracing.flush(),
          overrides.tracingFlushTimeoutMs ?? TRACING_FLUSH_TIMEOUT_MS,
        );
      } catch (error: unknown) {
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn(fields, "tracing flush failed");
      }
      if (owned.store !== null) {
        try {
          await owned.store.stop();
        } catch (error: unknown) {
          const { stack: _stack, ...fields } = describeErrorForLog(error);
          logger.warn(fields, "store stop failed");
        }
      }
      if (owned.pool !== null) {
        try {
          await owned.pool.end();
        } catch (error: unknown) {
          const { stack: _stack, ...fields } = describeErrorForLog(error);
          logger.warn(fields, "pool end failed");
        }
      }
      if (owned.metrics !== null) {
        try {
          await owned.metrics.close?.();
        } catch (error: unknown) {
          const { stack: _stack, ...fields } = describeErrorForLog(error);
          logger.warn(fields, "metrics close failed");
        }
      }
      logger.info({ missingUsageTotal: usage.missingUsageTotal }, "core closed");
    },
  };
}
