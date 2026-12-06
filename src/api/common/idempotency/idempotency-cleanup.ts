import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { Core } from "../../../composition.js";
import { CORE } from "../../tokens.js";

/** How often expired idempotency keys are deleted: every hour. */
export const IDEMPOTENCY_CLEANUP_INTERVAL_MS = 3_600_000;

/**
 * Deletes expired idempotency keys at start and then every hour, so `idempotency_keys` does not
 * grow without end (task 7.3). The timer is `unref`, so it never keeps the process alive, and it
 * stops when the module is destroyed. A failed run is logged and the next one tries again.
 */
@Injectable()
export class IdempotencyCleanup implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(CORE) private readonly core: Core) {}

  onModuleInit(): void {
    void this.purge();
    this.timer = setInterval(() => void this.purge(), IDEMPOTENCY_CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Never rejects: an error goes to the log. */
  async purge(): Promise<void> {
    try {
      const deleted = await this.core.ports.idempotency.purgeExpired();
      if (deleted > 0) this.core.logger.info({ deleted }, "expired idempotency keys deleted");
    } catch (error) {
      this.core.logger.warn({ err: error }, "idempotency cleanup failed");
    }
  }
}
