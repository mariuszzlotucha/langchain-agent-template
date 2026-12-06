import { describe, expect, it } from "vitest";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { remainingRefundableMinor } from "../../../src/domain/ticket.js";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";
import { describeTicketRepositoryContract } from "../../support/contracts/ticket-repository.contract.js";

const repo = () => new InMemoryTicketRepository(seedTickets("t1"));

describeTicketRepositoryContract("InMemoryTicketRepository", async () => {
  const audit = new InMemoryAuditLog();
  return { tickets: new InMemoryTicketRepository(seedTickets("t1"), audit), audit };
});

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

  it("recordRefund returns a copy and keeps no reference to the caller's refund", async () => {
    const tickets = repo();
    const refund = {
      id: "call_1",
      amountMinor: 5000,
      reason: "Uszkodzony towar",
      approvedBy: "auto" as const,
      createdAt: new Date("2026-11-05T12:00:00.000Z"),
    };
    const result = await tickets.recordRefund("t1", "T-1001", refund, {
      autoApproveLimitMinor: 10000,
      maxAmountMinor: 100000,
    });
    if (result.status !== "recorded") throw new Error("not recorded");
    refund.amountMinor = 1;
    (result.ticket.refunds as unknown[]).length = 0;

    const stored = await tickets.findById("t1", "T-1001");
    expect(stored?.refunds.map((r) => r.amountMinor)).toEqual([5000]);
  });
});

describe("InMemoryTicketRepository with an audit log", () => {
  const POLICY = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
  const refund = {
    id: "call_1",
    amountMinor: 5000,
    reason: "Uszkodzony towar",
    approvedBy: "auto" as const,
    createdAt: new Date("2026-11-05T12:00:00.000Z"),
  };
  const entry = (): AuditEntry => ({
    type: "refund.executed",
    tenantId: "t1",
    actorUserIdHash: "h_0123456789abcdef0123456789abcdef",
    subjectId: "T-1001",
    details: { refundId: "call_1" },
    at: new Date("2026-11-05T12:00:00.000Z"),
  });

  it("records nothing when the audit append throws, and keeps working after it", async () => {
    let fail = true;
    const recorded = new InMemoryAuditLog();
    const audit: AuditLog = {
      append: async (e) => {
        if (fail) throw new Error("audit write failed");
        await recorded.append(e);
      },
      list: (tenantId, subjectId) => recorded.list(tenantId, subjectId),
    };
    const tickets = new InMemoryTicketRepository(seedTickets("t1"), audit);

    await expect(tickets.recordRefund("t1", "T-1001", refund, POLICY, entry)).rejects.toThrow(
      "audit write failed",
    );
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toEqual([]);

    fail = false;
    expect(await tickets.recordRefund("t1", "T-1001", refund, POLICY, entry)).toMatchObject({
      status: "recorded",
      alreadyRecorded: false,
    });
    expect(await recorded.list("t1", "T-1001")).toHaveLength(1);
  });

  it("throws and records nothing for an entry without an audit log", async () => {
    const tickets = repo();
    await expect(tickets.recordRefund("t1", "T-1001", refund, POLICY, entry)).rejects.toThrow(
      /no audit log/,
    );
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toEqual([]);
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
