import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { Runtime } from "langchain";
import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import {
  createRefundApprovalDescription,
  formatMinorPln,
} from "../../../src/agents/support/approval-description.js";
import type { RefundPolicy } from "../../../src/domain/refund.js";
import { TEST_CONTEXT } from "../../support/test-identity.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };

async function describeRefund(args: Record<string, unknown>, employeeSays: string) {
  const factory = createRefundApprovalDescription({
    tickets: new InMemoryTicketRepository(seedTickets("t1")),
    policy: POLICY,
  });
  const messages = [new HumanMessage(employeeSays), new AIMessage("")];
  return factory({ name: "request_refund", args, id: "call_1", type: "tool_call" }, { messages }, {
    context: TEST_CONTEXT,
  } as unknown as Runtime<unknown>);
}

describe("formatMinorPln", () => {
  it.each([
    [25000, "250,00 zł"],
    [5, "0,05 zł"],
    [1250, "12,50 zł"],
    [0, "0,00 zł"],
  ])("formats %i as %s", (minor, text) => expect(formatMinorPln(minor)).toBe(text));
});

describe("createRefundApprovalDescription", () => {
  it("describes the refund, the ticket now, the redacted reason and the employee order", async () => {
    const text = await describeRefund(
      {
        ticketId: "T-1001",
        amountMinor: 25000,
        reason: "Klient jan@example.com, uszkodzony towar",
      },
      "Zwróć 250 zł dla T-1001",
    );
    expect(text.split("\n")).toEqual([
      "Zwrot 250,00 zł dla T-1001.",
      "Ticket w chwili propozycji: status open, pozostało do zwrotu 250,00 zł.",
      "Powód (tekst od modelu): Klient [EMAIL], uszkodzony towar",
      "Źródło: polecenie pracownika z tą kwotą i ticketem.",
    ]);
    expect(text).not.toContain("jan@example.com");
  });

  it("says there is no employee order when the amount differs", async () => {
    const text = await describeRefund(
      { ticketId: "T-1001", amountMinor: 25000, reason: "Uszkodzony towar" },
      "Zwróć 50 zł za T-1001",
    );
    expect(text).toContain("Źródło: brak polecenia pracownika z tą kwotą i ticketem.");
  });

  it("gives the remaining amount after earlier refunds", async () => {
    const text = await describeRefund(
      { ticketId: "T-1003", amountMinor: 20000, reason: "Brak części" },
      "Obsłuż T-1003",
    );
    expect(text).toContain(
      "Ticket w chwili propozycji: status pending, pozostało do zwrotu 400,00 zł.",
    );
  });

  it("says the ticket does not exist", async () => {
    const text = await describeRefund(
      { ticketId: "T-9999", amountMinor: 5000, reason: "Uszkodzony towar" },
      "Zwróć 50 zł za T-9999",
    );
    expect(text.split("\n")[1]).toBe("Ticket nie istnieje.");
  });
});
