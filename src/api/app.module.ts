import { type DynamicModule, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import type { Core, CoreOverrides } from "../composition.js";
import { ChatModule } from "./chat/chat.module.js";
import { ApiKeyIdentityGuard } from "./common/auth/api-key-identity.guard.js";
import { resolveRequestId } from "./common/request-id.js";
import { ConversationsModule } from "./conversations/conversations.module.js";
import { CoreModule } from "./core.module.js";
import { HealthModule } from "./health/health.module.js";
import { MeModule } from "./me/me.module.js";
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
            pinoHttp: { logger: core.logger, genReqId: resolveRequestId },
          }),
        }),
        HealthModule,
        ChatModule,
        ConversationsModule,
        MeModule,
        TicketsModule,
      ],
      // Every route needs the API key and identity headers unless it has `@Public()`.
      providers: [{ provide: APP_GUARD, useClass: ApiKeyIdentityGuard }],
    };
  }
}
