import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import type { Core } from "../composition.js";
import { AppExceptionFilter } from "./common/filters/app-exception.filter.js";
import { httpMetricsMiddleware, METRICS_ROUTE } from "./common/metrics/http-metrics.middleware.js";
import { CORE } from "./tokens.js";

/** Global app settings in one place, so `main.ts` stays short and a test app can repeat them. */
export function configureApp(app: NestExpressApplication): void {
  // The Prometheus scrape lives outside the API version: `GET /metrics`.
  app.setGlobalPrefix("v1", { exclude: [METRICS_ROUTE.slice(1)] });
  // Before the routes, so every request is measured.
  const core = app.get<Core>(CORE);
  app.use(httpMetricsMiddleware(core.ports.metrics, core.logger));
  app.useBodyParser("json", { limit: "64kb" });
  app.disable("x-powered-by");
  app.useGlobalFilters(new AppExceptionFilter(app.get(Logger)));
}
