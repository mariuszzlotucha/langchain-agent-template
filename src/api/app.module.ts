import { type DynamicModule, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import type { Core, CoreOverrides } from "../composition.js";
import { ChatModule } from "./chat/chat.module.js";
import { ApiKeyIdentityGuard } from "./common/auth/api-key-identity.guard.js";
import { RolesGuard } from "./common/auth/roles.guard.js";
import { METRICS_ROUTE } from "./common/metrics/http-metrics.middleware.js";
import { resolveRequestId } from "./common/request-id.js";
import { ConversationsModule } from "./conversations/conversations.module.js";
import { CoreModule } from "./core.module.js";
import { HealthModule } from "./health/health.module.js";
import { MeModule } from "./me/me.module.js";
import { MetricsModule } from "./metrics/metrics.module.js";
import { TicketsModule } from "./tickets/tickets.module.js";
import { CORE } from "./tokens.js";

@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: Nest dynamic modules are classes with static forRoot
export class AppModule {
  /** `main.ts` passes no overrides; tests pass `fakeModel()` through `CoreOverrides`. */
  static forRoot(overrides?: CoreOverrides): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(overrides),
        // No `imports`: the global CoreModule makes CORE visible to this factory.
        LoggerModule.forRootAsync({
          inject: [CORE],
          useFactory: (core: Core) => ({
            pinoHttp: {
              logger: core.logger,
              genReqId: resolveRequestId,
              // The scrape runs every 15-60 s; logging it would bury the request log.
              autoLogging: { ignore: (req) => req.url?.split("?")[0] === METRICS_ROUTE },
            },
          }),
        }),
        HealthModule,
        ChatModule,
        ConversationsModule,
        MeModule,
        TicketsModule,
        MetricsModule,
      ],
      // Global guards run in this order, before the guards of a route. Identity first: every
      // route needs the API key and identity headers unless it has `@Public()` (401). Then
      // `RolesGuard` enforces the access the route declares (403; 500 without a declaration).
      // A guard that replaces `ApiKeyIdentityGuard` must stay a static provider: Nest runs
      // request-scoped global guards after the static ones, so it would run after `RolesGuard`
      // (500 on every route that is not public).
      providers: [
        { provide: APP_GUARD, useClass: ApiKeyIdentityGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    };
  }
}
