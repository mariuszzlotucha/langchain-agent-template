import { testEnvSource } from "./test-env.js";

/**
 * Headers the API key identity guard accepts. Defaults: the test API key, tenant `t1`,
 * user `u1` and no roles. `x-user-roles` is sent only when `roles` is not empty.
 */
export function authHeaders(
  overrides: { tenantId?: string; userId?: string; roles?: string[]; apiKey?: string } = {},
): Record<string, string> {
  const roles = overrides.roles ?? [];
  const headers: Record<string, string> = {
    authorization: `Bearer ${overrides.apiKey ?? testEnvSource().API_KEY}`,
    "x-tenant-id": overrides.tenantId ?? "t1",
    "x-user-id": overrides.userId ?? "u1",
  };
  if (roles.length > 0) headers["x-user-roles"] = roles.join(",");
  return headers;
}
