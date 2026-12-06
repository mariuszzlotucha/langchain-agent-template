import { describe, expect, it } from "vitest";
import type { RefundPolicy } from "../../../src/domain/refund.js";
import { type Refund, remainingRefundableMinor, type Ticket } from "../../../src/domain/ticket.js";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";
import type { TicketRepository } from "../../../src/ports/ticket-repository.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };

const refund = (id: string, amountMinor: number): Refund => ({
  id,
  amountMinor,
  reason: "Uszkodzony towar",
  approvedBy: "human",
  createdAt: new Date("2026-11-05T12:00:00.000Z"),
});

/** The `refund.executed` entry the workflow builds, with the remaining amount after the refund. */
const executedEntry =
  (refundId: string) =>
  (recorded: Ticket): AuditEntry => ({
    type: "refund.executed",
    tenantId: recorded.tenantId,
    actorUserIdHash: "h_0123456789abcdef0123456789abcdef",
    subjectId: recorded.id,
    details: { refundId, remainingMinor: remainingRefundableMinor(recorded), replay: false },
    at: new Date("2026-11-05T12:00:00.000Z"),
  });

/** A repository and the audit log it writes the entry of a new refund to. */
export interface TicketRepositoryFixture {
  tickets: TicketRepository;
  audit: AuditLog;
}

/**
 * Cases every `TicketRepository` adapter must pass: in memory and Postgres. `fixture` gives a
 * repository holding `seedTickets("t1")` and nothing else, with an empty audit log.
 */
export function describeTicketRepositoryContract(
  name: string,
  fixture: () => Promise<TicketRepositoryFixture>,
): void {
  const factory = async () => (await fixture()).tickets;
  describe(`TicketRepository contract: ${name}`, () => {
    it("reads a seeded ticket with its refunds", async () => {
      const tickets = await factory();

      const ticket = await tickets.findById("t1", "T-1003");

      expect(ticket).toMatchObject({
        id: "T-1003",
        tenantId: "t1",
        status: "pending",
        orderTotalMinor: 50000,
      });
      expect(ticket?.refunds).toEqual([
        {
          id: "R-1",
          amountMinor: 10000,
          reason: "Brakujący produkt w paczce",
          approvedBy: "auto",
          createdAt: new Date("2026-11-02T10:00:00.000Z"),
        },
      ]);
    });

    it("gives null for the same id in another tenant", async () => {
      const tickets = await factory();
      expect(await tickets.findById("t2", "T-1001")).toBeNull();
    });

    it("records a refund of the whole remaining amount", async () => {
      const tickets = await factory();

      const result = await tickets.recordRefund("t1", "T-1001", refund("call_1", 25000), POLICY);

      expect(result).toMatchObject({ status: "recorded", alreadyRecorded: false });
      if (result.status !== "recorded") throw new Error("not recorded");
      expect(result.ticket.refunds.map((r) => [r.id, r.amountMinor])).toEqual([["call_1", 25000]]);
      const stored = await tickets.findById("t1", "T-1001");
      expect(stored?.refunds).toEqual([refund("call_1", 25000)]);
    });

    it("gives alreadyRecorded for the same refund id and keeps one refund", async () => {
      const tickets = await factory();
      await tickets.recordRefund("t1", "T-1001", refund("call_1", 25000), POLICY);

      const retry = await tickets.recordRefund("t1", "T-1001", refund("call_1", 25000), POLICY);

      expect(retry).toMatchObject({ status: "recorded", alreadyRecorded: true });
      expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
    });

    it("rejects another refund id above the remaining amount with EXCEEDS_REMAINING", async () => {
      const tickets = await factory();
      await tickets.recordRefund("t1", "T-1001", refund("call_1", 25000), POLICY);

      const result = await tickets.recordRefund("t1", "T-1001", refund("call_2", 1), POLICY);

      expect(result).toEqual({ status: "rejected", reason: "EXCEEDS_REMAINING" });
      expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
    });

    it("rejects a refund on a closed ticket with TICKET_NOT_REFUNDABLE", async () => {
      const tickets = await factory();

      const result = await tickets.recordRefund("t1", "T-1002", refund("call_1", 100), POLICY);

      expect(result).toEqual({ status: "rejected", reason: "TICKET_NOT_REFUNDABLE" });
      expect((await tickets.findById("t1", "T-1002"))?.refunds).toEqual([]);
    });

    it("gives not_found for an unknown ticket and for another tenant", async () => {
      const tickets = await factory();

      expect(await tickets.recordRefund("t1", "T-9999", refund("call_1", 100), POLICY)).toEqual({
        status: "not_found",
      });
      expect(await tickets.recordRefund("t2", "T-1001", refund("call_1", 100), POLICY)).toEqual({
        status: "not_found",
      });
    });

    it("rejects the same refund id with another amount as REFUND_ID_CONFLICT", async () => {
      const tickets = await factory();
      await tickets.recordRefund("t1", "T-1001", refund("call_1", 5000), POLICY);

      const result = await tickets.recordRefund("t1", "T-1001", refund("call_1", 6000), POLICY);

      expect(result).toEqual({ status: "rejected", reason: "REFUND_ID_CONFLICT" });
      expect((await tickets.findById("t1", "T-1001"))?.refunds).toEqual([refund("call_1", 5000)]);
    });

    it("writes exactly one entry with a new refund, none for a retry or a rejection", async () => {
      const { tickets, audit } = await fixture();

      await tickets.recordRefund(
        "t1",
        "T-1001",
        refund("call_1", 5000),
        POLICY,
        executedEntry("call_1"),
      );
      await tickets.recordRefund(
        "t1",
        "T-1001",
        refund("call_1", 5000),
        POLICY,
        executedEntry("call_1"),
      );
      await tickets.recordRefund(
        "t1",
        "T-1001",
        refund("call_2", 99999),
        POLICY,
        executedEntry("call_2"),
      );

      expect(await audit.list("t1", "T-1001")).toEqual([
        {
          type: "refund.executed",
          tenantId: "t1",
          actorUserIdHash: "h_0123456789abcdef0123456789abcdef",
          subjectId: "T-1001",
          details: { refundId: "call_1", remainingMinor: 20000, replay: false },
          at: new Date("2026-11-05T12:00:00.000Z"),
        },
      ]);
    });

    it("writes one entry per refund for two concurrent refunds that both fit", async () => {
      const { tickets, audit } = await fixture();

      await Promise.all([
        tickets.recordRefund(
          "t1",
          "T-1001",
          refund("call_a", 5000),
          POLICY,
          executedEntry("call_a"),
        ),
        tickets.recordRefund(
          "t1",
          "T-1001",
          refund("call_b", 5000),
          POLICY,
          executedEntry("call_b"),
        ),
      ]);

      const entries = await audit.list("t1", "T-1001");
      expect(entries.map((entry) => entry.details.refundId).sort()).toEqual(["call_a", "call_b"]);
      expect(entries.map((entry) => entry.details.remainingMinor).sort()).toEqual([15000, 20000]);
    });

    // RF20: the rules are decided inside the critical section, so the second refund sees the first.
    it("records one of two concurrent refunds of 15000 and rejects the other", async () => {
      const tickets = await factory();

      const results = await Promise.all([
        tickets.recordRefund("t1", "T-1001", refund("call_a", 15000), POLICY),
        tickets.recordRefund("t1", "T-1001", refund("call_b", 15000), POLICY),
      ]);

      expect(results.filter((r) => r.status === "recorded")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toEqual([
        { status: "rejected", reason: "EXCEEDS_REMAINING" },
      ]);
      const stored = await tickets.findById("t1", "T-1001");
      expect(stored?.refunds.reduce((sum, r) => sum + r.amountMinor, 0)).toBe(15000);
    });
  });
}
