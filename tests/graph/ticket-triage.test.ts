import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { fakeModel } from "@langchain/core/testing";
import { Command, GraphRecursionError, MemorySaver } from "@langchain/langgraph";
import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditLog } from "../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import type { EscalationReason, TriageCategory, TriagePriority } from "../../src/domain/triage.js";
import { createTicketTriageGraph } from "../../src/graphs/ticket-triage/graph.js";
import type { EscalationRule } from "../../src/graphs/ticket-triage/routing.js";
import { threadIds } from "../../src/memory/thread-id.js";
import type { Retriever } from "../../src/ports/retriever.js";
import { FixedClock } from "../fakes/fixed-clock.js";
import { staticRetriever } from "../support/kb-retriever.js";

const ENV_RULE: EscalationRule = { categories: ["refund"], priorities: ["high", "urgent"] };
const NOW = new Date("2026-12-06T10:00:00.000Z");
const LEAD_HASH = "lead-hash-1";

const classified = (category: TriageCategory, priority: TriagePriority = "normal") =>
  fakeModel().structuredResponse({ category, priority, rationale: "test" });
const drafted = (citedSourceIds: string[], draftReply = "Masz 14 dni na zwrot. [S1]") =>
  fakeModel().structuredResponse({ draftReply, citedSourceIds });

function setup(
  options: {
    classifyModel?: BaseChatModel;
    draftModel?: BaseChatModel;
    retriever?: Retriever;
    rule?: EscalationRule;
    checkpointer?: MemorySaver;
    audit?: InMemoryAuditLog;
  } = {},
) {
  const audit = options.audit ?? new InMemoryAuditLog();
  const clock = new FixedClock(NOW);
  const graph = createTicketTriageGraph({
    tickets: new InMemoryTicketRepository(seedTickets("t1")),
    retriever: options.retriever ?? staticRetriever(),
    classifyModel: options.classifyModel ?? classified("billing"),
    draftModel: options.draftModel ?? drafted(["S1"]),
    audit,
    clock,
    rule: options.rule ?? ENV_RULE,
    checkpointer: options.checkpointer ?? new MemorySaver(),
  });
  return { graph, audit };
}

const config = (ticketId = "T-1001") => ({
  configurable: { thread_id: threadIds.triage("t1", ticketId) },
  recursionLimit: 25,
});
const input = (ticketId = "T-1001") => ({ tenantId: "t1", ticketId });

type Interrupted = { __interrupt__?: Array<{ id?: string; value?: unknown }> };
const interruptValue = (result: unknown) => (result as Interrupted).__interrupt__?.[0]?.value;

/**
 * Model whose structured output gives the `replies` in order; an `Error` reply is thrown.
 * `fakeModel` gives one fixed value, so the retry tests need their own sequence.
 */
function sequencedModel(replies: unknown[]) {
  const model = fakeModel();
  const invoke = vi.fn(async () => {
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  });
  vi.spyOn(model, "withStructuredOutput").mockReturnValue({ invoke } as never);
  return { model, invoke };
}

const noContext: Retriever = {
  retrieve: async () => ({ status: "no_relevant_context", chunks: [] }),
};

describe("ticket triage graph", () => {
  it("keeps the default category other when no node sets it", async () => {
    const { graph } = setup();
    // Stops before load_ticket, so the state holds only the input and the schema defaults.
    await graph.invoke(input(), { ...config(), interruptBefore: ["load_ticket"] });
    const { values, next } = await graph.getState(config());
    expect(next).toEqual(["load_ticket"]);
    expect(values).toMatchObject({ category: "other", priority: "normal", notes: [] });
  });

  it("drafts a reply with the cited source for billing/normal", async () => {
    const { graph } = setup({ classifyModel: classified("billing", "normal") });
    const result = await graph.invoke(input(), config());
    expect(result).toMatchObject({
      outcome: "auto_replied",
      category: "billing",
      priority: "normal",
      draftReply: "Masz 14 dni na zwrot. [S1]",
      notes: ["drafted"],
    });
    expect(result.sources?.[0]).toEqual({
      id: "S1",
      sourceId: "zwroty.md",
      chunkId: "zwroty.md#a1b2c3d4e5f6",
      title: "Zwroty",
    });
    expect(interruptValue(result)).toBeUndefined();
  });

  it("escalates a refund with reason policy", async () => {
    const { graph } = setup({ classifyModel: classified("refund") });
    const result = await graph.invoke(input(), config());
    expect(interruptValue(result)).toEqual({
      type: "escalation",
      ticketId: "T-1001",
      category: "refund",
      priority: "normal",
      reason: "policy",
    });
    const id = (result as Interrupted).__interrupt__?.[0]?.id;
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    const state = await graph.getState(config());
    expect(state.tasks.flatMap((task) => task.interrupts.map((i) => i.id))).toEqual([id]);
  });

  it("drafts for high priority when the rule from env has no high", async () => {
    const { graph } = setup({
      classifyModel: classified("billing", "high"),
      rule: { categories: ["refund"], priorities: ["urgent"] },
    });
    const result = await graph.invoke(input(), config());
    expect(result.outcome).toBe("auto_replied");
    expect(interruptValue(result)).toBeUndefined();
  });

  it("escalates with no_relevant_context when the knowledge base has nothing", async () => {
    const { graph } = setup({ retriever: noContext });
    const result = await graph.invoke(input(), config());
    expect(interruptValue(result)).toMatchObject({ reason: "no_relevant_context" });
  });

  it("escalates with unverified_citations when the draft cites only an unknown id", async () => {
    const { graph } = setup({ draftModel: drafted(["S9"]) });
    const result = await graph.invoke(input(), config());
    expect(interruptValue(result)).toMatchObject({ reason: "unverified_citations" });
    expect(result.draftReply).toBeUndefined();
  });

  it("rejects an invalid resume value and keeps the interrupt waiting with no audit entry", async () => {
    const { graph, audit } = setup({ classifyModel: classified("refund") });
    const first = await graph.invoke(input(), config());
    const id = (first as Interrupted).__interrupt__?.[0]?.id ?? "";

    await expect(
      graph.invoke(
        new Command({
          resume: { [id]: { interruptId: id, assignee: "a b", decidedBy: LEAD_HASH } },
        }),
        config(),
      ),
    ).rejects.toThrow();

    const state = await graph.getState(config());
    expect(state.tasks.flatMap((task) => task.interrupts.map((i) => i.id))).toEqual([id]);
    expect(await audit.list("t1", "T-1001")).toEqual([]);
  });

  it("ends a valid resume with escalated and one triage.escalated audit entry", async () => {
    const { graph, audit } = setup({ classifyModel: classified("refund") });
    const first = await graph.invoke(input(), config());
    const id = (first as Interrupted).__interrupt__?.[0]?.id ?? "";

    const result = await graph.invoke(
      new Command({
        resume: { [id]: { interruptId: id, assignee: "lead_1", decidedBy: LEAD_HASH } },
      }),
      config(),
    );

    expect(result).toMatchObject({
      outcome: "escalated",
      assignee: "lead_1",
      escalationReason: "policy",
      notes: ["escalated"],
    });
    expect(await audit.list("t1", "T-1001")).toEqual([
      {
        type: "triage.escalated",
        tenantId: "t1",
        actorUserIdHash: LEAD_HASH,
        subjectId: "T-1001",
        details: {
          interruptId: id,
          assignee: "lead_1",
          category: "refund",
          priority: "normal",
          reason: "policy",
        },
        at: NOW,
      },
    ]);
  });

  it("ends an unknown ticket with not_found", async () => {
    const { graph } = setup();
    const result = await graph.invoke(input("T-9999"), config("T-9999"));
    expect(result.outcome).toBe("not_found");
    expect(result.ticket).toBeUndefined();
  });

  it("skips a closed ticket without asking either model", async () => {
    const classifyModel = classified("billing");
    const draftModel = drafted(["S1"]);
    const classifySpy = vi.spyOn(classifyModel, "withStructuredOutput");
    const draftSpy = vi.spyOn(draftModel, "withStructuredOutput");
    const { graph } = setup({ classifyModel, draftModel });

    const result = await graph.invoke(input("T-1002"), config("T-1002"));

    expect(result.outcome).toBe("skipped");
    expect(classifySpy).not.toHaveBeenCalled();
    expect(draftSpy).not.toHaveBeenCalled();
    // The spies do see calls: an open ticket goes through both models.
    await graph.invoke(input("T-1001"), config("T-1001"));
    expect(classifySpy).toHaveBeenCalledTimes(1);
    expect(draftSpy).toHaveBeenCalledTimes(1);
  });

  it("re-triage after escalation clears assignee and outcome", async () => {
    const checkpointer = new MemorySaver();
    const a = setup({ checkpointer, classifyModel: classified("refund") });
    const first = await a.graph.invoke(input(), config());
    const id = (first as Interrupted).__interrupt__?.[0]?.id ?? "";
    const escalated = await a.graph.invoke(
      new Command({
        resume: { [id]: { interruptId: id, assignee: "lead_1", decidedBy: LEAD_HASH } },
      }),
      config(),
    );
    expect(escalated.outcome).toBe("escalated");

    const b = setup({ checkpointer, classifyModel: classified("billing") });
    const second = await b.graph.invoke(input(), config());

    expect(second).toMatchObject({ outcome: "auto_replied", category: "billing" });
    expect(second.assignee).toBeUndefined();
    expect(second.escalationReason).toBeUndefined();
    expect(second.notes).toEqual(["escalated", "drafted"]);
  });

  it("re-triage after auto reply clears draftReply before escalation", async () => {
    const checkpointer = new MemorySaver();
    const a = setup({ checkpointer, classifyModel: classified("billing") });
    const first = await a.graph.invoke(input(), config());
    expect(first.draftReply).toBeDefined();

    const b = setup({ checkpointer, classifyModel: classified("refund") });
    const second = await b.graph.invoke(input(), config());

    expect(interruptValue(second)).toMatchObject({ reason: "policy" as EscalationReason });
    const { values } = await b.graph.getState(config());
    expect(values.draftReply).toBeUndefined();
    expect(values.sources).toBeUndefined();
    expect(values.outcome).toBeUndefined();
  });

  it("finishes a run with recursionLimit 25 without GraphRecursionError", async () => {
    const { graph } = setup({ retriever: noContext });
    const result = await graph
      .invoke(input(), { ...config(), recursionLimit: 25 })
      .catch((error: unknown) => error);
    expect(result).not.toBeInstanceOf(GraphRecursionError);
    expect(interruptValue(result)).toMatchObject({ type: "escalation" });
  });

  it("asks classify again after a reply that does not fit the schema", async () => {
    const { model, invoke } = sequencedModel([
      { category: "bogus", priority: "normal", rationale: "x" },
      { category: "billing", priority: "normal", rationale: "x" },
    ]);
    const { graph } = setup({ classifyModel: model });
    const result = await graph.invoke(input(), config());
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ category: "billing", outcome: "auto_replied" });
  });

  it("does not retry classify on an error other than parsing", async () => {
    const { model, invoke } = sequencedModel([
      new Error("upstream down"),
      { category: "billing", priority: "normal", rationale: "x" },
    ]);
    const { graph } = setup({ classifyModel: model });
    await expect(graph.invoke(input(), config())).rejects.toThrow("upstream down");
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("re-triage after a run that failed in classify finishes the new run", async () => {
    const checkpointer = new MemorySaver();
    const failing = sequencedModel([new Error("upstream down")]);
    const a = setup({ checkpointer, classifyModel: failing.model });
    await expect(a.graph.invoke(input(), config())).rejects.toThrow("upstream down");
    expect((await a.graph.getState(config())).next).toEqual(["classify"]);

    const b = setup({ checkpointer, classifyModel: classified("refund") });
    const result = await b.graph.invoke(input(), config());

    expect(interruptValue(result)).toMatchObject({ reason: "policy" as EscalationReason });
    const { values } = await b.graph.getState(config());
    expect(values).toMatchObject({ category: "refund", ticket: { id: "T-1001" } });
  });

  it("accepts a long rationale, which the node does not use", async () => {
    const classifyModel = fakeModel().structuredResponse({
      category: "billing",
      priority: "normal",
      rationale: "r".repeat(1000),
    });
    const { graph } = setup({ classifyModel });
    const result = await graph.invoke(input(), config());
    expect(result.outcome).toBe("auto_replied");
  });

  it.each([
    ["a draft longer than the limit", { draftReply: "x".repeat(2001), citedSourceIds: ["S1"] }],
    ["a cited id outside S1…S99", { draftReply: "Odpowiedź [S1]", citedSourceIds: ["doc-1"] }],
  ])("escalates with unverified_citations for %s", async (_case, reply) => {
    const { graph } = setup({ draftModel: fakeModel().structuredResponse(reply) });
    const result = await graph.invoke(input(), config());
    expect(interruptValue(result)).toMatchObject({
      reason: "unverified_citations" as EscalationReason,
    });
    const { values } = await graph.getState(config());
    expect(values.draftReply).toBeUndefined();
  });
});
