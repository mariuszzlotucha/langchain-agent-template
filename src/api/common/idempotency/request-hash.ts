import { createHash } from "node:crypto";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * JSON with the keys of every object sorted, so `{a,b}` and `{b,a}` give one text. Arrays keep
 * their order. A value JSON cannot hold (e.g. no body: `undefined`) gives an empty string.
 */
export function stableStringify(value: unknown): string {
  return (
    JSON.stringify(value, (_key, current: unknown) =>
      isPlainObject(current) ? Object.fromEntries(Object.entries(current).sort(byKey)) : current,
    ) ?? ""
  );
}

/**
 * Fingerprint of one request for `IdempotencyStore.begin`: same key, other request → mismatch.
 * `actorUserIdHash` scopes the key to one user: another user of the tenant who knows the key gets
 * 422, not the stored response. `RolesGuard` runs before interceptors, so a caller without the
 * role the route declares gets 403 and takes no key; a check inside the service (e.g.
 * `canDecide`) still runs after the interceptor.
 */
export function requestHash(
  method: string,
  path: string,
  body: unknown,
  actorUserIdHash: string,
): string {
  return createHash("sha256")
    .update(`${actorUserIdHash}\n${method} ${path}\n${stableStringify(body)}`)
    .digest("hex");
}
