import { describe, expect, it } from "vitest";
import {
  APPROVAL_POLICY,
  canDecide,
  defaultRejectMessage,
} from "../../../src/agents/support/approval-policy.js";
import { ROLES } from "../../../src/domain/identity.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";

describe("APPROVAL_POLICY", () => {
  it("lets request_refund be approved, edited or rejected, approval only with refund:approve", () =>
    expect(APPROVAL_POLICY[TOOL_NAMES.requestRefund]).toEqual({
      allowedDecisions: ["approve", "edit", "reject"],
      rolesForApproveOrEdit: [ROLES.refundApprove],
      editableArgs: ["amountMinor", "reason"],
    }));
});

describe("canDecide", () => {
  it("lets anyone reject a known tool", () =>
    expect(canDecide({ roles: [] }, "request_refund", "reject")).toBe(true));

  it("needs refund:approve to approve or edit", () => {
    expect(canDecide({ roles: [] }, "request_refund", "approve")).toBe(false);
    expect(canDecide({ roles: [ROLES.supportAgent] }, "request_refund", "edit")).toBe(false);
    expect(canDecide({ roles: [ROLES.refundApprove] }, "request_refund", "edit")).toBe(true);
    expect(canDecide({ roles: [ROLES.refundApprove] }, "request_refund", "approve")).toBe(true);
  });

  it("refuses every decision on an unknown tool", () => {
    expect(canDecide({ roles: [ROLES.refundApprove] }, "unknown_tool", "reject")).toBe(false);
    expect(canDecide({ roles: [ROLES.refundApprove] }, "toString", "reject")).toBe(false);
  });
});

describe("defaultRejectMessage", () => {
  it("tells the model nothing was done, not to retry and what to say", () =>
    expect(defaultRejectMessage("request_refund")).toBe(
      "Pracownik odrzucił wywołanie `request_refund`. Wywołanie nie zostało wykonane i nic nie czeka na decyzję. Nie ponawiaj go w tej turze. Powiedz pracownikowi, że operacji nie wykonano i sprawa wymaga ręcznej weryfikacji.",
    ));
});
