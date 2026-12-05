import { Controller, Get, Inject } from "@nestjs/common";
import type { Core } from "../../composition.js";
import { AppError } from "../../errors/app-error.js";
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
   * `503 UPSTREAM_UNAVAILABLE`. Without a pool (`PERSISTENCE=memory`) always ready.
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
    return { status: "ready" };
  }
}
