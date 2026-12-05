import { describe, expect, it } from "vitest";
import { assertRole } from "../../../src/api/common/auth/assert-role.js";
import { type Identity, ROLES } from "../../../src/domain/identity.js";
import { AppError } from "../../../src/errors/app-error.js";

const identity = (roles: string[]): Identity => ({
  tenantId: "t1",
  userId: "u1",
  userIdHash: "h_test",
  roles,
});

describe("assertRole", () => {
  it("throws AppError FORBIDDEN with HTTP 403 when the role is missing", () => {
    let caught: unknown;
    try {
      assertRole(identity([ROLES.supportAgent]), ROLES.refundApprove);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe("FORBIDDEN");
    expect((caught as AppError).httpStatus).toBe(403);
  });

  it("throws for an identity without roles", () => {
    expect(() => assertRole(identity([]), ROLES.supportAgent)).toThrow(AppError);
  });

  it("passes when the role is present", () => {
    expect(() => assertRole(identity([ROLES.refundApprove]), ROLES.refundApprove)).not.toThrow();
  });
});
