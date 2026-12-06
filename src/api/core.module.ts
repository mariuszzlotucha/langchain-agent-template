import {
  type BeforeApplicationShutdown,
  type DynamicModule,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type Core, type CoreOverrides, createCore } from "../composition.js";
import { loadEnv } from "../config/env.js";
import { ActiveRuns } from "./common/active-runs.js";
import { IdempotencyCleanup } from "./common/idempotency/idempotency-cleanup.js";
import { CORE } from "./tokens.js";

/**
 * Aborts running agent runs, then closes the core when Nest shuts down
 * (`app.enableShutdownHooks()` in `main.ts`). Nest calls `beforeApplicationShutdown` before it
 * closes the HTTP server, so open SSE streams still get their `error` and `done` events.
 */
@Injectable()
export class CoreLifecycle implements BeforeApplicationShutdown, OnApplicationShutdown {
  constructor(
    @Inject(CORE) private readonly core: Core,
    @Inject(ActiveRuns) private readonly activeRuns: ActiveRuns,
  ) {}

  beforeApplicationShutdown(): void {
    this.activeRuns.abortAll("shutdown");
  }

  async onApplicationShutdown(): Promise<void> {
    await this.core.close();
  }
}

/** Wraps the core in a single global provider. `loadEnv` throws `ConfigError` here on bad config. */
@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: Nest dynamic modules are classes with static forRoot
export class CoreModule {
  /** `overrides` let tests replace models (e.g. `fakeModel()`) without a real provider. */
  static forRoot(overrides: CoreOverrides = {}): DynamicModule {
    return {
      module: CoreModule,
      global: true,
      providers: [
        { provide: CORE, useFactory: () => createCore(loadEnv(process.env), overrides) },
        ActiveRuns,
        CoreLifecycle,
        IdempotencyCleanup,
      ],
      exports: [CORE, ActiveRuns],
    };
  }
}
