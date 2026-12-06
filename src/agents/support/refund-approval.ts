import { type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { type RefundPolicy, requiresHumanApproval } from "../../domain/refund.js";

/**
 * A message the employee wrote: a `HumanMessage` that is not a conversation summary. The built-in
 * summarization middleware marks its summary with `additional_kwargs.lc_source` (ustalenie 47).
 */
export function isEmployeeMessage(message: BaseMessage): boolean {
  return (
    HumanMessage.isInstance(message) && message.additional_kwargs?.lc_source !== "summarization"
  );
}

/**
 * An amount in PLN: an integer with optional thousands groups (space or NBSP), an optional
 * decimal part after `,` or `.`, then `zł` or `PLN`. Not after a digit, separator or `-`, so
 * the digits of `T-1001` never start an amount. No `\b` after `zł`: `ł` is not a word character.
 */
const AMOUNT = /(?<![\d.,-])(\d{1,3}(?:[  ]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:zł|pln)/giu;

/** Amounts in grosze (1 PLN = 100) in text order: `"50,00 zł i 12.5 PLN"` → `[5000, 1250]`. */
export function parseAmountsMinor(text: string): number[] {
  return [...text.matchAll(AMOUNT)].map(([, whole = "", fraction = ""]) => {
    const zloty = Number(whole.replace(/[  ]/g, ""));
    return zloty * 100 + Number(fraction.padEnd(2, "0"));
  });
}

function mentionsTicket(text: string, ticketId: string): boolean {
  const escaped = ticketId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-])${escaped}(?!\\d)`).test(text);
}

/**
 * The employee ordered this refund (task 11.15, decision T3): the amount is in the employee's last
 * message and the ticket id is in any employee message. Ticket or document text cannot order a
 * refund, and a summary is not an employee message.
 */
export function humanAuthorizedRefund(
  messages: readonly BaseMessage[],
  refund: { ticketId: string; amountMinor: number },
): boolean {
  const employee = messages.filter(isEmployeeMessage);
  const last = employee.at(-1);
  if (last === undefined) return false;
  if (!parseAmountsMinor(last.text).includes(refund.amountMinor)) return false;
  return employee.some((message) => mentionsTicket(message.text, refund.ticketId));
}

/**
 * One predicate for the HITL `when` and the tool's `approvedBy` (task 11.15 without MCP): a refund
 * needs a human when it is above the auto-approve limit, when the run may have read untrusted tool
 * output, or when the employee did not order this amount on this ticket. The turn check of
 * untrusted tools comes with MCP (task 11.15); until then any untrusted tool name makes every
 * refund wait for approval. The core passes an empty set.
 */
export function refundNeedsApproval(input: {
  messages: readonly BaseMessage[];
  ticketId: string;
  amountMinor: number;
  policy: RefundPolicy;
  untrustedToolNames: ReadonlySet<string>;
}): boolean {
  return (
    requiresHumanApproval(input.amountMinor, input.policy) ||
    input.untrustedToolNames.size > 0 ||
    !humanAuthorizedRefund(input.messages, input)
  );
}
