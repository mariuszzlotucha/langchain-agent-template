import { testEnvSource } from "./test-env.js";
import { TEST_IDENTITY } from "./test-identity.js";

/**
 * Headers the API key identity guard accepts. Defaults: the test API key and the tenant,
 * user and roles of `TEST_IDENTITY`. `x-user-roles` is sent only when `roles` is not empty.
 */
export function authHeaders(
  overrides: { tenantId?: string; userId?: string; roles?: string[]; apiKey?: string } = {},
): Record<string, string> {
  const roles = overrides.roles ?? TEST_IDENTITY.roles;
  const headers: Record<string, string> = {
    authorization: `Bearer ${overrides.apiKey ?? testEnvSource().API_KEY}`,
    "x-tenant-id": overrides.tenantId ?? TEST_IDENTITY.tenantId,
    "x-user-id": overrides.userId ?? TEST_IDENTITY.userId,
  };
  if (roles.length > 0) headers["x-user-roles"] = roles.join(",");
  return headers;
}
