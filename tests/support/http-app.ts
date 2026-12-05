// Must stay the first import: decorators need it before any module with them is evaluated.
import "reflect-metadata";
import { Module, type Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { vi } from "vitest";
import { AppModule } from "../../src/api/app.module.js";
import { configureApp } from "../../src/api/configure-app.js";
import { envSchema } from "../../src/config/env.js";
import { testEnvSource } from "./test-env.js";

export type TestApp = { url: string; close(): Promise<void> };

/**
 * Starts the real app on a free port of 127.0.0.1. The env is stubbed before
 * `NestFactory.create`, because the CORE factory reads `process.env` while the module is built.
 * Extra `controllers` are mounted in a test module that imports `AppModule`.
 */
export async function startTestApp(
  options: { controllers?: Type[]; env?: Record<string, string> } = {},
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

  let root: Type = AppModule;
  if (options.controllers !== undefined && options.controllers.length > 0) {
    @Module({ imports: [AppModule], controllers: options.controllers })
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
    return {
      url,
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
