import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import type { Core } from "../composition.js";
import { resolveRequestId } from "./common/request-id.js";
import { CoreModule } from "./core.module.js";
import { HealthModule } from "./health/health.module.js";
import { CORE } from "./tokens.js";

@Module({
  imports: [
    CoreModule,
    // No `imports`: the global CoreModule makes CORE visible to this factory.
    LoggerModule.forRootAsync({
      inject: [CORE],
      useFactory: (core: Core) => ({
        pinoHttp: { logger: core.logger, genReqId: resolveRequestId },
      }),
    }),
    HealthModule,
  ],
})
export class AppModule {}
