import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { Identity } from "../../../domain/identity.js";
import { AppError } from "../../../errors/app-error.js";
import "./request-identity.js";

/**
 * Handler parameter with the identity set by `ApiKeyIdentityGuard`. A route with `@AnyIdentity()`
 * or `@RequireRole(role)` always has one; on a `@Public()` route it throws INTERNAL.
 */
export const CurrentIdentity = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Identity => {
    const identity = context.switchToHttp().getRequest<Request>().identity;
    if (identity === undefined) {
      throw new AppError("INTERNAL", "Identity missing: route has no identity guard");
    }
    return identity;
  },
);
