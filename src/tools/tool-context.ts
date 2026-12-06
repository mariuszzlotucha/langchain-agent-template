import { z } from "zod";
import { type Identity, MAX_ROLES } from "../domain/identity.js";
import { ID_SEGMENT } from "../memory/thread-id.js";
import { REQUEST_ID_PATTERN } from "../observability/request-id.js";

export const ToolContextSchema = z.object({
  tenantId: z.string().regex(ID_SEGMENT),
  userIdHash: z.string().regex(/^h_[0-9a-f]{32}$/),
  /** Id of the HTTP request that started the run; ties logs of tools and middleware to it. */
  requestId: z.string().regex(REQUEST_ID_PATTERN),
  /**
   * Roles of the caller (task 10.3); tools with side effects check them in code. A context
   * without roles (for example from Studio) has none, so it has no permissions.
   */
  roles: z
    .array(z.string().regex(/^[a-z]+:[a-z]+$/))
    .max(MAX_ROLES)
    .default([]),
});

export type ToolContext = z.infer<typeof ToolContextSchema>;

/** Run context of tools and middleware built from the caller identity set by the API guard. */
export function toolContextFor(
  identity: Pick<Identity, "tenantId" | "userIdHash" | "roles">,
  requestId: string,
): ToolContext {
  return ToolContextSchema.parse({
    tenantId: identity.tenantId,
    userIdHash: identity.userIdHash,
    requestId,
    roles: [...identity.roles],
  });
}
