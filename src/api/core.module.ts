import {
  type DynamicModule,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type Core, type CoreOverrides, createCore } from "../composition.js";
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
        CoreLifecycle,
      ],
      exports: [CORE],
    };
  }
}
