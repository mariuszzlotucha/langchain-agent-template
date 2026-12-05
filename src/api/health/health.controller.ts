import { Controller, Get, Inject } from "@nestjs/common";
import type { Core } from "../../composition.js";
import { AppError } from "../../errors/app-error.js";
import { CHUNKER_ID } from "../../ingestion/split.js";
import { checkIndexReadiness, type IndexReadiness } from "../../retrieval/index-readiness.js";
import { Public } from "../common/auth/public.decorator.js";
import { CORE } from "../tokens.js";

/** Public: probes call it without the API key. */
@Public()
@Controller()
export class HealthController {
  constructor(@Inject(CORE) private readonly core: Core) {}

  /** Liveness: the process answers HTTP. */
  @Get("health")
  health(): { status: "ok" } {
    return { status: "ok" };
  }

  /**
   * Readiness. With the core's Postgres pool, `SELECT 1` through it; a failure gives
   * `503 UPSTREAM_UNAVAILABLE`. Then, with `core.indexVersions`, the manifest of `INDEX_VERSION`
   * must match the env's embedding model, dimension and chunker; otherwise
   * `503 INDEX_NOT_READY`, with the reason in the `warn` log only. A failure to read the
   * manifest gives `503 UPSTREAM_UNAVAILABLE`, like `SELECT 1`. Without a pool
   * (`PERSISTENCE=memory`) and without an `indexVersions` override always ready.
   */
  @Get("ready")
  async ready(): Promise<{ status: "ready" }> {
    const { pool } = this.core.persistence;
    if (pool !== null) {
      try {
        await pool.query("SELECT 1");
      } catch (error: unknown) {
        throw new AppError("UPSTREAM_UNAVAILABLE", "Upstream service unavailable", undefined, {
          cause: error,
        });
      }
    }
    const { env, indexVersions, logger } = this.core;
    if (indexVersions !== null) {
      let readiness: IndexReadiness;
      try {
        readiness = await checkIndexReadiness(indexVersions, {
          indexVersion: env.INDEX_VERSION,
          embeddingModel: env.EMBEDDING_MODEL,
          embeddingDimensions: env.EMBEDDING_DIMENSIONS,
          chunkerId: CHUNKER_ID,
        });
      } catch (error: unknown) {
        throw new AppError("UPSTREAM_UNAVAILABLE", "Upstream service unavailable", undefined, {
          cause: error,
        });
      }
      if (!readiness.ready) {
        logger.warn(
          { reason: readiness.reason, indexVersion: env.INDEX_VERSION },
          "index not ready",
        );
        throw new AppError("INDEX_NOT_READY", "Index not ready");
      }
    }
    return { status: "ready" };
  }
}
