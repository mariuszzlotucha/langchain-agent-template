import { describe, expect, it } from "vitest";
import { remainingRefundableMinor, type Ticket } from "../../../src/domain/ticket.js";

const base: Ticket = {
  id: "T-1",
  tenantId: "t1",
  subject: "Zamówienie",
  status: "open",
  orderTotalMinor: 25000,
  refunds: [],
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

const refund = (id: string, amountMinor: number) => ({
  id,
  amountMinor,
  reason: "Uszkodzony towar",
  approvedBy: "auto" as const,
  createdAt: new Date("2026-01-02T00:00:00Z"),
});

describe("remainingRefundableMinor", () => {
  it("gives the order total when there are no refunds", () => {
    expect(remainingRefundableMinor(base)).toBe(25000);
  });

  it("subtracts refunds already made", () => {
    const ticket: Ticket = { ...base, orderTotalMinor: 50000, refunds: [refund("R-1", 10000)] };
    expect(remainingRefundableMinor(ticket)).toBe(40000);
  });

  it("never goes below zero", () => {
    const ticket: Ticket = { ...base, orderTotalMinor: 5000, refunds: [refund("R-1", 6000)] };
    expect(remainingRefundableMinor(ticket)).toBe(0);
  });
});
