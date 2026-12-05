import { describe, expect, it, vi } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { createGetTicketTool } from "../../../src/tools/get-ticket.tool.js";
import { toolContextFor } from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { runToolViaAgent } from "../../support/run-tool.js";
import { TEST_IDENTITY, TEST_REQUEST_ID } from "../../support/test-identity.js";

const tickets = () => new InMemoryTicketRepository(seedTickets("t1"));

describe("get_ticket", () => {
  it("is named get_ticket", () => {
    expect(createGetTicketTool({ tickets: tickets() }).name).toBe(TOOL_NAMES.getTicket);
  });

  it("returns the ticket of the run's tenant as JSON", async () => {
    const message = await runToolViaAgent(createGetTicketTool({ tickets: tickets() }), {
      ticketId: "T-1001",
    });
    expect(JSON.parse(message.text)).toEqual({
      id: "T-1001",
      subject: expect.any(String),
      status: "open",
      orderTotalMinor: 25000,
      remainingRefundableMinor: 25000,
      refundsCount: 0,
    });
  });

  it("counts refunds and the remaining amount", async () => {
    const message = await runToolViaAgent(createGetTicketTool({ tickets: tickets() }), {
      ticketId: "T-1003",
    });
    expect(JSON.parse(message.text)).toMatchObject({
      status: "pending",
      remainingRefundableMinor: 40000,
      refundsCount: 1,
    });
  });

  it("does not see tickets of another tenant", async () => {
    const message = await runToolViaAgent(
      createGetTicketTool({ tickets: tickets() }),
      { ticketId: "T-1001" },
      toolContextFor({ ...TEST_IDENTITY, tenantId: "t2" }, TEST_REQUEST_ID),
    );
    expect(message.text).toBe("TICKET_NOT_FOUND");
  });

  it("returns a validation error to the model without calling the repository", async () => {
    const repo = tickets();
    const findById = vi.spyOn(repo, "findById");
    const message = await runToolViaAgent(createGetTicketTool({ tickets: repo }), {
      ticketId: "1001",
    });
    expect(findById).not.toHaveBeenCalled();
    expect(message.status).toBe("error");
    expect(message.tool_call_id).toBe("call_test");
  });
});
