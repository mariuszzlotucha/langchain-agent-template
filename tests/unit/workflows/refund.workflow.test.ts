import { describe, expect, it } from "vitest";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import type { RefundPolicy } from "../../../src/domain/refund.js";
import type { Refund, Ticket } from "../../../src/domain/ticket.js";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";
import type { RecordRefundResult, TicketRepository } from "../../../src/ports/ticket-repository.js";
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
  readonly inner = new InMemoryTicketRepository(seedTickets("t1"));
  recordRefundCalls = 0;
  findByIdFailures = 0;
  #reads = 0;
  #waiting: Array<() => void> = [];

  constructor(private readonly readers = 0) {}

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
  ): Promise<RecordRefundResult> {
    this.recordRefundCalls += 1;
    return this.inner.recordRefund(tenantId, ticketId, refund, policy);
  }
}

/** The first `append` throws, the rest go to `recorded`. */
class FlakyAuditLog implements AuditLog {
  readonly recorded = new InMemoryAuditLog();
  #failed = false;

  async append(entry: AuditEntry): Promise<void> {
    if (!this.#failed) {
      this.#failed = true;
      throw new Error("audit write failed");
    }
    await this.recorded.append(entry);
  }

  list(tenantId: string, subjectId: string): Promise<AuditEntry[]> {
    return this.recorded.list(tenantId, subjectId);
  }
}

function setup(overrides: Partial<RefundWorkflowDeps> & { tickets?: CountingTickets } = {}) {
  const tickets = overrides.tickets ?? new CountingTickets();
  const audit = overrides.audit ?? new InMemoryAuditLog();
  const wf = createRefundWorkflow({
    tickets,
    audit,
    clock: new FixedClock(NOW),
    policy: POLICY,
    retry: FAST_RETRY,
    ...overrides,
  });
  return { wf, tickets, audit };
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
    const tickets = new CountingTickets();
    tickets.findByIdFailures = 1;
    const { wf } = setup({ tickets });
    expect(await wf.invoke(req())).toMatchObject({ status: "executed", remainingMinor: 20000 });
  });

  it("retries audit_refund without executing the refund twice", async () => {
    const audit = new FlakyAuditLog();
    const { wf, tickets } = setup({ audit });
    expect(await wf.invoke(req({ amountMinor: 5000 }))).toMatchObject({ status: "executed" });
    expect(tickets.recordRefundCalls).toBe(1);
    expect((await audit.recorded.list("t1", "T-1001")).map((e) => e.type)).toEqual([
      "refund.executed",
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
    const { wf, tickets, audit } = setup({ tickets: new CountingTickets(2) });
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
