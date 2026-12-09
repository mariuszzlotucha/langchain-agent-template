// Before `Reflect.hasOwnMetadata` below: it comes from this module.
import "reflect-metadata";
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Role } from "../../../domain/identity.js";

/** Who may call a route: anyone, any caller with an identity, or a caller with one role. */
export type RouteAccess = { kind: "public" } | { kind: "identity" } | { kind: "role"; role: Role };

/** One metadata key for the three decorators, so a class or a method holds one declaration. */
const ROUTE_ACCESS = "routeAccess";

const reflector = new Reflector();

/**
 * Writes `access` where Nest keeps the metadata of a route: on the function of a method, on the
 * class of a controller. A second declaration on the same method or class throws while the
 * module loads: the upper decorator would silently replace the lower one, e.g. `@Public()` above
 * `@RequireRole(role)`. A method may still declare another access than its class.
 */
const declare =
  (access: RouteAccess): ClassDecorator & MethodDecorator =>
  (target: object, key?: string | symbol, descriptor?: PropertyDescriptor): void => {
    const subject: object = descriptor?.value ?? target;
    if (Reflect.hasOwnMetadata(ROUTE_ACCESS, subject)) {
      const name =
        key === undefined
          ? (target as { name?: string }).name
          : `${target.constructor.name}.${String(key)}`;
      throw new Error(`${name} has two access declarations; a route or a controller takes one`);
    }
    Reflect.defineMetadata(ROUTE_ACCESS, access, subject);
  };

/** Reachable without the API key and identity headers; the request has no `identity`. */
export const Public = () => declare({ kind: "public" });

/** Needs the API key and identity headers, and no role. */
export const AnyIdentity = () => declare({ kind: "identity" });

/** Needs the API key, identity headers and `role` in `x-user-roles`; `RolesGuard` enforces it. */
export const RequireRole = (role: Role) => declare({ kind: "role", role });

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
