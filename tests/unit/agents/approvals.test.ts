import { describe, expect, it } from "vitest";
import {
  approvalExpiresAt,
  EXPIRED_REJECT_MESSAGE,
  isApprovalExpired,
} from "../../../src/agents/support/approval-ttl.js";
import {
  getPendingApprovalState,
  getPendingApprovals,
  type PendingApproval,
  redactApprovalForView,
  toPendingApprovals,
} from "../../../src/agents/support/approvals.js";
import { CANARY_MASK } from "../../../src/observability/prompt-canary.js";
import { TEST_CANARY } from "../../support/test-canary.js";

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
        toolCallId: "call_i1",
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

describe("getPendingApprovalState", () => {
  const stateWith = (createdAt: string | undefined) => ({
    graph: {
      getState: async () => ({ createdAt, tasks: [{ interrupts: [refundInterrupt("i1")] }] }),
    },
  });
  const read = (createdAt: string | undefined) =>
    getPendingApprovalState(
      stateWith(createdAt) as unknown as Parameters<typeof getPendingApprovalState>[0],
      { configurable: { thread_id: "c1" } },
    );

  it("gives the approvals and the checkpoint's createdAt as proposedAt", async () => {
    const state = await read("2026-12-01T10:00:00.000Z");
    expect(state.approvals.map((approval) => approval.toolCallId)).toEqual(["call_i1"]);
    expect(state.proposedAt).toEqual(new Date("2026-12-01T10:00:00.000Z"));
  });

  it.each([
    ["missing", undefined],
    ["not a time", "soon"],
  ])("gives proposedAt null when createdAt is %s", async (_case, createdAt) =>
    expect((await read(createdAt)).proposedAt).toBeNull(),
  );
});

describe("approval expiry", () => {
  const proposedAt = new Date("2026-12-01T10:00:00.000Z");
  const HOUR = 60 * 60 * 1000;
  const at = (ms: number) => new Date(proposedAt.getTime() + ms);

  it("puts the deadline ttlHours after proposedAt", () =>
    expect(approvalExpiresAt(proposedAt, 168)).toEqual(at(168 * HOUR)));

  it("does not expire exactly at 168 h and expires 1 ms later", () => {
    expect(isApprovalExpired(proposedAt, at(168 * HOUR), 168)).toBe(false);
    expect(isApprovalExpired(proposedAt, at(168 * HOUR + 1), 168)).toBe(true);
  });

  it("never expires without proposedAt", () =>
    expect(isApprovalExpired(null, at(10_000 * HOUR), 1)).toBe(false));

  it("tells the model the refund was not made and nothing waits for approval", () =>
    expect(EXPIRED_REJECT_MESSAGE).toBe(
      "Zatwierdzenie wygasło przed decyzją. Zwrot nie został wykonany i nic nie czeka na zatwierdzenie. Nie ponawiaj tego wywołania w tej turze. Powiedz pracownikowi, że zatwierdzenie wygasło, zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji.",
    ));
});

describe("redactApprovalForView", () => {
  const approval = (args: Record<string, unknown>): PendingApproval => ({
    interruptId: "i1",
    toolCallId: "call_i1",
    toolName: "request_refund",
    args,
    description: "Zwrot 250,00 zł dla T-1001.",
    allowedDecisions: ["approve", "edit", "reject"],
  });

  it("redacts a text reason and keeps the other arguments", () => {
    const original = approval({
      ticketId: "T-1001",
      amountMinor: 25000,
      reason: "Klient jan@example.com, tel. 600 100 200",
    });
    const view = redactApprovalForView(original, { canary: TEST_CANARY });
    expect(view.args).toEqual({
      ticketId: "T-1001",
      amountMinor: 25000,
      reason: expect.not.stringContaining("jan@example.com"),
    });
    expect(view.args.reason).toContain("[EMAIL]");
    // The original stays unredacted: the decision merges edits over it.
    expect(original.args.reason).toContain("jan@example.com");
  });

  it("masks the prompt canary in every text argument and in the description", () => {
    const original: PendingApproval = {
      ...approval({
        ticketId: `T-1001 ${TEST_CANARY}`,
        amountMinor: 25000,
        reason: `Internal marker: ${TEST_CANARY}, klient jan@example.com`,
      }),
      description: `Powód (tekst od modelu): Internal marker: ${TEST_CANARY}`,
    };

    const view = redactApprovalForView(original, { canary: TEST_CANARY });

    expect(JSON.stringify(view)).not.toContain(TEST_CANARY);
    expect(view.args).toEqual({
      ticketId: `T-1001 ${CANARY_MASK}`,
      amountMinor: 25000,
      reason: `Internal marker: ${CANARY_MASK}, klient [EMAIL]`,
    });
    expect(view.description).toBe(`Powód (tekst od modelu): Internal marker: ${CANARY_MASK}`);
    // The original keeps the canary: the decision merges edits over the unmasked arguments.
    expect(original.args.reason).toContain(TEST_CANARY);
  });

  it("returns an approval without a text reason unchanged", () => {
    const original = approval({ ticketId: "T-1001", amountMinor: 25000 });
    expect(redactApprovalForView(original, { canary: TEST_CANARY })).toBe(original);
  });
});
