// Must stay the first import: decorators need it before any module with them is evaluated.
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import type { Core } from "../composition.js";
import { ConfigError } from "../config/env.js";
import { buildStartupSummary } from "../config/startup-summary.js";
import { AppModule } from "./app.module.js";
import { configureApp } from "./configure-app.js";
import { CORE } from "./tokens.js";

async function bootstrap(): Promise<void> {
  let app: NestExpressApplication;
  try {
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(), {
      bufferLogs: true,
      abortOnError: false,
      // Only the JSON parser from configureApp (64 KB); no default urlencoded parser.
      bodyParser: false,
    });
  } catch (error) {
    // loadEnv throws in the CORE factory, before the pino logger exists.
    if (error instanceof ConfigError) {
      for (const issue of error.issues) process.stderr.write(`${issue}\n`);
      process.exitCode = 1;
      return;
    }
    // Other errors from building the core (e.g. a provider SDK without its key): name and
    // message only, because the full error may carry request details.
    const message = error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error";
    process.stderr.write(`startup failed: ${message}\n`);
    process.exitCode = 1;
    return;
  }

  const core = app.get<Core>(CORE);
  try {
    app.useLogger(app.get(Logger));
    configureApp(app);
    app.enableShutdownHooks();

    core.logger.info({ config: buildStartupSummary(core.env) }, "starting");
    await app.listen(core.env.PORT);
  } catch (error) {
    // e.g. EADDRINUSE: close the app so CoreLifecycle releases the core's resources.
    core.logger.fatal({ err: error }, "startup failed");
    await app.close();
    process.exitCode = 1;
  }
}

await bootstrap();
