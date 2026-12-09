import { type ExecutionContext, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ROLES } from "../../../domain/identity.js";

/** A role the template knows: one of the values of `ROLES`. */
export type Role = (typeof ROLES)[keyof typeof ROLES];

/** Who may call a route: anyone, any caller with an identity, or a caller with one role. */
export type RouteAccess = { kind: "public" } | { kind: "identity" } | { kind: "role"; role: Role };

/**
 * One metadata key for the three decorators, so a class or a method holds at most one
 * declaration: a second decorator on the same target replaces the first.
 */
const ROUTE_ACCESS = "routeAccess";

const reflector = new Reflector();

/** Reachable without the API key and identity headers; the request has no `identity`. */
export const Public = () => SetMetadata<string, RouteAccess>(ROUTE_ACCESS, { kind: "public" });

/** Needs the API key and identity headers, and no role. */
export const AnyIdentity = () =>
  SetMetadata<string, RouteAccess>(ROUTE_ACCESS, { kind: "identity" });

/** Needs the API key, identity headers and `role` in `x-user-roles`; `RolesGuard` enforces it. */
export const RequireRole = (role: Role) =>
  SetMetadata<string, RouteAccess>(ROUTE_ACCESS, { kind: "role", role });

/**
 * The access a route declares: the declaration on the method wins over the one on the class;
 * `undefined` when neither has one. The only reader of the metadata: both global guards and the
 * tests call it, so they cannot disagree about what a route declares.
 */
export function routeAccess(
  handler: ReturnType<ExecutionContext["getHandler"]>,
  controller: ReturnType<ExecutionContext["getClass"]>,
): RouteAccess | undefined {
  return reflector.getAllAndOverride<RouteAccess | undefined>(ROUTE_ACCESS, [handler, controller]);
}
