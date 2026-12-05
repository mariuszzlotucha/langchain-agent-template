import { z } from "zod";
import { ID_SEGMENT } from "../memory/thread-id.js";

export const ToolContextSchema = z.object({
  tenantId: z.string().regex(ID_SEGMENT),
  userIdHash: z.string().regex(/^h_[0-9a-f]{32}$/),
});

export type ToolContext = z.infer<typeof ToolContextSchema>;

/** Placeholder user hash for the demo context. S-09 replaces it with the identity from the guard. */
export const DEMO_USER_ID_HASH = `h_${"0".repeat(32)}`;

/** Fixed run context until S-09 brings the identity from the guard. */
export function demoToolContext(tenantId: string): ToolContext {
  return ToolContextSchema.parse({ tenantId, userIdHash: DEMO_USER_ID_HASH });
}
