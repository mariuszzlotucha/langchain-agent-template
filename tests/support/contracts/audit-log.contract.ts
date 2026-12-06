import { describe, expect, it } from "vitest";
import type { AuditEntry, AuditLog } from "../../../src/ports/audit-log.js";

function entry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    type: "triage.escalated",
    tenantId: "t1",
    actorUserIdHash: "h_lead",
    subjectId: "T-1",
    details: { assignee: "a1" },
    at: new Date("2026-12-06T10:00:00.000Z"),
    ...overrides,
  };
}

/** Cases every `AuditLog` adapter must pass: in memory now, Postgres in S-06. */
export function describeAuditLogContract(name: string, factory: () => Promise<AuditLog>): void {
  describe(`AuditLog contract: ${name}`, () => {
    it("lists an appended entry", async () => {
      const log = await factory();
      await log.append(entry());

      expect(await log.list("t1", "T-1")).toEqual([entry()]);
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
  });
}
