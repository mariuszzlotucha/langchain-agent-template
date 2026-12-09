import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { hasRole } from "../../../domain/identity.js";
import { AppError } from "../../../errors/app-error.js";
import { routeAccess } from "./access.decorator.js";
import "./request-identity.js";

/**
 * Global guard, registered after `ApiKeyIdentityGuard`: enforces the access a route declares with
 * `@Public()`, `@AnyIdentity()` or `@RequireRole(role)`. Closed by default: a route without a
 * declaration is a wiring error and answers `INTERNAL` (500), never 200.
 *
 * Global guards run before route guards, interceptors and pipes. So the order of refusals is
 * 401 (identity) → 403 (role) → 429 (rate limit, tenant budget) → 400 (validation), and a caller
 * without the role uses no rate limit and takes no idempotency key.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const access = routeAccess(context.getHandler(), context.getClass());
    if (access === undefined) {
      // `details` reach the log only: they name the route to fix.
      throw new AppError("INTERNAL", "Route has no access declaration", {
        controller: context.getClass().name,
        handler: context.getHandler().name,
      });
    }
    if (access.kind === "public") return true;

    const identity = context.switchToHttp().getRequest<Request>().identity;
    if (identity === undefined) {
      // The identity guard runs first on every route that is not public: a wiring error, not a
      // client error.
      throw new Error("RolesGuard needs request.identity from the identity guard");
    }
    switch (access.kind) {
      case "identity":
        return true;
      case "role":
        if (!hasRole(identity, access.role)) throw new AppError("FORBIDDEN", "Forbidden");
        return true;
      default: {
        // A new kind of access must get its own case: closed until it has one.
        const unhandled: never = access;
        throw new Error(`RolesGuard does not know the access ${JSON.stringify(unhandled)}`);
      }
    }
  }
}
