import { describe, expect, it } from "vitest";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { describeAuditLogContract } from "../../support/contracts/audit-log.contract.js";

describeAuditLogContract("InMemoryAuditLog", async () => new InMemoryAuditLog());

describe("InMemoryAuditLog", () => {
  it("keeps the entry when the caller changes its object later", async () => {
    const log = new InMemoryAuditLog();
    const details = { assignee: "a1" };
    await log.append({
      type: "triage.escalated",
      tenantId: "t1",
      actorUserIdHash: "h_lead",
      subjectId: "T-1",
      details,
      at: new Date(0),
    });
    details.assignee = "changed";

    expect((await log.list("t1", "T-1"))[0]?.details).toEqual({ assignee: "a1" });
  });
});
