import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type StandardMessageStructure,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { Command, MemorySaver } from "@langchain/langgraph";
import { MiddlewareError } from "langchain";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { InMemoryAuditLog } from "../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../src/adapters/in-memory-ticket-repository.js";
import { InMemoryUsageLedger } from "../../src/adapters/in-memory-usage-ledger.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { defaultRejectMessage } from "../../src/agents/support/approval-policy.js";
import { getPendingApprovals } from "../../src/agents/support/approvals.js";
import {
  finalizeSupportAnswer,
  RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT,
} from "../../src/agents/support/finalize.js";
import { streamSupportAgent } from "../../src/agents/support/stream.js";
import { createSupportAgent } from "../../src/agents/support/support.agent.js";
import {
  SUPPORT_ANSWER_MAX_CHARS,
  SUPPORT_ANSWER_TOOL,
} from "../../src/agents/support/support.schema.js";
import type { RefundPolicy } from "../../src/domain/refund.js";
import { AppError, toAppError } from "../../src/errors/app-error.js";
import { type CircuitState, createCircuit } from "../../src/middleware/circuit-breaker.js";
import {
  RUN_BUDGET_ANSWER_TEXT,
  runBudgetReason,
  THREAD_TOO_LONG_ANSWER_TEXT,
} from "../../src/middleware/run-token-budget.js";
import { SUPPORT_LIMITS } from "../../src/middleware/stack.js";
import { createLogger } from "../../src/observability/logger.js";
import { createUsageRecorder } from "../../src/observability/model-usage.js";
import { systemClock } from "../../src/ports/clock.js";
import type { ScoredChunk } from "../../src/ports/vector-index.js";
import { collectTurnSources } from "../../src/retrieval/citations.js";
import { createMultiQueryTransform } from "../../src/retrieval/query-transforms.js";
import { createRetriever } from "../../src/retrieval/retriever.js";
import { refundIdFor } from "../../src/tools/request-refund.tool.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";
import { createRefundWorkflow } from "../../src/workflows/refund.workflow.js";
import { CountingEmbeddings } from "../fakes/counting-embeddings.js";
import { FixedClock } from "../fakes/fixed-clock.js";
import { RecordingMetrics } from "../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../fakes/static-vector-index.js";
import { staticRetriever } from "../support/kb-retriever.js";
import { TEST_CANARY } from "../support/test-canary.js";
import { testEnv } from "../support/test-env.js";
import { TEST_CONTEXT } from "../support/test-identity.js";

/** Production passes `env.RECURSION_LIMIT`; LangGraph's own default of 25 is too low for the stack. */
const RECURSION_LIMIT = testEnv().RECURSION_LIMIT;
const tickets = () => new InMemoryTicketRepository(seedTickets("t1"));
const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};
const userSays = (text: string) => ({ messages: [{ role: "user" as const, content: text }] });

const askTicket = (id: string) => ({
  name: TOOL_NAMES.getTicket,
  args: { ticketId: "T-1001" },
  id,
});

describe("support agent", () => {
  it("answers through get_ticket and support_answer", async () => {
    const model = fakeModel()
      .respondWithTools([askTicket("c1")])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
          id: "c2",
        },
      ]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    const toolMessage = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "c1",
    );
    expect(toolMessage?.text).toContain('"status":"open"');
  });

  // Pins langchain 1.6.10 behaviour: a reply that calls get_ticket and support_answer together ends
  // the run with that answer, and get_ticket never runs. The prompt guards against it, and
  // finalizeSupportAnswer marks such an answer ANSWER_WITHOUT_TOOL_RESULT with needsHuman (T26).
  it("ends with support_answer and skips get_ticket when the model calls both in one reply", async () => {
    const repo = tickets();
    const findById = vi.fn(repo.findById.bind(repo));
    const model = fakeModel().respondWithTools([
      askTicket("c1"),
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false },
        id: "c2",
      },
    ]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: true,
      warnings: ["ANSWER_WITHOUT_TOOL_RESULT"],
    });
    expect(model.callCount).toBe(1);
    expect(findById).not.toHaveBeenCalled();
  });

  it("sends the system prompt naming the tools and support_answer to the first model call", async () => {
    const model = fakeModel().respond(new AIMessage("hej"));
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    await agent.invoke(userSays("hej"), { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT });

    const first = model.calls[0]?.messages ?? [];
    expect(SystemMessage.isInstance(first[0])).toBe(true);
    expect(first[0]?.text).toContain(TOOL_NAMES.getTicket);
    expect(first[0]?.text).toContain(SUPPORT_ANSWER_TOOL);
    expect(first[0]?.text).toContain(TOOL_NAMES.searchKnowledgeBase);
    expect(first[0]?.text).toContain("<document>");
    expect(first[0]?.text).not.toContain("Leave citations as an empty list.");
  });

  it.each([
    ["an empty answer", ""],
    ["an answer over the length limit", "x".repeat(SUPPORT_ANSWER_MAX_CHARS + 1)],
  ])("asks the model again after support_answer with %s", async (_case, invalidAnswer) => {
    const model = fakeModel()
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: invalidAnswer, citations: [], needsHuman: false },
          id: "bad",
        },
      ])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "ok", citations: [], needsHuman: false },
          id: "good",
        },
      ]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect([finalizeSupportAnswer(result, { canary: TEST_CANARY }), model.callCount]).toEqual([
      { answer: "ok", citations: [], needsHuman: false, warnings: [] },
      2,
    ]);
    const retryInput = model.calls[1]?.messages ?? [];
    const toolError = retryInput.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === "bad");
    expect(toolError?.text).toMatch(/^TOOL_ERROR: invalid arguments for support_answer/);
  });

  it("asks the model again after two support_answer calls in one reply", async () => {
    const answer = (id: string) => ({
      name: SUPPORT_ANSWER_TOOL,
      args: { answer: id, citations: [], needsHuman: false },
      id,
    });
    const model = fakeModel()
      .respondWithTools([answer("a1"), answer("a2")])
      .respondWithTools([answer("a3")]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect([
      finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer,
      model.callCount,
    ]).toEqual(["a3", 2]);
  });

  it("ends endless invalid support_answer calls at the model call limit", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) {
      model.respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "", citations: [], needsHuman: false },
          id: `e${i}`,
        },
      ]);
    }
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const error = await agent
      .invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: 200 })
      .catch((e: unknown) => e);

    expect({
      name: (error as Error).name,
      code: toAppError(error).code,
      modelCalls: model.callCount,
    }).toEqual({
      name: "ModelCallLimitMiddlewareError",
      code: "RUN_LIMIT_EXCEEDED",
      modelCalls: SUPPORT_LIMITS.modelRunLimit,
    });
  });

  it("[RF11] a run stopped by the model call limit does not block the next run", async () => {
    const model = fakeModel()
      .respondWithTools([askTicket("p1")])
      .respondWithTools([askTicket("p2")])
      .respond(new AIMessage("druga tura"));
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
      limits: { modelRunLimit: 2 },
    });
    const config = {
      configurable: { thread_id: "t" },
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    };

    const error = await agent.invoke(userSays("a"), config).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");

    const second = await agent.invoke(userSays("b"), config);
    expect([second.messages.at(-1)?.text, model.callCount]).toEqual(["druga tura", 3]);
  });

  it("ends an endless get_ticket loop with RUN_LIMIT_EXCEEDED at default limits", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT })
      .catch((e: unknown) => e);

    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
    // With one PiiRedaction node a loop costs 6 steps, so the default RECURSION_LIMIT (80) is no
    // longer tighter than modelRunLimit 8, which ends the run first (ustalenia 55 and 87).
    expect({ name: (error as Error).name, modelCalls: model.callCount }).toEqual({
      name: "ModelCallLimitMiddlewareError",
      modelCalls: SUPPORT_LIMITS.modelRunLimit,
    });
  });

  it("ends an endless get_ticket loop at the model call limit when recursionLimit is raised", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: 200 })
      .catch((e: unknown) => e);

    // modelRunLimit 8 fires before toolRunLimit 12: eight calls of get_ticket stay under it.
    expect({
      name: (error as Error).name,
      code: toAppError(error).code,
      httpStatus: toAppError(error).httpStatus,
      modelCalls: model.callCount,
    }).toEqual({
      name: "ModelCallLimitMiddlewareError",
      code: "RUN_LIMIT_EXCEEDED",
      httpStatus: 422,
      modelCalls: SUPPORT_LIMITS.modelRunLimit,
    });
  });

  it("[RF3] closes every tool call in the history after a run aborted inside a tool", async () => {
    const controller = new AbortController();
    const repo = tickets();
    let firstCall = true;
    const findById: typeof repo.findById = async (tenantId, ticketId) => {
      if (!firstCall) return repo.findById(tenantId, ticketId);
      firstCall = false;
      // Abort while the tool runs, then hang like a slow backend: no ToolMessage is written.
      controller.abort(new DOMException("Client closed", "AbortError"));
      return new Promise<never>(() => {});
    };
    const model = fakeModel()
      .respondWithTools([askTicket("cut")])
      .respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "dalej", citations: [], needsHuman: false },
          id: "a2",
        },
      ]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
    });
    const thread = {
      configurable: { thread_id: "cut" },
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    };

    const aborted = await agent
      .invoke(userSays("Status T-1001?"), { ...thread, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(aborted).toBeInstanceOf(Error);

    const second = await agent.invoke(userSays("Jesteś tam?"), thread);

    expect(finalizeSupportAnswer(second, { canary: TEST_CANARY }).answer).toBe("dalej");
    const history: BaseMessage[] = model.calls.at(-1)?.messages ?? [];
    expect(history.some((m) => HumanMessage.isInstance(m) && m.text === "Jesteś tam?")).toBe(true);
    const toolCallIds = history.flatMap((m) =>
      AIMessage.isInstance(m) ? (m.tool_calls ?? []).map((call) => call.id) : [],
    );
    const toolResultIds = history.flatMap((m) =>
      ToolMessage.isInstance(m) ? [m.tool_call_id] : [],
    );
    expect(toolCallIds).toContain("cut");
    for (const id of toolCallIds) expect(toolResultIds).toContain(id);
  });
});

const ZWROTY = {
  id: "S1",
  sourceId: "zwroty.md",
  chunkId: "zwroty.md#a1b2c3d4e5f6",
  title: "Zwroty",
};

const search = (query: string, id: string) => ({
  name: TOOL_NAMES.searchKnowledgeBase,
  args: { query },
  id,
});

const answerWith = (answer: string, citations: string[], id = "final") => ({
  name: SUPPORT_ANSWER_TOOL,
  args: { answer, citations, needsHuman: false },
  id,
});

/** Scenario 1 of task 5.4: one search, then an answer citing S1. */
const scenarioOne = () =>
  fakeModel()
    .respondWithTools([search("zwrot towaru", "call_1")])
    .respondWithTools([answerWith("Masz 14 dni [S1].", ["S1"], "call_2")]);

describe("support agent with the knowledge base", () => {
  it("answers a knowledge base question with the cited source", async () => {
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: scenarioOne(),
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    });
  });

  it("works with the multi-query transform on the utility model inside the agent run", async () => {
    const utility = fakeModel().structuredResponse({ queries: ["termin zwrotu"] });
    const embeddings = new CountingEmbeddings();
    const retriever = createRetriever({
      vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
      embeddings,
      transform: createMultiQueryTransform(utility, { variants: 2 }),
      minScore: 0.3,
      topK: 5,
      tracingClient: null,
      metrics: new RecordingMetrics(),
    });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: scenarioOne(),
      tickets: tickets(),
      retriever,
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    });
    // Both queries reached the index: the utility model answered inside the tool run.
    expect(embeddings.embeddedTexts).toEqual(["zwrot towaru", "termin zwrotu"]);
  });

  it("drops a citation of a source the turn never had and asks for a human", async () => {
    const model = fakeModel()
      .respondWithTools([search("zwrot towaru", "call_1")])
      .respondWithTools([answerWith("Masz 14 dni [S7].", ["S7"])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      citations: [],
      needsHuman: true,
      warnings: ["UNKNOWN_CITATION"],
    });
  });

  it("asks for a human when the search finds nothing", async () => {
    const model = fakeModel()
      .respondWithTools([search("zwrot towaru", "call_1")])
      .respondWithTools([answerWith("Nie wiem.", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever([]),
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: true,
      warnings: ["NO_RELEVANT_CONTEXT"],
    });
  });

  it("keeps needsHuman from the model for an answer without a search", async () => {
    const model = fakeModel().respondWithTools([answerWith("Dzień dobry!", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Cześć"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: false,
      warnings: [],
    });
  });

  it("[RF12] keeps source ids unique across two searches in one AIMessage", async () => {
    const dostawa = {
      chunkId: "dostawa.md#0a1b2c3d4e5f",
      sourceId: "dostawa.md",
      title: "Dostawa",
      text: "Dostawa trwa 2 dni robocze.",
      similarity: 0.9,
    };
    const model = fakeModel()
      .respondWithTools([search("zwrot", "call_1"), search("dostawa", "call_2")])
      .respondWithTools([answerWith("14 dni [S1], dostawa 2 dni [S21].", ["S1", "S21"])]);
    const retriever = {
      retrieve: (query: string, options: { tenantId: string }) =>
        staticRetriever(query === "dostawa" ? [dostawa] : DEFAULT_KB_CHUNKS).retrieve(
          query,
          options,
        ),
    };
    const agent = createSupportAgent({ canary: TEST_CANARY, model, tickets: tickets(), retriever });

    const result = await agent.invoke(userSays("Zwrot i dostawa?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect([...collectTurnSources(result.messages).keys()]).toEqual(["S1", "S21"]);
    const final = finalizeSupportAnswer(result, { canary: TEST_CANARY });
    expect(final.warnings).toEqual([]);
    expect(final.citations).toEqual([
      ZWROTY,
      { id: "S21", sourceId: "dostawa.md", chunkId: "dostawa.md#0a1b2c3d4e5f", title: "Dostawa" },
    ]);
  });

  it("keeps source ids unique across turns of one thread and resolves earlier turns' citations", async () => {
    const dostawa: ScoredChunk = {
      chunkId: "dostawa.md#0a1b2c3d4e5f",
      sourceId: "dostawa.md",
      title: "Dostawa",
      text: "Dostawa trwa 2 dni robocze.",
      similarity: 0.9,
    };
    const model = fakeModel()
      .respondWithTools([search("zwrot", "turn1_search")])
      .respondWithTools([answerWith("Masz 14 dni [S1].", ["S1"], "turn1_answer")])
      .respondWithTools([search("dostawa", "turn2_search")])
      .respondWithTools([
        answerWith("14 dni [S1], dostawa 2 dni [S21].", ["S1", "S21"], "turn2_answer"),
      ]);
    const retriever = createRetriever({
      vectorIndex: new StaticVectorIndex((call) =>
        call === 0 ? [...DEFAULT_KB_CHUNKS] : [dostawa],
      ),
      embeddings: new CountingEmbeddings(),
      minScore: 0.3,
      topK: 5,
      tracingClient: null,
      metrics: new RecordingMetrics(),
    });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever,
      checkpointer: new MemorySaver(),
    });
    const thread = {
      configurable: { thread_id: "two-turns" },
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    };

    const first = await agent.invoke(userSays("Ile mam dni na zwrot?"), thread);
    expect(finalizeSupportAnswer(first, { canary: TEST_CANARY }).citations).toEqual([ZWROTY]);

    const second = await agent.invoke(userSays("A dostawa?"), thread);

    const turnTwoResult = second.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "turn2_search",
    );
    expect(turnTwoResult?.text).toContain('id="S21"');
    expect(turnTwoResult?.text).not.toContain('id="S1"');
    const final = finalizeSupportAnswer(second, { canary: TEST_CANARY });
    expect(final.warnings).toEqual([]);
    expect(final.citations.map((c) => [c.id, c.sourceId])).toEqual([
      ["S1", "zwroty.md"],
      ["S21", "dostawa.md"],
    ]);
  });

  it("gives the same citations through streamSupportAgent", async () => {
    const logger = createLogger({ LOG_LEVEL: "fatal" });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: scenarioOne(),
      tickets: tickets(),
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
    });
    const usage = createUsageRecorder({
      logger,
      prices: { asOf: "2026-12-05", source: "test", models: {} },
    });

    const turn = await streamSupportAgent(
      {
        agent,
        spec: "test:m",
        versions: { model: "openai:gpt-4.1-mini", prompt: "support@1,multi_query@1", index: "v1" },
        usage,
        callbacks: [],
        logger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Ile mam dni na zwrot?",
      {
        signal: new AbortController().signal,
        recursionLimit: RECURSION_LIMIT,
        context: TEST_CONTEXT,
        threadId: "kb-stream",
        onChunk: () => {},
      },
    );

    expect(turn.answer).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    });
  });
});

const REFUND_POLICY = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };

const refundCall = (id: string, amountMinor: number, ticketId = "T-1001") => ({
  name: TOOL_NAMES.requestRefund,
  args: { ticketId, amountMinor, reason: "Uszkodzony towar" },
  id,
});

/** `conversationAgent` as the core builds it: request_refund behind HITL, with a MemorySaver. */
function refundSetup(model: ReturnType<typeof fakeModel>, policy: RefundPolicy = REFUND_POLICY) {
  const audit = new InMemoryAuditLog();
  const repo = new InMemoryTicketRepository(seedTickets("t1"), audit);
  const refundWorkflow = createRefundWorkflow({
    tickets: repo,
    audit,
    clock: new FixedClock(new Date("2026-12-06T10:00:00.000Z")),
    policy,
    onAuditError: () => {},
  });
  const agent = createSupportAgent({
    canary: TEST_CANARY,
    model,
    tickets: repo,
    retriever: staticRetriever(),
    checkpointer: new MemorySaver(),
    refund: {
      refundWorkflow,
      policy,
      untrustedToolNames: new Set(),
      callbacks: [],
      recursionLimit: 25,
    },
  });
  const config = {
    configurable: { thread_id: "c1" },
    context: TEST_CONTEXT,
    recursionLimit: RECURSION_LIMIT,
  };
  const refunds = async () => (await repo.findById("t1", "T-1001"))?.refunds ?? [];
  const pending = () => getPendingApprovals(agent, config);
  const resume = (interruptId: string, decision: Record<string, unknown>) =>
    agent.invoke(new Command({ resume: { [interruptId]: decision } }), config);
  return { agent, audit, config, refunds, pending, resume };
}

async function onlyPending(pending: () => ReturnType<typeof getPendingApprovals>) {
  const approvals = await pending();
  expect(approvals).toHaveLength(1);
  const [approval] = approvals;
  if (approval === undefined) throw new Error("no pending approval");
  return approval;
}

describe("support agent with request_refund behind HITL", () => {
  it("executes a refund the employee ordered below the limit without an interrupt", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 5000)])
      .respondWithTools([answerWith("Zwrot został wykonany.", [])]);
    const { agent, config, refunds, audit } = refundSetup(model);

    const result = await agent.invoke(userSays("Zwróć 50 zł za T-1001"), config);

    expect(result.__interrupt__).toBeUndefined();
    expect(await refunds()).toEqual([
      expect.objectContaining({
        id: refundIdFor("c1", "r1"),
        amountMinor: 5000,
        approvedBy: "auto",
      }),
    ]);
    const message = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(message?.text).toBe("REFUND_EXECUTED remaining=20000");
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: false,
      warnings: [],
    });
    expect((await audit.list("t1", "T-1001")).map((entry) => entry.type)).toEqual([
      "refund.executed",
    ]);
  });

  // The workflow runs inside the tools task, on the agent's checkpointer (namespace `tools:<task id>`).
  // Each tool call is its own task, so a later refund in the thread never replays an earlier one.
  it("executes two ordered refunds in two turns of one thread", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 5000)])
      .respondWithTools([answerWith("Gotowe.", [], "a1")])
      .respondWithTools([refundCall("r2", 6000)])
      .respondWithTools([answerWith("Gotowe.", [], "a2")]);
    const { agent, config, refunds } = refundSetup(model);

    await agent.invoke(userSays("Zwróć 50 zł za T-1001"), config);
    const second = await agent.invoke(userSays("Zwróć 60 zł za T-1001"), config);

    expect((await refunds()).map((refund) => [refund.id, refund.amountMinor])).toEqual([
      [refundIdFor("c1", "r1"), 5000],
      [refundIdFor("c1", "r2"), 6000],
    ]);
    const message = second.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "r2",
    );
    expect(message?.text).toBe("REFUND_EXECUTED remaining=14000");
  });

  it("[RF16] waits for a decision on a refund below the limit the employee did not order", async () => {
    const model = fakeModel().respondWithTools([refundCall("r1", 5000)]);
    const { agent, config, refunds, pending } = refundSetup(model);

    const result = await agent.invoke(userSays("Obsłuż T-1001"), config);

    expect(result.__interrupt__).toHaveLength(1);
    expect((await onlyPending(pending)).description).toContain(
      "Źródło: brak polecenia pracownika z tą kwotą i ticketem.",
    );
    expect(await refunds()).toEqual([]);
  });

  it("executes an edited amount as approved by a human", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 25000)])
      .respondWithTools([answerWith("Zwrot został wykonany.", [])]);
    const { agent, config, refunds, pending, resume } = refundSetup(model);

    const first = await agent.invoke(userSays("Zwróć 50 zł za T-1001"), config);
    expect(first.__interrupt__).toHaveLength(1);
    const approval = await onlyPending(pending);

    const result = await resume(approval.interruptId, {
      type: "edit",
      edited_action: {
        name: TOOL_NAMES.requestRefund,
        args: { ticketId: "T-1001", amountMinor: 5000, reason: "Uszkodzony towar" },
      },
    });

    expect(await refunds()).toEqual([
      expect.objectContaining({
        id: refundIdFor("c1", "r1"),
        amountMinor: 5000,
        approvedBy: "human",
      }),
    ]);
    const message = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(message?.text).toMatch(/\nREFUND_EXECUTED remaining=20000$/);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).warnings).toEqual([]);
    expect(await pending()).toEqual([]);
  });

  it("waits for approval above the limit and executes exactly one refund after approve", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 25000)])
      .respondWithTools([answerWith("Zwrot został wykonany.", [])]);
    const { agent, config, refunds, pending, resume, audit } = refundSetup(model);

    const first = await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);

    expect(first.__interrupt__).toHaveLength(1);
    const approval = await onlyPending(pending);
    expect(approval).toMatchObject({
      toolName: TOOL_NAMES.requestRefund,
      args: { ticketId: "T-1001", amountMinor: 25000, reason: "Uszkodzony towar" },
      allowedDecisions: ["approve", "edit", "reject"],
    });
    expect(approval.description.split("\n")[0]).toBe("Zwrot 250,00 zł dla T-1001.");
    expect(await refunds()).toEqual([]);

    const result = await resume(approval.interruptId, { type: "approve" });

    expect(await refunds()).toEqual([
      expect.objectContaining({
        id: refundIdFor("c1", "r1"),
        amountMinor: 25000,
        approvedBy: "human",
      }),
    ]);
    expect(await pending()).toEqual([]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: false,
      warnings: [],
    });

    // A repeated resume finds nothing waiting (ustalenie 4) and runs neither the tool nor the model.
    await resume(approval.interruptId, { type: "approve" });
    expect(await refunds()).toHaveLength(1);
    expect(model.callCount).toBe(2);
    expect((await audit.list("t1", "T-1001")).map((entry) => entry.type)).toEqual([
      "refund.executed",
    ]);
  });

  it("refuses an edit to amountMinor 0 and keeps the approval waiting", async () => {
    const model = fakeModel().respondWithTools([refundCall("r1", 25000)]);
    const { agent, config, refunds, pending, resume } = refundSetup(model);
    await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);
    const approval = await onlyPending(pending);

    const error = await resume(approval.interruptId, {
      type: "edit",
      edited_action: {
        name: TOOL_NAMES.requestRefund,
        args: { ticketId: "T-1001", amountMinor: 0, reason: "Uszkodzony towar" },
      },
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MiddlewareError);
    expect((error as MiddlewareError).cause).toBeInstanceOf(z.core.$ZodError);
    expect((await onlyPending(pending)).interruptId).toBe(approval.interruptId);
    expect(await refunds()).toEqual([]);
  });

  it("blocks a second refund after a rejection in the same run, and asks again in the next run", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 25000)])
      .respondWithTools([refundCall("r2", 25000)])
      .respond(new AIMessage(""))
      .respondWithTools([refundCall("r3", 25000)]);
    const { agent, config, refunds, pending, resume } = refundSetup(model);
    await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);
    const approval = await onlyPending(pending);

    const result = await resume(approval.interruptId, { type: "reject" });

    const second = result.messages.find(
      (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "r2",
    );
    expect(second?.status).toBe("error");
    expect(result.__interrupt__).toBeUndefined();
    expect(await pending()).toEqual([]);
    expect(await refunds()).toEqual([]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "TOOL_CALL_LIMIT"],
    });

    const next = await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);

    expect(next.__interrupt__).toHaveLength(1);
    expect((await onlyPending(pending)).args).toMatchObject({ amountMinor: 25000 });
  });

  it("flags an answer that says a rejected refund was sent and waits for approval", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 25000)])
      .respondWithTools([
        answerWith("Wysłałem prośbę o zwrot 250 zł dla T-1001; musi go zatwierdzić pracownik.", []),
      ]);
    const { agent, config, refunds, pending, resume } = refundSetup(model);
    await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);
    const approval = await onlyPending(pending);
    const message = defaultRejectMessage(TOOL_NAMES.requestRefund);

    const result = await resume(approval.interruptId, { type: "reject", message });

    const rejected = result.messages.find(
      (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(rejected?.text).toBe(message);
    expect(rejected?.status).toBe("error");
    expect(await refunds()).toEqual([]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: true,
      warnings: ["PENDING_REFUND_CLAIM"],
    });
  });

  it("flags an answer that claims a refund after REFUND_REJECTED", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 5000, "T-1002")])
      .respondWithTools([answerWith("Zwrot został wykonany.", [])]);
    const { agent, config } = refundSetup(model);

    const result = await agent.invoke(userSays("Zwróć 50 zł za T-1002"), config);

    const message = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(message?.text).toBe("REFUND_REJECTED reason=TICKET_NOT_REFUNDABLE");
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: true,
      warnings: ["UNBACKED_REFUND_CLAIM"],
    });
  });
});

/** Retry waits of 1-2 ms instead of `MODEL_RETRY`, so the tests do not sleep. */
const FAST_RETRY = { initialDelayMs: 1, maxDelayMs: 2 };
const unavailable = () => Object.assign(new Error("Service Unavailable"), { status: 503 });

describe("support agent with model retry and fallback", () => {
  const answered = (text: string) => fakeModel().respondWithTools([answerWith(text, [])]);

  it("gives the main model 3 attempts on 503 and fails with UPSTREAM_UNAVAILABLE without a fallback", async () => {
    const primary = fakeModel().alwaysThrow(unavailable());
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const error = await agent
      .invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT })
      .catch((e) => e);

    expect(error).toBeInstanceOf(Error);
    expect(primary.callCount).toBe(3);
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("answers from the fallback model after 3 failed attempts of the main model", async () => {
    const primary = fakeModel().alwaysThrow(unavailable());
    const fallback = answered("Odpowiedź zapasowa");
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      fallbackModel: fallback,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer).toBe(
      "Odpowiedź zapasowa",
    );
    expect([primary.callCount, fallback.callCount]).toEqual([3, 1]);
  });

  it("does not retry a 401 without the AsyncCaller marker and goes straight to the fallback", async () => {
    const primary = fakeModel().alwaysThrow(Object.assign(new Error("401"), { status: 401 }));
    const fallback = answered("Odpowiedź zapasowa");
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      fallbackModel: fallback,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer).toBe(
      "Odpowiedź zapasowa",
    );
    expect([primary.callCount, fallback.callCount]).toEqual([1, 1]);
  });

  it("stops retrying and skips the fallback once the run is aborted during a model call", async () => {
    const controller = new AbortController();
    const starts = vi.fn();
    /** Aborts the run as the first model call starts, like a client that closes the stream. */
    class AbortOnStart extends BaseCallbackHandler {
      name = "abort_on_start";
      constructor() {
        super({ _awaitHandler: true });
      }
      override handleChatModelStart(): void {
        starts();
        controller.abort(new DOMException("Client closed", "AbortError"));
      }
    }
    const primary = fakeModel().alwaysThrow(unavailable());
    const fallback = answered("Odpowiedź zapasowa");
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      fallbackModel: fallback,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const error = await agent
      .invoke(userSays("x"), {
        context: TEST_CONTEXT,
        recursionLimit: RECURSION_LIMIT,
        signal: controller.signal,
        callbacks: [new AbortOnStart()],
      })
      .catch((e: unknown) => e);

    // The run rejects at once on abort, while the model node goes on in the background: wait for
    // the retries (1-2 ms each) that would follow before counting the attempts.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((error as Error).name).toBe("AbortError");
    expect([starts.mock.calls.length, fallback.callCount]).toEqual([1, 0]);
  });

  it("cuts the provider's retryAfterMs to the first backoff wait, so a 60 s hint does not stall the run", async () => {
    const tooMany = Object.assign(new Error("Too many requests"), {
      status: 429,
      retryAfterMs: 60_000,
    });
    const primary = fakeModel()
      .respond(tooMany)
      .respondWithTools([answerWith("Po ponowieniu", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const started = performance.now();
    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer).toBe("Po ponowieniu");
    expect(tooMany.retryAfterMs).toBe(FAST_RETRY.initialDelayMs);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it("retries an error with statusCode 429 (OpenRouter)", async () => {
    const primary = fakeModel()
      .respond(Object.assign(new Error("Too many requests"), { statusCode: 429 }))
      .respondWithTools([answerWith("Po ponowieniu", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: primary,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("x"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer).toBe("Po ponowieniu");
    expect(primary.callCount).toBe(2);
  });
});

describe("support agent with the model circuit breaker", () => {
  const answered = (model: ReturnType<typeof fakeModel>, text: string) =>
    model.respondWithTools([answerWith(text, [])]);
  const named = (name: string) => Object.assign(new Error(name), { name });

  /** A circuit with `openMs: 60_000` on a fixed clock; records its transitions. */
  function circuitSetup(failureThreshold = 2) {
    const clock = new FixedClock(new Date("2026-12-08T10:00:00.000Z"));
    const transitions: Array<{ label: string; to: CircuitState }> = [];
    const circuit = createCircuit({
      failureThreshold,
      openMs: 60_000,
      clock,
      onTransition: (event) => transitions.push(event),
    });
    return { circuit, clock, transitions };
  }

  /** Agent on `circuit`. `run` gives the result; `failedRun` the error of a run that must fail. */
  function agentOn(
    circuit: ReturnType<typeof createCircuit>,
    models: { primary: ReturnType<typeof fakeModel>; fallback?: ReturnType<typeof fakeModel> },
  ) {
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: models.primary,
      fallbackModel: models.fallback,
      circuit,
      tickets: tickets(),
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });
    const config = { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT };
    const run = () => agent.invoke(userSays("x"), config);
    const failedRun = () =>
      run().then(
        () => {
          throw new Error("expected the run to fail");
        },
        (error: unknown) => error,
      );
    return { agent, run, failedRun };
  }

  it("[RF13] stops calling the main model after two failed calls and fails at once with UPSTREAM_UNAVAILABLE", async () => {
    const { circuit, transitions } = circuitSetup();
    const primary = fakeModel().alwaysThrow(unavailable());
    const { failedRun } = agentOn(circuit, { primary });

    await failedRun();
    await failedRun();
    // Two calls of 3 attempts each: the circuit counts calls, not attempts.
    expect(primary.callCount).toBe(6);
    expect(transitions).toEqual([{ label: "primary", to: "open" }]);

    const error = await failedRun();

    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(primary.callCount).toBe(6);
  });

  it("answers from the fallback model without calling the main model once its circuit is open", async () => {
    const { circuit } = circuitSetup();
    const primary = fakeModel().alwaysThrow(unavailable());
    const fallback = fakeModel();
    for (const text of ["pierwsza", "druga", "trzecia"]) answered(fallback, text);
    const { run } = agentOn(circuit, { primary, fallback });

    await run();
    await run();
    expect([primary.callCount, fallback.callCount]).toEqual([6, 2]);
    expect(circuit.state(primary)).toBe("open");

    const result = await run();

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer).toBe("trzecia");
    expect([primary.callCount, fallback.callCount]).toEqual([6, 3]);
    expect(circuit.state(fallback)).toBe("closed");
  });

  it("fails with UPSTREAM_UNAVAILABLE and calls no model when both circuits are open", async () => {
    const { circuit, transitions } = circuitSetup();
    const primary = fakeModel().alwaysThrow(unavailable());
    const fallback = fakeModel().alwaysThrow(unavailable());
    const { failedRun } = agentOn(circuit, { primary, fallback });

    await failedRun();
    await failedRun();
    expect([primary.callCount, fallback.callCount]).toEqual([6, 6]);
    expect(transitions).toEqual([
      { label: "primary", to: "open" },
      { label: "fallback", to: "open" },
    ]);

    const error = await failedRun();

    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect([primary.callCount, fallback.callCount]).toEqual([6, 6]);
  });

  it("closes the circuit when the provider answers the probe after openMs and calls the model again", async () => {
    const { circuit, clock, transitions } = circuitSetup();
    const primary = fakeModel();
    for (let attempt = 0; attempt < 6; attempt++) primary.respond(unavailable());
    answered(primary, "Dostawca wrócił");
    answered(primary, "Kolejna odpowiedź");
    const { run, failedRun } = agentOn(circuit, { primary });

    await failedRun();
    await failedRun();
    expect(circuit.state(primary)).toBe("open");
    clock.set(new Date(clock.now().getTime() + 60_000));

    const probe = await run();

    expect(finalizeSupportAnswer(probe, { canary: TEST_CANARY }).answer).toBe("Dostawca wrócił");
    expect(circuit.state(primary)).toBe("closed");
    expect(transitions.map((event) => event.to)).toEqual(["open", "half_open", "closed"]);

    const next = await run();

    expect(finalizeSupportAnswer(next, { canary: TEST_CANARY }).answer).toBe("Kolejna odpowiedź");
    expect(primary.callCount).toBe(8);
  });

  it("counts a timeout of a model attempt as a failure: the third run gets UPSTREAM_UNAVAILABLE without a model call", async () => {
    const { circuit } = circuitSetup();
    const primary = fakeModel().alwaysThrow(named("APIConnectionTimeoutError"));
    const { failedRun } = agentOn(circuit, { primary });

    const first = await failedRun();
    const second = await failedRun();
    expect([toAppError(first).code, toAppError(second).code]).toEqual([
      "RUN_TIMEOUT",
      "RUN_TIMEOUT",
    ]);
    // An SDK timeout of an attempt is retried, unlike a `TimeoutError`: 3 attempts per call.
    expect(primary.callCount).toBe(6);

    const error = await failedRun();

    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(primary.callCount).toBe(6);
  });

  it("does not open the circuit on a 401: with threshold 1 the model is called in every run", async () => {
    const { circuit, transitions } = circuitSetup(1);
    const primary = fakeModel().alwaysThrow(Object.assign(new Error("401"), { status: 401 }));
    const { failedRun } = agentOn(circuit, { primary });

    const first = await failedRun();
    const second = await failedRun();

    expect([toAppError(first).code, toAppError(second).code]).toEqual(["INTERNAL", "INTERNAL"]);
    expect(primary.callCount).toBe(2);
    expect(circuit.state(primary)).toBe("closed");
    expect(transitions).toEqual([]);
  });

  // The model call of an aborted run rejects with the reason of the run's signal. A `TimeoutError`
  // (RUN_TIMEOUT_MS) has the same code as a timeout of a model attempt, so only the aborted signal
  // tells the circuit that the provider did not fail: that row fails when the middleware does not
  // pass the run's signal. An `AbortError` is neutral by its code alone, so its row checks the
  // classification, not the signal.
  it.each([
    ["the client closes the stream", "AbortError"],
    ["RUN_TIMEOUT_MS passes", "TimeoutError"],
  ])(
    "does not open the circuit with threshold 1 when %s during a model call",
    async (_case, name) => {
      const { circuit, transitions } = circuitSetup(1);
      const controller = new AbortController();
      const starts = vi.fn();
      /** Aborts the run as the first model call starts. */
      class AbortOnStart extends BaseCallbackHandler {
        name = "abort_on_start";
        constructor() {
          super({ _awaitHandler: true });
        }
        override handleChatModelStart(): void {
          starts();
          controller.abort(new DOMException("Run ended", name));
        }
      }
      const primary = fakeModel().alwaysThrow(unavailable());
      const { agent } = agentOn(circuit, { primary });

      const error = await agent
        .invoke(userSays("x"), {
          context: TEST_CONTEXT,
          recursionLimit: RECURSION_LIMIT,
          signal: controller.signal,
          callbacks: [new AbortOnStart()],
        })
        .catch((e: unknown) => e);

      // The circuit got the rejection before the run did, so its state is final here.
      expect((error as Error).name).toBe(name);
      expect(starts).toHaveBeenCalledTimes(1);
      expect(circuit.state(primary)).toBe("closed");
      expect(transitions).toEqual([]);
    },
  );
});

describe("support agent with tool retry", () => {
  const ticketTurn = () =>
    fakeModel()
      .respondWithTools([askTicket("c1")])
      .respondWithTools([answerWith("Gotowe.", [])]);
  const ticketMessage = (messages: BaseMessage[]) =>
    messages.find((m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "c1");

  it("retries get_ticket after a plain error and gives the model the result", async () => {
    const repo = tickets();
    let calls = 0;
    const findById = vi.fn(async (tenantId: string, ticketId: string) => {
      calls++;
      if (calls === 1) throw new Error("connection reset");
      return repo.findById(tenantId, ticketId);
    });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: ticketTurn(),
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("Status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    const message = ticketMessage(result.messages);
    expect(message?.text).not.toContain("TOOL_ERROR");
    expect(message?.text).toContain('"status":"open"');
    expect(findById).toHaveBeenCalledTimes(2);
  });

  it("does not retry get_ticket after an AppError and gives the model TOOL_ERROR", async () => {
    const findById = vi.fn(async () => {
      throw new AppError("NOT_FOUND", "Ticket not found");
    });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: ticketTurn(),
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("Status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(ticketMessage(result.messages)?.text).toBe("TOOL_ERROR: get_ticket failed.");
    expect(findById).toHaveBeenCalledTimes(1);
  });

  it("does not retry get_ticket after an AbortError", async () => {
    const findById = vi.fn(async () => {
      throw new DOMException("Client closed", "AbortError");
    });
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: ticketTurn(),
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("Status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(ticketMessage(result.messages)?.text).toBe("TOOL_ERROR: get_ticket failed.");
    expect(findById).toHaveBeenCalledTimes(1);
  });

  it("gives the model TOOL_ERROR after the last failed retry of get_ticket", async () => {
    const findById = vi.fn(async () => {
      throw new Error("connection reset");
    });
    const onToolError = vi.fn();
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model: ticketTurn(),
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      onToolError,
      retryDelays: FAST_RETRY,
    });

    const result = await agent.invoke(userSays("Status T-1001?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(ticketMessage(result.messages)?.text).toBe("TOOL_ERROR: get_ticket failed.");
    expect(findById).toHaveBeenCalledTimes(3);
    expect(onToolError).toHaveBeenCalledTimes(1);
  });

  it("never retries request_refund", async () => {
    const audit = new InMemoryAuditLog();
    const repo = new InMemoryTicketRepository(seedTickets("t1"), audit);
    const recordRefund = vi.fn(async () => {
      throw new Error("connection reset");
    });
    const failingRepo = { findById: repo.findById.bind(repo), recordRefund };
    const refundWorkflow = createRefundWorkflow({
      tickets: failingRepo,
      audit,
      clock: new FixedClock(new Date("2026-12-06T10:00:00.000Z")),
      policy: REFUND_POLICY,
      onAuditError: () => {},
    });
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 5000)])
      .respondWithTools([answerWith("Nie udało się.", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: failingRepo,
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
      retryDelays: FAST_RETRY,
      refund: {
        refundWorkflow,
        policy: REFUND_POLICY,
        untrustedToolNames: new Set(),
        callbacks: [],
        recursionLimit: 25,
      },
    });

    const result = await agent.invoke(userSays("Zwróć 50 zł za T-1001"), {
      configurable: { thread_id: "c1" },
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    const message = result.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(message?.text).toBe("TOOL_ERROR: request_refund failed.");
    expect(recordRefund).toHaveBeenCalledTimes(1);
  });
});

/** Text of the last employee message the model got in call `index`. */
const humanTextOfCall = (model: ReturnType<typeof fakeModel>, index: number) =>
  (model.calls[index]?.messages ?? []).findLast((m) => HumanMessage.isInstance(m))?.text;

/** Every message text the model got in call `index`, joined. */
const allTextOfCall = (model: ReturnType<typeof fakeModel>, index: number) =>
  (model.calls[index]?.messages ?? []).map((m) => m.text).join("\n");

describe("support agent with PII redaction", () => {
  const replyOnce = () => fakeModel().respondWithTools([answerWith("Ok.", [])]);
  const askAgent = async (text: string) => {
    const model = replyOnce();
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });
    await agent.invoke(userSays(text), { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT });
    return humanTextOfCall(model, 0);
  };

  it("redacts an e-mail in the employee message before the first model call", async () =>
    expect(await askAgent("napisz do jan@example.com")).toBe("napisz do [REDACTED_EMAIL]"));

  it("masks a Luhn-valid card number to its last 4 digits", async () =>
    expect(await askAgent("karta 4111 1111 1111 1111")).toBe("karta ****-****-****-1111"));

  it("keeps a PL IBAN and a PL phone number away from the model", async () => {
    const text = await askAgent("IBAN PL61 1090 1014 0000 0712 1981 2874, tel. +48 600 700 800");

    expect(text).toBe("IBAN [REDACTED_IBAN_PL], tel. [REDACTED_PHONE_PL]");
  });

  it("leaves ticket ids and amounts unchanged", async () =>
    expect(await askAgent("Zwrot 125,00 zł za T-1001")).toBe("Zwrot 125,00 zł za T-1001"));

  it("redacts an e-mail in the subject that get_ticket returns before the next model call", async () => {
    const repo = new InMemoryTicketRepository([
      {
        id: "T-1003",
        tenantId: "t1",
        subject: "Proszę o kontakt: anna.nowak@example.com",
        status: "open",
        orderTotalMinor: 12500,
        refunds: [],
        createdAt: new Date("2026-11-01T09:00:00.000Z"),
      },
    ]);
    const model = fakeModel()
      .respondWithTools([{ name: TOOL_NAMES.getTicket, args: { ticketId: "T-1003" }, id: "c1" }])
      .respondWithTools([answerWith("Gotowe.", [])]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: repo,
      retriever: staticRetriever(),
    });

    await agent.invoke(userSays("Status T-1003?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    const seen = allTextOfCall(model, 1);
    expect(seen).not.toContain("anna.nowak@example.com");
    expect(seen).toContain("Proszę o kontakt: [REDACTED_EMAIL]");
    expect(seen).toContain('"id":"T-1003"');
    expect(seen).toContain('"orderTotalMinor":12500');
  });

  // The phone rule also matches a 9-digit amount. The amount is gone from the employee message,
  // so the refund is not one the employee ordered and waits for a human, even under a high limit.
  it("makes a refund of 100 000 000 zł wait for approval after the phone rule hits the amount", async () => {
    const model = fakeModel().respondWithTools([refundCall("r1", 10_000_000_000)]);
    const highLimits = { autoApproveLimitMinor: 20_000_000_000, maxAmountMinor: 20_000_000_000 };
    const { agent, config, refunds } = refundSetup(model, highLimits);

    const result = await agent.invoke(userSays("Zwróć 100 000 000 zł za T-1001"), config);

    expect(humanTextOfCall(model, 0)).toBe("Zwróć [REDACTED_PHONE_PL] zł za T-1001");
    expect(result.__interrupt__).toHaveLength(1);
    expect(await refunds()).toEqual([]);
  });

  it("ends a run with the full stack, three get_ticket calls and an answer within the default RECURSION_LIMIT", async () => {
    const model = fakeModel()
      .respondWithTools([askTicket("g1")])
      .respondWithTools([askTicket("g2")])
      .respondWithTools([askTicket("g3")])
      .respondWithTools([answerWith("T-1001 jest otwarty", [], "a1")]);
    const audit = new InMemoryAuditLog();
    const repo = new InMemoryTicketRepository(seedTickets("t1"), audit);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      fallbackModel: fakeModel(),
      tickets: repo,
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
      refund: {
        refundWorkflow: createRefundWorkflow({
          tickets: repo,
          audit,
          clock: new FixedClock(new Date("2026-12-06T10:00:00.000Z")),
          policy: REFUND_POLICY,
          onAuditError: () => {},
        }),
        policy: REFUND_POLICY,
        untrustedToolNames: new Set(),
        callbacks: [],
        recursionLimit: 25,
      },
    });

    const result = await agent.invoke(userSays("Status T-1001?"), {
      configurable: { thread_id: "steps" },
      context: TEST_CONTEXT,
      recursionLimit: testEnv().RECURSION_LIMIT,
    });

    expect([
      finalizeSupportAnswer(result, { canary: TEST_CANARY }).answer,
      model.callCount,
    ]).toEqual(["T-1001 jest otwarty", 4]);
  });

  it("keeps the sources of a knowledge base result with an e-mail, so its citation stays valid", async () => {
    const [zwroty] = DEFAULT_KB_CHUNKS;
    if (zwroty === undefined) throw new Error("no default chunk");
    const chunk: ScoredChunk = {
      ...zwroty,
      text: "Masz 14 dni na zwrot. Pytania: zwroty@example.com",
    };
    const model = fakeModel()
      .respondWithTools([search("zwrot towaru", "call_1")])
      .respondWithTools([answerWith("Masz 14 dni [S1].", ["S1"], "call_2")]);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever([chunk]),
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), {
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    });

    expect(allTextOfCall(model, 1)).not.toContain("zwroty@example.com");
    expect(allTextOfCall(model, 1)).toContain("Pytania: [REDACTED_EMAIL]");
    expect([...collectTurnSources(result.messages).keys()]).toEqual(["S1"]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: "Masz 14 dni [S1].",
      citations: [ZWROTY],
      needsHuman: false,
      warnings: [],
    });
  });

  it("keeps status error of a rejected refund whose note has an e-mail", async () => {
    const model = fakeModel()
      .respondWithTools([refundCall("r1", 25000)])
      .respondWithTools([
        answerWith("Wysłałem prośbę o zwrot 250 zł dla T-1001; musi go zatwierdzić pracownik.", []),
      ]);
    const { agent, config, refunds, pending, resume } = refundSetup(model);
    await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);
    const approval = await onlyPending(pending);

    const result = await resume(approval.interruptId, {
      type: "reject",
      message: "Odrzucone, napisz do jan@example.com",
    });

    const rejected = result.messages.find(
      (m): m is ToolMessage => ToolMessage.isInstance(m) && m.tool_call_id === "r1",
    );
    expect(rejected?.text).toBe("Odrzucone, napisz do [REDACTED_EMAIL]");
    expect(rejected?.status).toBe("error");
    expect(await refunds()).toEqual([]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      needsHuman: true,
      warnings: ["PENDING_REFUND_CLAIM"],
    });
  });

  it("keeps additional_kwargs and the id of a redacted employee message", async () => {
    const model = replyOnce();
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(
      {
        messages: [
          new HumanMessage({
            content: "napisz do jan@example.com",
            id: "h1",
            additional_kwargs: { source: "panel" },
          }),
        ],
      },
      { context: TEST_CONTEXT, recursionLimit: RECURSION_LIMIT },
    );

    const human = result.messages.find((m) => HumanMessage.isInstance(m));
    expect([human?.id, human?.text, human?.additional_kwargs]).toEqual([
      "h1",
      "napisz do [REDACTED_EMAIL]",
      { source: "panel" },
    ]);
  });
});

describe("support agent with the run token budget", () => {
  /** A model reply with tool calls that used `tokens` tokens (`fakeModel` sets no usage itself). */
  const replyWithUsage = (
    toolCall: { name: string; args: Record<string, unknown>; id: string },
    tokens: number,
  ) =>
    new AIMessage<StandardMessageStructure>({
      content: "",
      tool_calls: [{ ...toolCall, type: "tool_call" }],
      usage_metadata: { input_tokens: tokens - 100, output_tokens: 100, total_tokens: tokens },
    });

  /** The full stack as the core builds it for conversations, with a budget of 1000 tokens. */
  function budgetSetup(model: ReturnType<typeof fakeModel>) {
    const transitions: Array<{ label: string; to: CircuitState }> = [];
    const circuit = createCircuit({
      failureThreshold: 1,
      openMs: 60_000,
      clock: new FixedClock(new Date("2026-12-08T10:00:00.000Z")),
      onTransition: (event) => transitions.push(event),
    });
    const fallback = fakeModel().respondWithTools([answerWith("Odpowiedź zapasowa", [])]);
    const onExceeded = vi.fn();
    const audit = new InMemoryAuditLog();
    const repo = new InMemoryTicketRepository(seedTickets("t1"), audit);
    const agent = createSupportAgent({
      canary: TEST_CANARY,
      model,
      fallbackModel: fallback,
      circuit,
      tickets: repo,
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
      retryDelays: FAST_RETRY,
      runTokenBudget: { maxTokens: 1000, onExceeded },
      refund: {
        refundWorkflow: createRefundWorkflow({
          tickets: repo,
          audit,
          clock: new FixedClock(new Date("2026-12-06T10:00:00.000Z")),
          policy: REFUND_POLICY,
          onAuditError: () => {},
        }),
        policy: REFUND_POLICY,
        untrustedToolNames: new Set(),
        callbacks: [],
        recursionLimit: 25,
      },
    });
    const config = {
      configurable: { thread_id: "budget" },
      context: TEST_CONTEXT,
      recursionLimit: RECURSION_LIMIT,
    };
    const refunds = async () => (await repo.findById("t1", "T-1001"))?.refunds ?? [];
    return { agent, config, circuit, transitions, fallback, onExceeded, refunds };
  }

  it("stops the turn after 2 model calls with the budget text, without the fallback model and with the circuit closed", async () => {
    const model = fakeModel()
      .respond(replyWithUsage(askTicket("g1"), 600))
      .respond(replyWithUsage(askTicket("g2"), 600))
      .respondWithTools([answerWith("nie powinno paść", [])]);
    const { agent, config, circuit, transitions, fallback, onExceeded } = budgetSetup(model);

    const result = await agent.invoke(userSays("Status T-1001?"), config);

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: RUN_BUDGET_ANSWER_TEXT,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
    });
    expect(result.structuredResponse).toBeUndefined();
    expect([model.callCount, fallback.callCount]).toEqual([2, 0]);
    expect(circuit.state(model)).toBe("closed");
    expect(transitions).toEqual([]);
    expect(onExceeded).toHaveBeenCalledTimes(1);
    // The agent overwrites `name` of the returned message; the marker in additional_kwargs stays.
    const last = result.messages.at(-1);
    expect(last?.name).toBe("support");
    expect(last === undefined ? undefined : runBudgetReason(last)).toBe("turn");
  });

  it("answers the next turn of the thread as usual after a stopped one", async () => {
    const model = fakeModel()
      .respond(replyWithUsage(askTicket("g1"), 600))
      .respond(replyWithUsage(askTicket("g2"), 600))
      .respond(replyWithUsage(answerWith("T-1001 jest otwarty", [], "a1"), 600));
    const { agent, config } = budgetSetup(model);
    await agent.invoke(userSays("Status T-1001?"), config);

    const second = await agent.invoke(userSays("A teraz?"), config);

    expect(finalizeSupportAnswer(second, { canary: TEST_CANARY })).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    expect(model.callCount).toBe(3);
  });

  it("ends a turn whose first model call used the budget with the long-thread text", async () => {
    const model = fakeModel().respond(replyWithUsage(askTicket("g1"), 1000));
    const { agent, config, onExceeded } = budgetSetup(model);

    const result = await agent.invoke(userSays("Status T-1001?"), config);

    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toMatchObject({
      answer: THREAD_TOO_LONG_ANSWER_TEXT,
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
    });
    expect(model.callCount).toBe(1);
    expect(onExceeded.mock.calls).toEqual([
      [expect.objectContaining({ usedTokens: 1000, modelCalls: 1, reason: "thread" })],
    ]);
  });

  it("makes the approved refund and then says so instead of calling the model, when the budget was used before the decision", async () => {
    const model = fakeModel().respond(replyWithUsage(refundCall("r1", 25000), 1200));
    const { agent, config, refunds } = budgetSetup(model);
    const first = await agent.invoke(userSays("Zwróć 250 zł dla T-1001"), config);
    expect(first.__interrupt__).toHaveLength(1);
    const approval = await onlyPending(() => getPendingApprovals(agent, config));

    const result = await agent.invoke(
      new Command({ resume: { [approval.interruptId]: { type: "approve" } } }),
      config,
    );

    expect(await refunds()).toEqual([
      expect.objectContaining({ amountMinor: 25000, approvedBy: "human" }),
    ]);
    expect(finalizeSupportAnswer(result, { canary: TEST_CANARY })).toEqual({
      answer: RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT,
      citations: [],
      needsHuman: true,
      warnings: ["NO_STRUCTURED_RESPONSE", "RUN_TOKEN_BUDGET"],
    });
    expect(model.callCount).toBe(1);
  });
});
