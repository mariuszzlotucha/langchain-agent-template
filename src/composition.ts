import type { Logger } from "pino";
import type { Env } from "./config/env.js";
import { createLogger } from "./observability/logger.js";

/**
 * Framework-free composition root (ADR 0002). Nest, Studio, scripts and evals build the core
 * through `createCore`. Later tasks add fields (models, tracing, persistence) to this interface.
 */
export interface Core {
  readonly env: Env;
  readonly logger: Logger;
  close(): Promise<void>;
}

export interface CoreOverrides {
  logger?: Logger;
}

export async function createCore(env: Env, overrides: CoreOverrides = {}): Promise<Core> {
  const logger = overrides.logger ?? createLogger(env);
  let closed = false;

  return {
    env,
    logger,
    async close() {
      if (closed) return;
      closed = true;
      // Later tasks close resources here, in this order: tracing.flush() (task 1.3),
      // then store.stop() and pool.end() (stage 4).
      logger.info("core closed");
    },
  };
}
