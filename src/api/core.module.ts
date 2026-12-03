import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from "@nestjs/common";
import { type Core, createCore } from "../composition.js";
import { loadEnv } from "../config/env.js";
import { CORE } from "./tokens.js";

/** Closes the core when Nest shuts down (`app.enableShutdownHooks()` in `main.ts`). */
@Injectable()
export class CoreLifecycle implements OnApplicationShutdown {
  constructor(@Inject(CORE) private readonly core: Core) {}

  async onApplicationShutdown(): Promise<void> {
    await this.core.close();
  }
}

/** Wraps the core in a single global provider. `loadEnv` throws `ConfigError` here on bad config. */
@Global()
@Module({
  providers: [{ provide: CORE, useFactory: () => createCore(loadEnv(process.env)) }, CoreLifecycle],
  exports: [CORE],
})
export class CoreModule {}
