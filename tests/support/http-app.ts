// Must stay the first import: decorators need it before any module with them is evaluated.
import "reflect-metadata";
import { type DynamicModule, Module, type Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { vi } from "vitest";
import { AppModule } from "../../src/api/app.module.js";
import { configureApp } from "../../src/api/configure-app.js";
import { CORE } from "../../src/api/tokens.js";
import type { Core, CoreOverrides } from "../../src/composition.js";
import { envSchema } from "../../src/config/env.js";
import { type DiscoveredRoute, discoverRoutes } from "./routes.js";
import { testEnvSource } from "./test-env.js";

/**
 * `core` is the app's own core, e.g. to read `core.usage` after a request. `routes` are the
 * routes the app serves, extra `controllers` included, each with its access declaration. They
 * are discovered on the first read, so only the tests that read them depend on the router
 * structures of Nest and Express; an app whose routes do not pair throws on that read.
 */
export type TestApp = {
  url: string;
  core: Core;
  routes: DiscoveredRoute[];
  close(): Promise<void>;
};

/**
 * Starts the real app on a free port of 127.0.0.1. The env is stubbed before
 * `NestFactory.create`, because the CORE factory reads `process.env` while the module is built.
 * Extra `controllers` are mounted in a test module that imports `AppModule`. `core` overrides
 * (e.g. `fakeModel()` as a model) go to `createCore`, so no real provider is needed.
 */
export async function startTestApp(
  options: { controllers?: Type[]; env?: Record<string, string>; core?: CoreOverrides } = {},
): Promise<TestApp> {
  const env = {
    ...testEnvSource(),
    LOG_LEVEL: "fatal",
    LANGSMITH_TRACING: "false",
    ...options.env,
  };
  // Clear every schema key first, so variables from the developer's shell never reach the app.
  const cleared = Object.fromEntries(Object.keys(envSchema.shape).map((key) => [key, undefined]));
  for (const [key, value] of Object.entries({ ...cleared, ...env })) vi.stubEnv(key, value);

  const appModule = AppModule.forRoot(options.core);
  let root: Type | DynamicModule = appModule;
  if (options.controllers !== undefined && options.controllers.length > 0) {
    @Module({ imports: [appModule], controllers: options.controllers })
    class TestAppModule {}
    root = TestAppModule;
  }

  let app: NestExpressApplication | undefined;
  try {
    app = await NestFactory.create<NestExpressApplication>(root, {
      bodyParser: false,
      logger: false,
      abortOnError: false,
    });
    configureApp(app);
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    const started = app;
    let routes: DiscoveredRoute[] | undefined;
    return {
      url,
      core: started.get<Core>(CORE),
      // Read after `listen`: the router has its routes only then.
      get routes() {
        routes ??= discoverRoutes(started);
        return routes;
      },
      async close() {
        try {
          await started.close();
        } finally {
          vi.unstubAllEnvs();
        }
      },
    };
  } catch (error) {
    await app?.close();
    vi.unstubAllEnvs();
    throw error;
  }
}
