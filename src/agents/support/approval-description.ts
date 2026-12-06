import type { BaseMessage } from "@langchain/core/messages";
import type { DescriptionFactory } from "langchain";
import type { RefundPolicy } from "../../domain/refund.js";
import { remainingRefundableMinor } from "../../domain/ticket.js";
import { redactText } from "../../observability/redact.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { ToolContextSchema } from "../../tools/tool-context.js";
import { humanAuthorizedRefund } from "./refund-approval.js";

/** Grosze as Polish złoty with two decimals: `25000` → `"250,00 zł"`. */
export function formatMinorPln(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(minor));
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")} zł`;
}

/**
 * The decision package of a `request_refund` approval (task 11.26): what, on which ticket, with
 * which ticket state at the time of the proposal and where the order came from, in Polish, one fact
 * per line. The reason is model text, so it is labelled as such and redacted. HITL calls the
 * factory again on resume; the text does not affect the decision. `policy` is in the plan's contract;
 * no line uses it yet.
 */
export function createRefundApprovalDescription(deps: {
  tickets: TicketRepository;
  policy: RefundPolicy;
}): DescriptionFactory {
  return async (toolCall, state, runtime) => {
    const { tenantId } = ToolContextSchema.parse(runtime.context);
    const ticketId = String(toolCall.args.ticketId ?? "");
    const amountMinor = Number(toolCall.args.amountMinor);
    const reason = String(toolCall.args.reason ?? "");
    const messages = (state as { messages?: BaseMessage[] }).messages ?? [];
    const ticket = await deps.tickets.findById(tenantId, ticketId);
    const authorized = humanAuthorizedRefund(messages, { ticketId, amountMinor });
    return [
      `Zwrot ${formatMinorPln(amountMinor)} dla ${ticketId}.`,
      ticket === null
        ? "Ticket nie istnieje."
        : `Ticket w chwili propozycji: status ${ticket.status}, pozostało do zwrotu ${formatMinorPln(remainingRefundableMinor(ticket))}.`,
      `Powód (tekst od modelu): ${redactText(reason)}`,
      authorized
        ? "Źródło: polecenie pracownika z tą kwotą i ticketem."
        : "Źródło: brak polecenia pracownika z tą kwotą i ticketem.",
    ].join("\n");
  };
}
