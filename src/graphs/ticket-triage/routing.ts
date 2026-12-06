import type { TriageCategory, TriagePriority } from "../../domain/triage.js";

/** Categories and priorities that end in escalation (`TRIAGE_ESCALATE_*` in env). */
export interface EscalationRule {
  categories: readonly TriageCategory[];
  priorities: readonly TriagePriority[];
}

/** `escalate` when the category or the priority is in the rule, `draft_reply` otherwise. */
export function routeAfterClassify(
  state: { category: TriageCategory; priority: TriagePriority },
  rule: EscalationRule,
): "draft_reply" | "escalate" {
  return rule.categories.includes(state.category) || rule.priorities.includes(state.priority)
    ? "escalate"
    : "draft_reply";
}
