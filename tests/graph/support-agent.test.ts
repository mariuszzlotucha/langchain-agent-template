import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it, vi } from "vitest";
import { InMemoryTicketRepository } from "../../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { finalizeSupportAnswer } from "../../src/agents/support/finalize.js";
import { streamSupportAgent } from "../../src/agents/support/stream.js";
import { createSupportAgent } from "../../src/agents/support/support.agent.js";
import {
  SUPPORT_ANSWER_MAX_CHARS,
  SUPPORT_ANSWER_TOOL,
} from "../../src/agents/support/support.schema.js";
import { toAppError } from "../../src/errors/app-error.js";
import { SUPPORT_LIMITS } from "../../src/middleware/stack.js";
import { createLogger } from "../../src/observability/logger.js";
import { createUsageRecorder } from "../../src/observability/model-usage.js";
import type { ScoredChunk } from "../../src/ports/vector-index.js";
import { collectTurnSources } from "../../src/retrieval/citations.js";
import { createMultiQueryTransform } from "../../src/retrieval/query-transforms.js";
import { createRetriever } from "../../src/retrieval/retriever.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../fakes/counting-embeddings.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../fakes/static-vector-index.js";
import { staticRetriever } from "../support/kb-retriever.js";
import { TEST_CONTEXT } from "../support/test-identity.js";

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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
    });

    expect(finalizeSupportAnswer(result)).toEqual({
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
  // the run with that answer, and get_ticket never runs. Only the prompt guards against it (T26).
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
      model,
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Jaki jest status T-1001?"), {
      context: TEST_CONTEXT,
    });

    expect(finalizeSupportAnswer(result)).toEqual({
      answer: "T-1001 jest otwarty",
      citations: [],
      needsHuman: false,
      warnings: [],
    });
    expect(model.callCount).toBe(1);
    expect(findById).not.toHaveBeenCalled();
  });

  it("sends the system prompt naming the tools and support_answer to the first model call", async () => {
    const model = fakeModel().respond(new AIMessage("hej"));
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    await agent.invoke(userSays("hej"), { context: TEST_CONTEXT });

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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const result = await agent.invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: 25 });

    expect([finalizeSupportAnswer(result), model.callCount]).toEqual([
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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const result = await agent.invoke(userSays("x"), { context: TEST_CONTEXT });

    expect([finalizeSupportAnswer(result).answer, model.callCount]).toEqual(["a3", 2]);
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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const error = await agent
      .invoke(userSays("x"), { context: TEST_CONTEXT, recursionLimit: 100 })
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
      model,
      tickets: tickets(),
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
      limits: { modelRunLimit: 2 },
    });
    const config = { configurable: { thread_id: "t" }, context: TEST_CONTEXT };

    const error = await agent.invoke(userSays("a"), config).catch((e: unknown) => e);
    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");

    const second = await agent.invoke(userSays("b"), config);
    expect([second.messages.at(-1)?.text, model.callCount]).toEqual(["druga tura", 3]);
  });

  it("ends an endless get_ticket loop with RUN_LIMIT_EXCEEDED at default limits", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: 25 })
      .catch((e: unknown) => e);

    expect(toAppError(error).code).toBe("RUN_LIMIT_EXCEEDED");
    // recursionLimit 25 ends the run after 5 model calls, before modelRunLimit 8 (ustalenie 55).
    expect({ name: (error as Error).name, modelCalls: model.callCount }).toEqual({
      name: "GraphRecursionError",
      modelCalls: 5,
    });
  });

  it("ends an endless get_ticket loop at the model call limit when recursionLimit is raised", async () => {
    const model = fakeModel();
    for (let i = 0; i < 40; i++) model.respondWithTools([askTicket(`loop${i}`)]);
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const error = await agent
      .invoke(userSays("pętla"), { context: TEST_CONTEXT, recursionLimit: 100 })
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
      model,
      tickets: { findById, recordRefund: notUsed },
      retriever: staticRetriever(),
      checkpointer: new MemorySaver(),
    });
    const thread = { configurable: { thread_id: "cut" }, context: TEST_CONTEXT };

    const aborted = await agent
      .invoke(userSays("Status T-1001?"), { ...thread, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(aborted).toBeInstanceOf(Error);

    const second = await agent.invoke(userSays("Jesteś tam?"), thread);

    expect(finalizeSupportAnswer(second).answer).toBe("dalej");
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
      model: scenarioOne(),
      tickets: tickets(),
      retriever: staticRetriever(),
    });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), { context: TEST_CONTEXT });

    expect(finalizeSupportAnswer(result)).toEqual({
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
    });
    const agent = createSupportAgent({ model: scenarioOne(), tickets: tickets(), retriever });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), { context: TEST_CONTEXT });

    expect(finalizeSupportAnswer(result)).toEqual({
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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), { context: TEST_CONTEXT });

    expect(finalizeSupportAnswer(result)).toMatchObject({
      citations: [],
      needsHuman: true,
      warnings: ["UNKNOWN_CITATION"],
    });
  });

  it("asks for a human when the search finds nothing", async () => {
    const model = fakeModel()
      .respondWithTools([search("zwrot towaru", "call_1")])
      .respondWithTools([answerWith("Nie wiem.", [])]);
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever([]) });

    const result = await agent.invoke(userSays("Ile mam dni na zwrot?"), { context: TEST_CONTEXT });

    expect(finalizeSupportAnswer(result)).toMatchObject({
      needsHuman: true,
      warnings: ["NO_RELEVANT_CONTEXT"],
    });
  });

  it("keeps needsHuman from the model for an answer without a search", async () => {
    const model = fakeModel().respondWithTools([answerWith("Dzień dobry!", [])]);
    const agent = createSupportAgent({ model, tickets: tickets(), retriever: staticRetriever() });

    const result = await agent.invoke(userSays("Cześć"), { context: TEST_CONTEXT });

    expect(finalizeSupportAnswer(result)).toMatchObject({ needsHuman: false, warnings: [] });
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
    const agent = createSupportAgent({ model, tickets: tickets(), retriever });

    const result = await agent.invoke(userSays("Zwrot i dostawa?"), { context: TEST_CONTEXT });

    expect([...collectTurnSources(result.messages).keys()]).toEqual(["S1", "S21"]);
    const final = finalizeSupportAnswer(result);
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
    });
    const agent = createSupportAgent({
      model,
      tickets: tickets(),
      retriever,
      checkpointer: new MemorySaver(),
    });
    const thread = { configurable: { thread_id: "two-turns" }, context: TEST_CONTEXT };

    const first = await agent.invoke(userSays("Ile mam dni na zwrot?"), thread);
    expect(finalizeSupportAnswer(first).citations).toEqual([ZWROTY]);

    const second = await agent.invoke(userSays("A dostawa?"), thread);

    const turnTwoResult = second.messages.find(
      (m) => ToolMessage.isInstance(m) && m.tool_call_id === "turn2_search",
    );
    expect(turnTwoResult?.text).toContain('id="S21"');
    expect(turnTwoResult?.text).not.toContain('id="S1"');
    const final = finalizeSupportAnswer(second);
    expect(final.warnings).toEqual([]);
    expect(final.citations.map((c) => [c.id, c.sourceId])).toEqual([
      ["S1", "zwroty.md"],
      ["S21", "dostawa.md"],
    ]);
  });

  it("gives the same citations through streamSupportAgent", async () => {
    const logger = createLogger({ LOG_LEVEL: "fatal" });
    const agent = createSupportAgent({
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
      { agent, spec: "test:m", usage, callbacks: [], logger },
      "Ile mam dni na zwrot?",
      {
        signal: new AbortController().signal,
        recursionLimit: 25,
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
