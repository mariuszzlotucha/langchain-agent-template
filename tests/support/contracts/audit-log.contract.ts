import { describe, expect, it } from "vitest";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";

const INTERRUPT_ID = "0123456789abcdef0123456789abcdef";

function entry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    type: "triage.escalated",
    tenantId: "t1",
    actorUserIdHash: "h_lead",
    subjectId: "T-1",
    details: { interruptId: INTERRUPT_ID, assignee: "a1" },
    at: new Date("2026-12-06T10:00:00.000Z"),
    ...overrides,
  };
}

function refundExecuted(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return entry({
    type: "refund.executed",
    subjectId: "T-1001",
    details: { refundId: "call_1", amountMinor: 5000, approvedBy: "auto" },
    ...overrides,
  });
}

/**
 * Cases every `AuditLog` adapter must pass: `InMemoryAuditLog` and `PgAuditLog`. The factory gives
 * a log without entries.
 */
export function describeAuditLogContract(name: string, factory: () => Promise<AuditLog>): void {
  describe(`AuditLog contract: ${name}`, () => {
    it("lists an appended entry with the same fields", async () => {
      const log = await factory();
      await log.append(entry());

      expect(await log.list("t1", "T-1")).toEqual([entry()]);
    });

    it("gives back `at` as the same instant", async () => {
      const log = await factory();
      const at = new Date("2026-12-06T10:00:00.123Z");
      await log.append(entry({ at }));

      const [stored] = await log.list("t1", "T-1");
      expect(stored?.at).toBeInstanceOf(Date);
      expect(stored?.at.getTime()).toBe(at.getTime());
    });

    it("keeps nested JSON details unchanged", async () => {
      const log = await factory();
      const details = { amountMinor: 5000, replay: true, args: { ticketId: "T-1001" } };
      await log.append(refundExecuted({ details }));

      const [stored] = await log.list("t1", "T-1001");
      expect(stored?.details).toEqual({
        amountMinor: 5000,
        replay: true,
        args: { ticketId: "T-1001" },
      });
    });

    it("gives an empty list for a subject without entries", async () => {
      const log = await factory();
      await log.append(entry());

      expect(await log.list("t1", "T-2")).toEqual([]);
    });

    it("does not show an entry to another tenant", async () => {
      const log = await factory();
      await log.append(entry());

      expect(await log.list("t2", "T-1")).toEqual([]);
    });

    it("keeps insertion order", async () => {
      const log = await factory();
      await log.append(entry({ type: "triage.first", at: new Date("2026-12-06T10:00:02.000Z") }));
      await log.append(entry({ type: "triage.second", at: new Date("2026-12-06T10:00:01.000Z") }));

      expect((await log.list("t1", "T-1")).map((e) => e.type)).toEqual([
        "triage.first",
        "triage.second",
      ]);
    });

    it("keeps one triage.escalated per interruptId", async () => {
      const log = await factory();
      await log.append(entry());
      await log.append(entry({ details: { interruptId: INTERRUPT_ID, assignee: "a2" } }));

      expect(await log.list("t1", "T-1")).toEqual([entry()]);
    });

    it("keeps triage.escalated of another interrupt or another tenant", async () => {
      const log = await factory();
      await log.append(entry());
      await log.append(entry({ details: { interruptId: "f".repeat(32), assignee: "a1" } }));
      await log.append(entry({ tenantId: "t2" }));

      expect(await log.list("t1", "T-1")).toHaveLength(2);
      expect(await log.list("t2", "T-1")).toHaveLength(1);
    });

    it("keeps both refund.executed entries with the same refundId", async () => {
      const log = await factory();
      await log.append(refundExecuted());
      await log.append(
        refundExecuted({
          details: { refundId: "call_1", amountMinor: 5000, approvedBy: "auto", replay: true },
        }),
      );

      expect((await log.list("t1", "T-1001")).map((e) => e.details.replay ?? false)).toEqual([
        false,
        true,
      ]);
    });
  });
}
