import { SUPPORT_ANSWER_TOOL } from "../../src/agents/support/support.schema.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";

// Replies the fake models are given to bring a thread into a state that waits on a person: a
// refund that needs an approval, and a triage that is escalated. One layout for every test that
// needs such a thread.

/** The employee's message of a turn that proposes a refund on the seed's T-1001. */
export const REFUND_MESSAGE = "Zwróć 250 zł dla T-1001, podwójne obciążenie";

/**
 * The `request_refund` tool call on T-1001 for `respondWithTools` of the agent model: a turn
 * that gets it waits on an approval.
 */
export const refundCall = (amountMinor: number, id = "r1") => ({
  name: TOOL_NAMES.requestRefund,
  args: { ticketId: "T-1001", amountMinor, reason: "Podwójne obciążenie karty" },
  id,
});

/** The `support_answer` tool call for `respondWithTools`: the run ends with `answer`. */
export const answerCall = (answer: string, id = "a1") => ({
  name: SUPPORT_ANSWER_TOOL,
  args: { answer, citations: [], needsHuman: false },
  id,
});

/**
 * The value of the `triage_classification` structured call of the utility model. The category
 * `refund` makes the triage escalate and wait for a lead.
 */
export const triageClassification = (category: string, priority = "normal") => ({
  category,
  priority,
  rationale: "test",
});
