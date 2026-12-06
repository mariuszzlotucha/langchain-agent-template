import { type Identity, ROLES } from "../../domain/identity.js";
import { TOOL_NAMES } from "../../tools/tool-names.js";

/** Decisions the API accepts for a waiting tool call; `respond` of HITL is not offered. */
export type ApprovalDecision = "approve" | "edit" | "reject";

export interface ToolApprovalPolicy {
  allowedDecisions: readonly ApprovalDecision[];
  /** Any one of these roles may approve or edit; anyone with access to the conversation may reject. */
  rolesForApproveOrEdit: readonly string[];
  /** Arguments an edit may change; the others must stay as the model proposed them. */
  editableArgs: readonly string[];
}

/**
 * Who may decide on which tool call (task 5.3, ADR 0004). Every tool here waits for a decision
 * through HITL and has a fixture in `tests/fixtures/pending-approvals/` (task 11.24).
 */
export const APPROVAL_POLICY: Readonly<Record<string, ToolApprovalPolicy>> = {
  [TOOL_NAMES.requestRefund]: {
    allowedDecisions: ["approve", "edit", "reject"],
    rolesForApproveOrEdit: [ROLES.refundApprove],
    editableArgs: ["amountMinor", "reason"],
  },
};

/** The policy of `toolName`, or `undefined` for a tool that never waits for a decision. */
export function approvalPolicyFor(toolName: string): ToolApprovalPolicy | undefined {
  return Object.hasOwn(APPROVAL_POLICY, toolName) ? APPROVAL_POLICY[toolName] : undefined;
}

/**
 * Whether `identity` may take `decision` on a call of `toolName`: `reject` for any known tool,
 * `approve` and `edit` only with a role from `rolesForApproveOrEdit`. An unknown tool is `false`.
 */
export function canDecide(
  identity: Pick<Identity, "roles">,
  toolName: string,
  decision: ApprovalDecision,
): boolean {
  const policy = approvalPolicyFor(toolName);
  if (policy === undefined || !policy.allowedDecisions.includes(decision)) return false;
  if (decision === "reject") return true;
  return policy.rolesForApproveOrEdit.some((role) => identity.roles.includes(role));
}

/**
 * What the model gets after a rejection without the employee's own message (task 11.24): that nothing
 * was done and nothing waits, what not to do and what to tell the employee.
 */
export function defaultRejectMessage(toolName: string): string {
  return `Pracownik odrzucił wywołanie \`${toolName}\`. Wywołanie nie zostało wykonane i nic nie czeka na decyzję. Nie ponawiaj go w tej turze. Powiedz pracownikowi, że operacji nie wykonano i sprawa wymaga ręcznej weryfikacji.`;
}
