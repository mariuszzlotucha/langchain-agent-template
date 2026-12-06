import { describe, expect, it } from "vitest";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { refundPolicyFrom } from "../../../src/config/refund-policy.js";
import {
  applyRefund,
  evaluateRefund,
  type RefundPolicy,
  requiresHumanApproval,
} from "../../../src/domain/refund.js";
import type { Refund, Ticket } from "../../../src/domain/ticket.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };

const ticket = (id: string): Ticket => {
  const found = seedTickets("t1").find((t) => t.id === id);
  if (!found) throw new Error(`${id} missing`);
  return found;
};

const refund = (id: string, amountMinor: number): Refund => ({
  id,
  amountMinor,
  reason: "Uszkodzony towar",
  approvedBy: "auto",
  createdAt: new Date("2026-11-05T12:00:00.000Z"),
});

describe("evaluateRefund", () => {
  it("accepts an amount equal to the remaining amount", () => {
    expect(evaluateRefund(ticket("T-1001"), 25000, POLICY)).toEqual({ ok: true });
    expect(evaluateRefund(ticket("T-1003"), 40000, POLICY)).toEqual({ ok: true });
  });

  it("rejects 1 above the remaining amount with EXCEEDS_REMAINING", () => {
    expect(evaluateRefund(ticket("T-1001"), 25001, POLICY)).toEqual({
      ok: false,
      reason: "EXCEEDS_REMAINING",
    });
    expect(evaluateRefund(ticket("T-1003"), 40001, POLICY)).toEqual({
      ok: false,
      reason: "EXCEEDS_REMAINING",
    });
  });

  it("rejects a closed or resolved ticket with TICKET_NOT_REFUNDABLE", () => {
    expect(evaluateRefund(ticket("T-1002"), 100, POLICY)).toEqual({
      ok: false,
      reason: "TICKET_NOT_REFUNDABLE",
    });
    expect(evaluateRefund({ ...ticket("T-1001"), status: "resolved" }, 100, POLICY)).toEqual({
      ok: false,
      reason: "TICKET_NOT_REFUNDABLE",
    });
  });

  it("accepts a pending ticket", () => {
    expect(evaluateRefund(ticket("T-1003"), 100, POLICY)).toEqual({ ok: true });
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects %s with INVALID_AMOUNT", (amount) => {
    expect(evaluateRefund(ticket("T-1001"), amount, POLICY)).toEqual({
      ok: false,
      reason: "INVALID_AMOUNT",
    });
  });

  it("rejects 1 above maxAmountMinor with EXCEEDS_MAX_AMOUNT and accepts the max itself", () => {
    const policy = { autoApproveLimitMinor: 1000, maxAmountMinor: 20000 };
    expect(evaluateRefund(ticket("T-1001"), 20000, policy)).toEqual({ ok: true });
    expect(evaluateRefund(ticket("T-1001"), 20001, policy)).toEqual({
      ok: false,
      reason: "EXCEEDS_MAX_AMOUNT",
    });
  });
});

describe("requiresHumanApproval", () => {
  it("does not require approval for an amount equal to the limit", () => {
    expect(requiresHumanApproval(10000, POLICY)).toBe(false);
  });

  it("requires approval for 1 above the limit", () => {
    expect(requiresHumanApproval(10001, POLICY)).toBe(true);
  });
});

describe("applyRefund", () => {
  it("appends the refund to a new ticket and leaves the original unchanged", () => {
    const original = ticket("T-1003");

    const updated = applyRefund(original, refund("call_1", 5000));

    expect(updated.refunds.map((r) => r.id)).toEqual(["R-1", "call_1"]);
    expect(original.refunds.map((r) => r.id)).toEqual(["R-1"]);
    expect(updated).not.toBe(original);
  });
});

describe("refundPolicyFrom", () => {
  it("reads both limits from env", () => {
    expect(
      refundPolicyFrom({ REFUND_AUTO_APPROVE_LIMIT_MINOR: 5000, REFUND_MAX_AMOUNT_MINOR: 50000 }),
    ).toEqual({ autoApproveLimitMinor: 5000, maxAmountMinor: 50000 });
  });
});
