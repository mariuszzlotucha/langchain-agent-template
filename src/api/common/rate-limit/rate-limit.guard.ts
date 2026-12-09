import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import type { Core } from "../../../composition.js";
import { AppError } from "../../../errors/app-error.js";
import { CORE } from "../../tokens.js";
import "../auth/request-identity.js";

/**
 * Per-user limit of the endpoints that run the model or a graph (task 10.4): at most
 * `RATE_LIMIT_PER_MINUTE` requests per `${tenantId}:${userIdHash}` and minute, one counter for
 * all of them. Use it with `@UseGuards(RateLimitGuard)`: the global `ApiKeyIdentityGuard` runs
 * first and sets `request.identity`, then the global `RolesGuard` checks the role the route
 * declares, so a request refused with 403 does not count to the limit (order of refusals: 401 →
 * 403 → 429 → 400). A guard runs before pipes and the handler, so an SSE route answers 429 as
 * JSON before its stream opens. Denial throws `RATE_LIMITED` with `retryAfterSeconds`, which
 * `AppExceptionFilter` sends as `Retry-After`.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(@Inject(CORE) private readonly core: Core) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const identity = context.switchToHttp().getRequest<Request>().identity;
    if (identity === undefined) {
      // A `@Public()` route has no identity: a wiring error, not a client error.
      throw new Error("RateLimitGuard needs request.identity from the identity guard");
    }
    const decision = await this.core.ports.rateLimiter.hit(
      `${identity.tenantId}:${identity.userIdHash}`,
      this.core.env.RATE_LIMIT_PER_MINUTE,
    );
    if (!decision.allowed) {
      throw new AppError("RATE_LIMITED", "Too many requests", {
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
    return true;
  }
}
