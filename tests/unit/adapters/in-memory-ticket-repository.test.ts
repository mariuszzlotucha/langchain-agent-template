import { describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { remainingRefundableMinor } from "../../../src/domain/ticket.js";

const repo = () => new InMemoryTicketRepository(seedTickets("t1"));

describe("InMemoryTicketRepository", () => {
  it("finds a seeded ticket in its tenant", async () => {
    const ticket = await repo().findById("t1", "T-1001");
    expect(ticket).toMatchObject({ id: "T-1001", tenantId: "t1", status: "open" });
  });

  it("gives null for the same id in another tenant", async () => {
    expect(await repo().findById("t2", "T-1001")).toBeNull();
  });

  it("gives null for an unknown id", async () => {
    expect(await repo().findById("t1", "T-9999")).toBeNull();
  });

  it("returns a copy, so changing it does not change the stored ticket", async () => {
    const tickets = repo();
    const first = await tickets.findById("t1", "T-1003");
    if (!first) throw new Error("T-1003 missing");
    first.status = "closed";
    (first.refunds as unknown[]).length = 0;
    first.createdAt.setFullYear(2000);
    const second = await tickets.findById("t1", "T-1003");
    expect(second?.status).toBe("pending");
    expect(second?.refunds).toHaveLength(1);
    expect(second?.createdAt.getFullYear()).not.toBe(2000);
  });
});

describe("seedTickets", () => {
  it("seeds T-1001, T-1002 and T-1003 for the tenant", () => {
    const tickets = seedTickets("t1");
    expect(tickets.map((t) => [t.id, t.tenantId, t.status, t.orderTotalMinor])).toEqual([
      ["T-1001", "t1", "open", 25000],
      ["T-1002", "t1", "closed", 9900],
      ["T-1003", "t1", "pending", 50000],
    ]);
    expect(tickets[0]?.refunds).toEqual([]);
    expect(tickets[2]?.refunds.map((r) => [r.id, r.amountMinor])).toEqual([["R-1", 10000]]);
    expect(remainingRefundableMinor(tickets[2] as (typeof tickets)[number])).toBe(40000);
  });
});
