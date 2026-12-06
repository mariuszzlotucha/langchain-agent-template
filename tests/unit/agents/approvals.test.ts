import { describe, expect, it } from "vitest";
import { getPendingApprovals, toPendingApprovals } from "../../../src/agents/support/approvals.js";

const refundInterrupt = (id: string) => ({
  id,
  value: {
    type: "tool_approval",
    tool_call_id: `call_${id}`,
    name: "request_refund",
    args: { ticketId: "T-1001", amountMinor: 25000, reason: "Uszkodzony towar" },
    description: "Zwrot 250,00 zł dla T-1001.",
  },
});

describe("toPendingApprovals", () => {
  it("reads per_call tool approvals with decisions from APPROVAL_POLICY", () =>
    expect(toPendingApprovals([refundInterrupt("i1")])).toEqual([
      {
        interruptId: "i1",
        toolName: "request_refund",
        args: { ticketId: "T-1001", amountMinor: 25000, reason: "Uszkodzony towar" },
        description: "Zwrot 250,00 zł dla T-1001.",
        allowedDecisions: ["approve", "edit", "reject"],
      },
    ]));

  it("gives only reject for a tool outside the policy", () => {
    const [approval] = toPendingApprovals([
      {
        id: "i1",
        value: { type: "tool_approval", tool_call_id: "c", name: "x", args: {}, description: "" },
      },
    ]);
    expect(approval?.allowedDecisions).toEqual(["reject"]);
  });

  it("skips other interrupts and interrupts without an id", () =>
    expect(
      toPendingApprovals([
        { id: "e1", value: { type: "escalation" } },
        { value: refundInterrupt("x").value },
        { id: "b1", value: { actionRequests: [], reviewConfigs: [] } },
        refundInterrupt("i2"),
      ]).map((approval) => approval.interruptId),
    ).toEqual(["i2"]));
});

describe("getPendingApprovals", () => {
  it("reads the interrupts of every task of the checkpoint", async () => {
    const configs: unknown[] = [];
    const agent = {
      graph: {
        getState: async (config: unknown) => {
          configs.push(config);
          return { tasks: [{ interrupts: [refundInterrupt("i1")] }, { interrupts: [] }] };
        },
      },
    };
    const approvals = await getPendingApprovals(
      agent as unknown as Parameters<typeof getPendingApprovals>[0],
      { configurable: { thread_id: "c1" } },
    );
    expect(approvals.map((approval) => approval.interruptId)).toEqual(["i1"]);
    expect(configs).toEqual([{ configurable: { thread_id: "c1" } }]);
  });
});
