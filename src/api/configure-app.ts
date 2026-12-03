import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";
import { AppExceptionFilter } from "./common/filters/app-exception.filter.js";

/** Global app settings in one place, so `main.ts` stays short and a test app can repeat them. */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix("v1");
  app.useBodyParser("json", { limit: "64kb" });
  app.disable("x-powered-by");
  app.useGlobalFilters(new AppExceptionFilter(app.get(Logger)));
}
