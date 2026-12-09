/** Roles the template knows. Each matches `^[a-z]+:[a-z]+$`, the pattern the API guard accepts. */
export const ROLES = {
  refundApprove: "refund:approve",
  supportAgent: "support:agent",
  supportLead: "support:lead",
} as const;

/** A role the template knows: one of the values of `ROLES`. */
export type Role = (typeof ROLES)[keyof typeof ROLES];

/** Most roles one caller may carry. The API guard and the tool context enforce the same limit. */
export const MAX_ROLES = 20;

/** Caller identity set by the API guard. `userIdHash` is the HMAC of `userId` for logs and responses. */
export interface Identity {
  tenantId: string;
  userId: string;
  userIdHash: string;
  roles: readonly string[];
}

export function hasRole(identity: Pick<Identity, "roles">, role: string): boolean {
  return identity.roles.includes(role);
}
