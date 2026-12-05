import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { Logger } from "pino";
import { InMemoryTicketRepository } from "./adapters/in-memory-ticket-repository.js";
import { seedTickets } from "./adapters/seed-tickets.js";
import { createSupportAgent, type SupportAgent } from "./agents/support/support.agent.js";
import type { Env } from "./config/env.js";
import { createChatModel } from "./models/create-chat-model.js";
import { createEmbeddings } from "./models/create-embeddings.js";
import { apiKeyFor } from "./models/providers.js";
import { type ModelRoleSettings, modelRoleSettings } from "./models/roles.js";
import { createTracing, type Tracing } from "./observability/langsmith.js";
import { createLogger } from "./observability/logger.js";
import { DEFAULT_MODEL_PRICES, type ModelPriceTable } from "./observability/model-prices.js";
import { createUsageRecorder, type UsageRecorder } from "./observability/model-usage.js";
import { describeErrorForLog } from "./observability/redact.js";
import type { TicketRepository } from "./ports/ticket-repository.js";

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

/**
 * Framework-free composition root (ADR 0002). Nest, Studio, scripts and evals build the core
 * through `createCore`. Later tasks add fields (models, tracing, persistence) to this interface.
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
  /** One agent per process on `models.agent`, without a checkpointer until S-04. */
  readonly supportAgent: SupportAgent;
  close(): Promise<void>;
}

export interface CoreOverrides {
  logger?: Logger;
  models?: Partial<CoreModels>;
  embeddings?: EmbeddingsInterface;
  prices?: ModelPriceTable;
  tickets?: TicketRepository;
  tracing?: Tracing;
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

function buildEmbeddings(env: Env): EmbeddingsInterface {
  const apiKey = apiKeyFor(env, env.EMBEDDING_MODEL);
  return createEmbeddings(env.EMBEDDING_MODEL, {
    dimensions: env.EMBEDDING_DIMENSIONS,
    ...(apiKey === undefined ? {} : { apiKey }),
  });
}

export async function createCore(env: Env, overrides: CoreOverrides = {}): Promise<Core> {
  const logger = overrides.logger ?? createLogger(env);
  // Models and embeddings may throw (provider SDKs check keys). Create resources that need
  // close() (tracing, pool, store) after them, so a throw here leaves nothing to release.
  const models = await createModels(env, overrides.models);
  const embeddings = overrides.embeddings ?? buildEmbeddings(env);
  const tracing = overrides.tracing ?? createTracing(env);
  const usage = createUsageRecorder({ logger, prices: overrides.prices ?? DEFAULT_MODEL_PRICES });
  const tickets =
    overrides.tickets ?? new InMemoryTicketRepository(seedTickets(env.DEMO_TENANT_ID));
  const supportAgent = createSupportAgent({
    model: models.agent,
    tickets,
    // The model sees only TOOL_ERROR; the redacted original goes to the log, the stack at debug.
    onToolError: (error, info) => {
      const { stack, ...fields } = describeErrorForLog(error);
      logger.warn({ ...info, ...fields }, "tool error");
      if (stack !== undefined)
        logger.debug({ requestId: info.requestId, stack }, "tool error stack");
    },
  });
  let closed = false;

  return {
    env,
    logger,
    models,
    embeddings,
    tracing,
    usage,
    tickets,
    supportAgent,
    async close() {
      if (closed) return;
      closed = true;
      // Close order: tracing first, then store.stop() and pool.end() (stage 4).
      await tracing.flush();
      logger.info({ missingUsageTotal: usage.missingUsageTotal }, "core closed");
    },
  };
}
