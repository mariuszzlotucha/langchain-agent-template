import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import type { RefundPolicy } from "../../../src/domain/refund.js";
import type { Refund, Ticket } from "../../../src/domain/ticket.js";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";
import type {
  RecordRefundResult,
  RefundAuditEntryBuilder,
  TicketRepository,
} from "../../../src/ports/ticket-repository.js";
import {
  createRefundWorkflow,
  type RefundRequest,
  type RefundWorkflowDeps,
} from "../../../src/workflows/refund.workflow.js";
import { FixedClock } from "../../fakes/fixed-clock.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
/** Fast retries: no jitter (up to 1 s by default) and no console warning. */
const FAST_RETRY = { maxAttempts: 2, initialInterval: 1, jitter: false, logWarning: false };
const NOW = new Date("2026-12-06T10:00:00.000Z");

/**
 * In-memory tickets that count `recordRefund` calls. With `readers`, each `findById` reads and then
 * waits until that many reads are done, so concurrent runs all read before any of them writes.
 */
class CountingTickets implements TicketRepository {
  readonly inner: InMemoryTicketRepository;
  recordRefundCalls = 0;
  findByIdFailures = 0;
  #reads = 0;
  #waiting: Array<() => void> = [];

  /** `audit` gets the `refund.executed` entry of a new refund, as `ports.audit` in the core. */
  constructor(
    audit: AuditLog,
    private readonly readers = 0,
  ) {
    this.inner = new InMemoryTicketRepository(seedTickets("t1"), audit);
  }

  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    if (this.findByIdFailures > 0) {
      this.findByIdFailures -= 1;
      throw new Error("connection reset");
    }
    const ticket = await this.inner.findById(tenantId, ticketId);
    if (this.readers > 0) {
      this.#reads += 1;
      if (this.#reads < this.readers) {
        await new Promise<void>((resolve) => this.#waiting.push(resolve));
      } else {
        for (const resolve of this.#waiting.splice(0)) resolve();
      }
    }
    return ticket;
  }

  async recordRefund(
    tenantId: string,
    ticketId: string,
    refund: Refund,
    policy: RefundPolicy,
    audit?: RefundAuditEntryBuilder,
  ): Promise<RecordRefundResult> {
    this.recordRefundCalls += 1;
    return this.inner.recordRefund(tenantId, ticketId, refund, policy, audit);
  }
}

/**
 * `append` throws `failures` times (`Infinity`: always), the rest go to `recorded`. `failures`
 * can be set between runs.
 */
class FlakyAuditLog implements AuditLog {
  readonly recorded = new InMemoryAuditLog();
  appendCalls = 0;

  constructor(public failures = 1) {}

  async append(entry: AuditEntry): Promise<void> {
    this.appendCalls += 1;
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("audit write failed");
    }
    await this.recorded.append(entry);
  }

  list(tenantId: string, subjectId: string): Promise<AuditEntry[]> {
    return this.recorded.list(tenantId, subjectId);
  }
}

function setup(
  overrides: Partial<RefundWorkflowDeps> & { tickets?: CountingTickets; readers?: number } = {},
) {
  const { readers, ...deps } = overrides;
  const audit = deps.audit ?? new InMemoryAuditLog();
  const tickets = deps.tickets ?? new CountingTickets(audit, readers);
  const onAuditError = vi.fn();
  const wf = createRefundWorkflow({
    tickets,
    audit,
    clock: new FixedClock(NOW),
    policy: POLICY,
    retry: FAST_RETRY,
    onAuditError,
    ...deps,
  });
  return { wf, tickets, audit, onAuditError };
}

function req(overrides: Partial<RefundRequest> = {}): RefundRequest {
  return {
    tenantId: "t1",
    ticketId: "T-1001",
    refundId: "call_1",
    amountMinor: 5000,
    reason: "Uszkodzony towar",
    approvedBy: "auto",
    actorIdHash: "h_0123456789abcdef0123456789abcdef",
    ...overrides,
  };
}

describe("refund workflow", () => {
  it("is named refund_workflow", () => {
    expect(setup().wf.name).toBe("refund_workflow");
  });

  it("executes and audits", async () => {
    const { wf, tickets, audit } = setup();
    expect(await wf.invoke(req({ amountMinor: 5000 }))).toEqual({
      status: "executed",
      ticketId: "T-1001",
      refundId: "call_1",
      remainingMinor: 20000,
      replay: false,
    });
    const ticket = await tickets.findById("t1", "T-1001");
    expect(ticket?.refunds).toEqual([
      {
        id: "call_1",
        amountMinor: 5000,
        reason: "Uszkodzony towar",
        approvedBy: "auto",
        createdAt: NOW,
      },
    ]);
    expect(await audit.list("t1", "T-1001")).toEqual([
      {
        type: "refund.executed",
        tenantId: "t1",
        actorUserIdHash: "h_0123456789abcdef0123456789abcdef",
        subjectId: "T-1001",
        details: {
          refundId: "call_1",
          ticketId: "T-1001",
          amountMinor: 5000,
          approvedBy: "auto",
          reason: "Uszkodzony towar",
          remainingMinor: 20000,
          replay: false,
        },
        at: NOW,
      },
    ]);
  });

  it("rejects a closed ticket without writing", async () => {
    const { wf, tickets, audit } = setup();
    expect(await wf.invoke(req({ ticketId: "T-1002" }))).toEqual({
      status: "rejected",
      reason: "TICKET_NOT_REFUNDABLE",
    });
    expect(tickets.recordRefundCalls).toBe(0);
    expect((await audit.list("t1", "T-1002")).map((e) => [e.type, e.details])).toEqual([
      [
        "refund.rejected",
        {
          refundId: "call_1",
          ticketId: "T-1002",
          amountMinor: 5000,
          reason: "TICKET_NOT_REFUNDABLE",
        },
      ],
    ]);
  });

  it("reports TICKET_NOT_FOUND", async () => {
    const { wf, tickets } = setup();
    expect(await wf.invoke(req({ ticketId: "T-9999" }))).toEqual({
      status: "rejected",
      reason: "TICKET_NOT_FOUND",
    });
    expect(tickets.recordRefundCalls).toBe(0);
  });

  it("does not see tickets of another tenant", async () => {
    const { wf } = setup();
    expect(await wf.invoke(req({ tenantId: "t2" }))).toEqual({
      status: "rejected",
      reason: "TICKET_NOT_FOUND",
    });
  });

  it("is idempotent per refundId", async () => {
    const { wf, tickets } = setup();
    await wf.invoke(req());
    await wf.invoke(req());
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
  });

  it("retries load_ticket on a transient error", async () => {
    const audit = new InMemoryAuditLog();
    const tickets = new CountingTickets(audit);
    tickets.findByIdFailures = 1;
    const { wf } = setup({ tickets, audit });
    expect(await wf.invoke(req())).toMatchObject({ status: "executed", remainingMinor: 20000 });
  });

  // F1: a new refund and its `refund.executed` entry are one write: a failed entry records nothing,
  // so the error the tool reports ("not executed") is true, and a rerun records it once.
  it("records nothing when the entry of a new refund fails, and records once on a rerun", async () => {
    const audit = new FlakyAuditLog(1);
    const { wf, tickets } = setup({ audit });

    await expect(wf.invoke(req({ amountMinor: 5000 }))).rejects.toThrow("audit write failed");
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toEqual([]);
    expect(await audit.recorded.list("t1", "T-1001")).toEqual([]);

    expect(await wf.invoke(req({ amountMinor: 5000 }))).toMatchObject({
      status: "executed",
      replay: false,
    });
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
    expect((await audit.recorded.list("t1", "T-1001")).map((e) => e.type)).toEqual([
      "refund.executed",
    ]);
  });

  it("retries audit_refund of a replay without executing the refund twice", async () => {
    const audit = new FlakyAuditLog(0);
    const { wf, tickets, onAuditError } = setup({ audit });
    await wf.invoke(req({ amountMinor: 5000 }));
    audit.failures = 1;

    expect(await wf.invoke(req({ amountMinor: 5000 }))).toMatchObject({
      status: "executed",
      replay: true,
    });
    expect(tickets.recordRefundCalls).toBe(1);
    expect(onAuditError).not.toHaveBeenCalled();
    expect(
      (await audit.recorded.list("t1", "T-1001")).map((e) => [e.type, e.details.replay]),
    ).toEqual([
      ["refund.executed", false],
      ["refund.executed", true],
    ]);
  });

  it("stays executed when the audit of a replay always fails, without a second refund", async () => {
    const audit = new FlakyAuditLog(0);
    const { wf, tickets, onAuditError } = setup({ audit });
    await wf.invoke(req({ amountMinor: 5000 }));
    audit.failures = Number.POSITIVE_INFINITY;

    expect(await wf.invoke(req({ amountMinor: 5000 }))).toEqual({
      status: "executed",
      ticketId: "T-1001",
      refundId: "call_1",
      remainingMinor: 20000,
      replay: true,
    });
    expect(onAuditError).toHaveBeenCalledTimes(1);
    expect(onAuditError).toHaveBeenCalledWith(expect.any(Error), {
      tenantId: "t1",
      ticketId: "T-1001",
      refundId: "call_1",
    });
    expect(tickets.recordRefundCalls).toBe(1);
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
    // The audit was tried with its retries (FAST_RETRY: 2 attempts), after the first entry.
    expect(audit.appendCalls).toBe(3);
  });

  it("rejects the same refundId with another amount as REFUND_ID_CONFLICT", async () => {
    const { wf, tickets, audit } = setup();
    await wf.invoke(req({ amountMinor: 5000 }));

    expect(await wf.invoke(req({ amountMinor: 6000 }))).toEqual({
      status: "rejected",
      reason: "REFUND_ID_CONFLICT",
    });
    expect(tickets.recordRefundCalls).toBe(1);
    expect((await tickets.findById("t1", "T-1001"))?.refunds.map((r) => r.amountMinor)).toEqual([
      5000,
    ]);
    expect((await audit.list("t1", "T-1001")).map((e) => [e.type, e.details.reason])).toEqual([
      ["refund.executed", "Uszkodzony towar"],
      ["refund.rejected", "REFUND_ID_CONFLICT"],
    ]);
  });

  it("[RF19] returns the recorded refund on a replay after a full refund", async () => {
    const { wf, tickets, audit } = setup();
    const first = await wf.invoke(req({ amountMinor: 25000 }));
    const second = await wf.invoke(req({ amountMinor: 25000 }));
    expect(first).toEqual({
      status: "executed",
      ticketId: "T-1001",
      refundId: "call_1",
      remainingMinor: 0,
      replay: false,
    });
    expect(second).toEqual({
      status: "executed",
      ticketId: "T-1001",
      refundId: "call_1",
      remainingMinor: 0,
      replay: true,
    });
    expect((await tickets.findById("t1", "T-1001"))?.refunds).toHaveLength(1);
    expect(tickets.recordRefundCalls).toBe(1);
    const entries = await audit.list("t1", "T-1001");
    expect(entries.map((e) => [e.type, e.details.replay])).toEqual([
      ["refund.executed", false],
      ["refund.executed", true],
    ]);
  });

  it("[RF20] lets only one of two concurrent refunds through", async () => {
    // Both reads finish before either write, so both runs pass evaluateRefund against 25000.
    const { wf, tickets, audit } = setup({ readers: 2 });
    const outcomes = await Promise.all([
      wf.invoke(req({ refundId: "call_a", amountMinor: 15000 })),
      wf.invoke(req({ refundId: "call_b", amountMinor: 15000 })),
    ]);
    expect(outcomes.map((o) => o.status).sort()).toEqual(["executed", "rejected"]);
    expect(outcomes.find((o) => o.status === "rejected")).toEqual({
      status: "rejected",
      reason: "EXCEEDS_REMAINING",
    });
    expect(tickets.recordRefundCalls).toBe(2);
    const refunds = (await tickets.findById("t1", "T-1001"))?.refunds ?? [];
    expect(refunds.reduce((sum, refund) => sum + refund.amountMinor, 0)).toBe(15000);
    const types = (await audit.list("t1", "T-1001")).map((e) => e.type).sort();
    expect(types).toEqual(["refund.executed", "refund.rejected"]);
  });
});
