import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import type { Core } from "../../../composition.js";
import { secondsUntilNextUtcDay, utcDay } from "../../../domain/usage-day.js";
import { AppError } from "../../../errors/app-error.js";
import { describeErrorForLog } from "../../../observability/redact.js";
import { CORE } from "../../tokens.js";
import "../auth/request-identity.js";

/**
 * Daily token budget of a tenant (`TENANT_DAILY_TOKEN_BUDGET`) on the endpoints that start new
 * work: once the tenant's `usageLedger` counter of the current UTC day is at or over the budget,
 * the request gets `BUDGET_EXCEEDED` with `retryAfterSeconds` to the next midnight UTC, which
 * `AppExceptionFilter` sends as `Retry-After`. Budget `0` turns the check off without reading the
 * ledger.
 *
 * Use it as `@UseGuards(RateLimitGuard, TenantBudgetGuard)`: the global `ApiKeyIdentityGuard` sets
 * `request.identity` and the global `RolesGuard` checks the role the route declares, both before
 * the guards of a route. So a caller without the role gets 403 and never reaches the budget; a
 * request refused here still counts to the rate limit. A guard runs before pipes and the handler,
 * so the refusal comes before body validation (order of refusals: 401 → 403 → 429 → 400), and an
 * SSE route answers 429 as JSON before its stream opens. Routes that decide on waiting work
 * (`…/approvals/:interruptId`, `…/triage/resume`) do not use it.
 *
 * A soft limit: it is checked when the request comes in, so a run in progress and parallel
 * requests may pass the budget. A ledger that cannot be read fails the request.
 */
@Injectable()
export class TenantBudgetGuard implements CanActivate {
  constructor(@Inject(CORE) private readonly core: Core) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const identity = request.identity;
    if (identity === undefined) {
      // A `@Public()` route has no identity: a wiring error, not a client error.
      throw new Error("TenantBudgetGuard needs request.identity from the identity guard");
    }
    const { env, logger, ports } = this.core;
    const maxTokens = env.TENANT_DAILY_TOKEN_BUDGET;
    if (maxTokens === 0) return true;

    const now = ports.clock.now();
    const { tenantId } = identity;
    const usedTokens = await ports.usageLedger.get(tenantId, utcDay(now));
    if (usedTokens < maxTokens) return true;

    // pino-http sets `req.id` through `resolveRequestId`, which always returns a string.
    const requestId = String(request.id);
    // The log line carries the tenant; the metric has only the scope.
    logger.warn(
      { requestId, tenantId, usedTokens, maxTokens },
      "tenant daily token budget exceeded",
    );
    try {
      ports.metrics.record({ type: "budget_exceeded", scope: "tenant_day" });
    } catch (error: unknown) {
      // A failing metrics sink loses the measurement, never the refusal.
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.warn({ requestId, ...fields }, "tenant budget metric failed");
    }
    throw new AppError("BUDGET_EXCEEDED", "Daily token budget exceeded", {
      retryAfterSeconds: secondsUntilNextUtcDay(now),
    });
  }
}
