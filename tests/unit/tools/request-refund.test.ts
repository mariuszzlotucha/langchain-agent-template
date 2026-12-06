import { createHash } from "node:crypto";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { createAgent, createMiddleware } from "langchain";
import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../../src/adapters/seed-tickets.js";
import { ROLES } from "../../../src/domain/identity.js";
import type { RefundPolicy } from "../../../src/domain/refund.js";
import { createRequestRefundTool, refundIdFor } from "../../../src/tools/request-refund.tool.js";
import {
  type ToolContext,
  ToolContextSchema,
  toolContextFor,
} from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { createRefundWorkflow } from "../../../src/workflows/refund.workflow.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { runToolViaAgent } from "../../support/run-tool.js";
import { TEST_IDENTITY, TEST_REQUEST_ID } from "../../support/test-identity.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
const ORDER = "Zwróć 50 zł za T-1001";
const ARGS = { ticketId: "T-1001", amountMinor: 5000, reason: "Uszkodzony towar" };

function setup() {
  const audit = new InMemoryAuditLog();
  const tickets = new InMemoryTicketRepository(seedTickets("t1"), audit);
  const refundWorkflow = createRefundWorkflow({
    tickets,
    audit,
    clock: new FixedClock(new Date("2026-12-06T10:00:00.000Z")),
    policy: POLICY,
    onAuditError: () => {},
  });
  const invoke = vi.spyOn(refundWorkflow, "invoke");
  const tool = createRequestRefundTool({
    refundWorkflow,
    policy: POLICY,
    untrustedToolNames: new Set(),
    callbacks: [],
    recursionLimit: 25,
  });
  const refunds = async () => (await tickets.findById("t1", "T-1001"))?.refunds ?? [];
  return { tool, tickets, audit, invoke, refunds };
}

/**
 * Aborts the run when the tool run starts, after the agent has passed the call to the tool: the
 * run ends with `AbortError` while the tool is still being set up.
 */
class AbortOnToolStart extends BaseCallbackHandler {
  name = "abort-on-tool-start";
  override awaitHandlers = true;

  constructor(private readonly controller: AbortController) {
    super();
  }

  override handleToolStart(): void {
    this.controller.abort(new DOMException("Client closed", "AbortError"));
  }
}

describe("request_refund", () => {
  it("is named request_refund", () => {
    expect(setup().tool.name).toBe(TOOL_NAMES.requestRefund);
  });

  it("executes a refund the employee ordered, as auto-approved", async () => {
    const { tool, audit, refunds } = setup();
    const message = await runToolViaAgent(tool, ARGS, undefined, { userMessage: ORDER });
    expect(message.text).toBe("REFUND_EXECUTED remaining=20000");
    expect(await refunds()).toEqual([
      expect.objectContaining({ id: "call_test", amountMinor: 5000, approvedBy: "auto" }),
    ]);
    const [entry] = await audit.list("t1", "T-1001");
    expect(entry).toMatchObject({
      type: "refund.executed",
      actorUserIdHash: TEST_IDENTITY.userIdHash,
      details: { refundId: "call_test", approvedBy: "auto", replay: false },
    });
  });

  it("derives the refund id from the thread and the tool call id", async () => {
    const { tool, audit, refunds } = setup();
    const message = await runToolViaAgent(tool, ARGS, undefined, {
      userMessage: ORDER,
      threadId: "conv:t1:h_x:c1",
    });
    expect(message.text).toBe("REFUND_EXECUTED remaining=20000");
    const expected = `rf_${createHash("sha256").update("conv:t1:h_x:c1:call_test").digest("hex").slice(0, 32)}`;
    expect(refundIdFor("conv:t1:h_x:c1", "call_test")).toBe(expected);
    expect((await refunds())[0]?.id).toBe(expected);
    expect((await audit.list("t1", "T-1001"))[0]?.details.refundId).toBe(expected);
  });

  it("gives the same tool call id in two threads two refund ids", () => {
    expect(refundIdFor("conv:t1:h_x:c1", "call_0")).not.toBe(
      refundIdFor("conv:t1:h_x:c2", "call_0"),
    );
    expect(refundIdFor(undefined, "call_0")).toBe("call_0");
  });

  it("passes tags, metadata with ids only and recursionLimit to the workflow, and no signal", async () => {
    const { tool, invoke } = setup();
    await runToolViaAgent(tool, ARGS, undefined, { userMessage: ORDER });
    const options = invoke.mock.calls[0]?.[1];
    expect(options).toMatchObject({
      runName: "refund-workflow",
      tags: ["workflow:refund", `tenant:${TEST_IDENTITY.tenantId}`],
      metadata: {
        requestId: TEST_REQUEST_ID,
        tenantId: TEST_IDENTITY.tenantId,
        userIdHash: TEST_IDENTITY.userIdHash,
      },
      recursionLimit: 25,
    });
    expect(options).not.toHaveProperty("signal");
  });

  it("records a refund without an employee order as approved by a human", async () => {
    const { tool, refunds } = setup();
    const message = await runToolViaAgent(tool, ARGS, undefined, { userMessage: "Obsłuż T-1001" });
    expect(message.text).toBe("REFUND_EXECUTED remaining=20000");
    expect((await refunds())[0]?.approvedBy).toBe("human");
  });

  it("takes approvedBy from the original call arguments, not from edited ones", async () => {
    const { tool, refunds } = setup();
    // The model proposed 25000; a human edit (as HITL does) changes it to the 5000 the
    // employee ordered. The predicate on the edited args alone would say "auto".
    const editToOrderedAmount = createMiddleware({
      name: "EditToOrderedAmount",
      wrapToolCall: (request, handler) =>
        handler({ ...request, toolCall: { ...request.toolCall, args: ARGS } }),
    });
    const agent = createAgent({
      model: fakeModel()
        .respondWithTools([
          { name: tool.name, args: { ...ARGS, amountMinor: 25000 }, id: "call_test" },
        ])
        .respond(new AIMessage("done")),
      tools: [tool],
      middleware: [editToOrderedAmount],
      contextSchema: ToolContextSchema,
    });
    await agent.invoke(
      { messages: [{ role: "user", content: ORDER }] },
      { context: toolContextFor(TEST_IDENTITY, TEST_REQUEST_ID) },
    );
    const recorded = await refunds();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ amountMinor: 5000, approvedBy: "human" });
  });

  it("records approvedBy human when the call is no longer in the state", async () => {
    const { tool, refunds } = setup();
    const output: unknown = await tool.invoke(
      { name: tool.name, args: ARGS, id: "call_test", type: "tool_call" },
      {
        context: toolContextFor(TEST_IDENTITY, TEST_REQUEST_ID),
        toolCallId: "call_test",
        // The employee's order is here, but the AIMessage with call_test is gone (e.g. summarized).
        state: { messages: [new HumanMessage(ORDER)] },
      } as never,
    );
    expect(String((output as { content?: unknown }).content ?? output)).toBe(
      "REFUND_EXECUTED remaining=20000",
    );
    expect((await refunds())[0]?.approvedBy).toBe("human");
  });

  it("records a refund above the limit as approved by a human", async () => {
    const { tool, refunds } = setup();
    const message = await runToolViaAgent(tool, { ...ARGS, amountMinor: 25000 }, undefined, {
      userMessage: "Zwróć 250 zł za T-1001",
    });
    expect(message.text).toBe("REFUND_EXECUTED remaining=0");
    expect((await refunds())[0]?.approvedBy).toBe("human");
  });

  it("returns a rejection from the workflow", async () => {
    const { tool } = setup();
    const message = await runToolViaAgent(tool, { ...ARGS, ticketId: "T-1002" }, undefined, {
      userMessage: "Zwróć 50 zł za T-1002",
    });
    expect(message.text).toBe("REFUND_REJECTED reason=TICKET_NOT_REFUNDABLE");
  });

  it("rejects a caller without support:agent before the workflow", async () => {
    const { tool, invoke, refunds } = setup();
    const message = await runToolViaAgent(
      tool,
      ARGS,
      toolContextFor({ ...TEST_IDENTITY, roles: [ROLES.refundApprove] }, TEST_REQUEST_ID),
      { userMessage: ORDER },
    );
    expect(message.text).toBe("REFUND_REJECTED reason=FORBIDDEN");
    expect(invoke).not.toHaveBeenCalled();
    expect(await refunds()).toHaveLength(0);
  });

  it("treats a context without roles as no permissions", async () => {
    const { tool, invoke } = setup();
    const { roles: _omitted, ...withoutRoles } = toolContextFor(TEST_IDENTITY, TEST_REQUEST_ID);
    const message = await runToolViaAgent(tool, ARGS, withoutRoles as ToolContext, {
      userMessage: ORDER,
    });
    expect(message.text).toBe("REFUND_REJECTED reason=FORBIDDEN");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("redacts the reason before the workflow, so the refund and the audit hold no e-mail", async () => {
    const { tool, audit, refunds } = setup();
    await runToolViaAgent(
      tool,
      { ...ARGS, reason: "Klient jan@example.com, uszkodzony towar" },
      undefined,
      { userMessage: ORDER },
    );
    expect((await refunds())[0]?.reason).toBe("Klient [EMAIL], uszkodzony towar");
    const [entry] = await audit.list("t1", "T-1001");
    expect(entry?.details.reason).toBe("Klient [EMAIL], uszkodzony towar");
  });

  it("records nothing when the run was aborted before the workflow", async () => {
    const { tool, invoke, refunds, audit } = setup();
    const controller = new AbortController();
    const error = await runToolViaAgent(tool, ARGS, undefined, {
      userMessage: ORDER,
      signal: controller.signal,
      callbacks: [new AbortOnToolStart(controller)],
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "AbortError" });
    // Anything still running after the rejection gets time to finish before the checks.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(invoke).not.toHaveBeenCalled();
    expect(await refunds()).toHaveLength(0);
    expect(await audit.list("t1", "T-1001")).toHaveLength(0);
  });
});
