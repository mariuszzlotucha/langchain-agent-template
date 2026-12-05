import { describe, expect, it } from "vitest";
import { hasRole, ROLES } from "../../../src/domain/identity.js";

describe("hasRole", () => {
  it("is true for a role on the list", () => {
    expect(hasRole({ roles: [ROLES.supportAgent, ROLES.refundApprove] }, ROLES.refundApprove)).toBe(
      true,
    );
  });

  it("is false for an empty list", () => {
    expect(hasRole({ roles: [] }, ROLES.supportAgent)).toBe(false);
  });

  it("is false for another role", () => {
    expect(hasRole({ roles: [ROLES.supportAgent] }, ROLES.supportLead)).toBe(false);
  });
});
