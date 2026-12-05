import { Controller, Get, Inject } from "@nestjs/common";
import type { Core } from "../../composition.js";
import { Public } from "../common/auth/public.decorator.js";
import { CORE } from "../tokens.js";

/** Public: probes call it without the API key. */
@Public()
@Controller()
export class HealthController {
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: S-04 uses the core's pool in ready()
  constructor(@Inject(CORE) private readonly core: Core) {}

  /** Liveness: the process answers HTTP. */
  @Get("health")
  health(): { status: "ok" } {
    return { status: "ok" };
  }

  /**
   * Readiness. The core has no database pool yet, so this is always ready.
   * S-04 adds `SELECT 1` through the core's pool and `503 UPSTREAM_UNAVAILABLE` on failure.
   */
  @Get("ready")
  ready(): { status: "ready" } {
    return { status: "ready" };
  }
}
