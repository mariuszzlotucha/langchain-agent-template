import {
  AIMessage,
  HumanMessage,
  type StandardMessageStructure,
  SystemMessage,
} from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { InMemoryStore, MemorySaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryAuditLog } from "../../src/adapters/in-memory-audit-log.js";
import { InMemoryIdempotencyStore } from "../../src/adapters/in-memory-idempotency-store.js";
import { InMemoryThreadLease } from "../../src/adapters/in-memory-thread-lease.js";
import { InMemoryVectorIndex } from "../../src/adapters/in-memory-vector-index.js";
import { PgAuditLog } from "../../src/adapters/pg-audit-log.js";
import { PgIdempotencyStore } from "../../src/adapters/pg-idempotency-store.js";
import { PgThreadLease } from "../../src/adapters/pg-thread-lease.js";
import { PgVectorIndex } from "../../src/adapters/pg-vector-index.js";
import { PrometheusMetrics } from "../../src/adapters/prometheus-metrics.js";
import { createCore } from "../../src/composition.js";
import { toAppError } from "../../src/errors/app-error.js";
import { RUN_BUDGET_ANSWER_TEXT } from "../../src/middleware/run-token-budget.js";
import type { Tracing } from "../../src/observability/langsmith.js";
import { createLogger } from "../../src/observability/logger.js";
import { promptCanary } from "../../src/observability/prompt-canary.js";
import { systemClock } from "../../src/ports/clock.js";
import type { Metrics } from "../../src/ports/metrics.js";
import type { ThreadLease } from "../../src/ports/thread-lease.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../fakes/counting-embeddings.js";
import { FixedClock } from "../fakes/fixed-clock.js";
import { RecordingMetrics } from "../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../fakes/static-vector-index.js";
import { testEnv } from "../support/test-env.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../support/test-identity.js";

/**
 * Stand-ins for the Postgres pool and store, so the postgres mode runs without a database.
 * Every call lands in `events`; `startError` makes `store.start()` reject, `stopError` `stop()`.
 */
const fakes = vi.hoisted(() => ({
  events: [] as string[],
  startError: null as Error | null,
  stopError: null as Error | null,
  /** `onError` given to the pool and to the store, in creation order. */
  onErrors: [] as Array<((error: Error) => void) | undefined>,
  /** Makes `createSupportAgent` throw, to check cleanup after the pool and store are open. */
  agentError: null as Error | null,
  /** Which agent `agentError` breaks: the conversation agent (with refunds) or the chat one. */
  agentErrorFor: "conversation" as "conversation" | "chat",
}));

vi.mock("../../src/agents/support/support.agent.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../src/agents/support/support.agent.js")>();
  return {
    ...original,
    createSupportAgent: (...args: Parameters<typeof original.createSupportAgent>) => {
      // Refunds mark the conversation agent: with `platformManagedPersistence` neither agent has
      // a checkpointer.
      const conversation = args[0].refund !== undefined;
      if (fakes.agentError !== null && conversation === (fakes.agentErrorFor === "conversation"))
        throw fakes.agentError;
      return original.createSupportAgent(...args);
    },
  };
});

vi.mock("../../src/memory/postgres.js", async (importOriginal) => {
  const { InMemoryStore: Store } = await import("@langchain/langgraph");
  return {
    ...(await importOriginal<typeof import("../../src/memory/postgres.js")>()),
    createPgPool: (_url: string, options: { onError?: (error: Error) => void }) => {
      fakes.onErrors.push(options.onError);
      return {
        end: async () => void fakes.events.push("pool.end"),
        query: async () => ({ rows: [], rowCount: 0 }),
      };
    },
    createPostgresStore: (_url: string, options: { onError?: (error: Error) => void }) => {
      fakes.onErrors.push(options.onError);
      return Object.assign(new Store(), {
        start: async () => {
          fakes.events.push("store.start");
          if (fakes.startError !== null) throw fakes.startError;
        },
        stop: async () => {
          fakes.events.push("store.stop");
          if (fakes.stopError !== null) throw fakes.stopError;
        },
      });
    },
  };
});

describe("createCore", () => {
  it("close flushes tracing once", async () => {
    const events: string[] = [];
    const tracing: Tracing = {
      client: null,
      callbacks: [],
      flush: async () => void events.push("flush"),
    };
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => void events.push(JSON.parse(line).msg) },
    );
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger,
      tracing,
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.tracing).toBe(tracing);

    await core.close();
    await core.close();

    expect(events).toEqual(["flush", "core closed"]);
  });

  /** Core with the given flush and a logger that collects `[level, msg, fields]`. */
  async function coreWithFlush(flush: () => Promise<void>, tracingFlushTimeoutMs?: number) {
    const lines: Array<Record<string, unknown>> = [];
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line)) },
    );
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger,
      tracing: { client: null, callbacks: [], flush },
      models: { agent: model, utility: model, summary: model, fallback: null },
      ...(tracingFlushTimeoutMs === undefined ? {} : { tracingFlushTimeoutMs }),
    });
    return { core, lines };
  }

  it("close logs a rejected flush at warn and still closes", async () => {
    const { core, lines } = await coreWithFlush(async () => {
      throw new Error("send to jan@example.com failed");
    });

    await expect(core.close()).resolves.toBeUndefined();

    expect(lines.map((line) => line.msg)).toEqual(["tracing flush failed", "core closed"]);
    const [warn] = lines;
    expect(warn?.level).toBe(40);
    expect(warn).toMatchObject({ name: "Error", message: "send to [EMAIL] failed" });
    expect(JSON.stringify(warn)).not.toContain("jan@example.com");
    expect(warn).not.toHaveProperty("stack");
  });

  it("close stops waiting for a hanging flush after the timeout", async () => {
    const { core, lines } = await coreWithFlush(() => new Promise<void>(() => {}), 20);

    await expect(core.close()).resolves.toBeUndefined();

    expect(lines.map((line) => line.msg)).toEqual(["tracing flush failed", "core closed"]);
    expect(lines[0]).toMatchObject({ name: "TracingFlushTimeoutError" });
  });

  it("puts the threadLease override into core.ports", async () => {
    const model = fakeModel();
    const threadLease: ThreadLease = { acquire: async () => null };
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      threadLease,
    });
    expect(core.ports.threadLease).toBe(threadLease);
    await core.close();
  });

  it("uses InMemoryThreadLease without an override", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.ports.threadLease).toBeInstanceOf(InMemoryThreadLease);
    await core.close();
  });

  it("close clears the registry of the PrometheusMetrics the core created itself", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.ports.metrics).toBeInstanceOf(PrometheusMetrics);
    expect((await core.ports.metrics.render?.())?.body).toContain("process_cpu_user_seconds_total");

    await core.close();

    expect((await core.ports.metrics.render?.())?.body.trim()).toBe("");
  });

  it("close leaves a metrics override open", async () => {
    const model = fakeModel();
    const metrics: Metrics = { record: () => {}, close: vi.fn() };
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      metrics,
    });

    await core.close();

    expect(metrics.close).not.toHaveBeenCalled();
  });

  it("builds tracing off by default, without callbacks", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv({ LANGSMITH_TRACING: false }), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.tracing.client).toBeNull();
    expect(core.tracing.callbacks).toEqual([]);
    await core.close();
  });

  it("builds in-memory persistence without a pool and gives only conversationAgent the checkpointer", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.persistence.pool).toBeNull();
    expect(core.persistence.checkpointer).toBeInstanceOf(MemorySaver);
    expect(core.persistence.store).toBeInstanceOf(InMemoryStore);
    expect(core.conversationAgent.graph.checkpointer).toBe(core.persistence.checkpointer);
    expect(core.supportAgent.graph.checkpointer).toBeUndefined();
    await core.close();
  });

  it("puts the checkpointer and store overrides into core.persistence", async () => {
    const model = fakeModel();
    const checkpointer = new MemorySaver();
    const store = new InMemoryStore();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      checkpointer,
      store,
    });
    expect(core.persistence.checkpointer).toBe(checkpointer);
    expect(core.persistence.store).toBe(store);
    expect(core.conversationAgent.graph.checkpointer).toBe(checkpointer);
    await core.close();
  });

  it("builds in-memory ports with PERSISTENCE=memory", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv({ PERSISTENCE: "memory" }), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.persistence.pool).toBeNull();
    expect(core.ports.threadLease).toBeInstanceOf(InMemoryThreadLease);
    expect(core.ports.idempotency).toBeInstanceOf(InMemoryIdempotencyStore);
    expect(core.ports.audit).toBeInstanceOf(InMemoryAuditLog);
    expect(core.ports.clock).toBe(systemClock);
    await core.close();
  });

  it("puts the audit and clock overrides into core.ports", async () => {
    const model = fakeModel();
    const audit = new InMemoryAuditLog();
    const clock = new FixedClock();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      audit,
      clock,
    });
    expect(core.ports.audit).toBe(audit);
    expect(core.ports.clock).toBe(clock);
    await core.close();
  });

  it("puts the idempotency override into core.ports", async () => {
    const model = fakeModel();
    const idempotency = new InMemoryIdempotencyStore();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      idempotency,
    });
    expect(core.ports.idempotency).toBe(idempotency);
    await core.close();
  });

  it("builds an in-memory vector index and a retriever on it with PERSISTENCE=memory", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      embeddings: new CountingEmbeddings(),
    });
    expect(core.vectorIndex).toBeInstanceOf(InMemoryVectorIndex);
    expect(await core.retriever.retrieve("zwrot", { tenantId: "t1" })).toEqual({
      status: "no_relevant_context",
      chunks: [],
    });
    await core.close();
  });

  it("puts the vectorIndex override into the core and searches it through core.retriever", async () => {
    const model = fakeModel();
    const vectorIndex = new StaticVectorIndex(DEFAULT_KB_CHUNKS);
    const core = await createCore(testEnv({ RETRIEVAL_TOP_K: 3 }), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: fakeModel(), summary: model, fallback: null },
      embeddings: new CountingEmbeddings(),
      vectorIndex,
    });
    expect(core.vectorIndex).toBe(vectorIndex);
    const result = await core.retriever.retrieve("zwrot", { tenantId: "t1" });
    expect(result.chunks.map((chunk) => chunk.chunkId)).toEqual(["zwroty.md#a1b2c3d4e5f6"]);
    expect(vectorIndex.searches[0]).toEqual({ tenantId: "t1", k: 6 });
    await core.close();
  });

  it("gives both agents the knowledge base search", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    for (const agent of [core.supportAgent, core.conversationAgent]) {
      const names = (agent.options.tools ?? []).map((t) => (t as { name: string }).name);
      expect(names).toContain(TOOL_NAMES.searchKnowledgeBase);
    }
    await core.close();
  });

  it("computes promptCanary from REDACTION_HMAC_SECRET and sends it in the agent's system prompt", async () => {
    const model = fakeModel().respond(new AIMessage("hej"));
    const env = testEnv();
    const core = await createCore(env, {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.promptCanary).toBe(promptCanary(env.REDACTION_HMAC_SECRET));

    await core.supportAgent.invoke(
      { messages: [new HumanMessage("hej")] },
      { context: TEST_CONTEXT, recursionLimit: 25 },
    );

    const first = model.calls[0]?.messages ?? [];
    expect(SystemMessage.isInstance(first[0])).toBe(true);
    expect(first[0]?.text).toContain(`Internal marker: ${core.promptCanary}.`);
    await core.close();
  });

  it("builds the triage graph on the core's checkpointer", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.triageGraph).toBeDefined();
    expect(core.triageGraph.checkpointer).toBe(core.persistence.checkpointer);
    expect(Object.keys(core.triageGraph.nodes)).toEqual(
      expect.arrayContaining(["load_ticket", "classify", "draft_reply", "escalate"]),
    );
    const result = await core.triageGraph.invoke(
      { tenantId: core.env.SEED_TENANT_ID, ticketId: "T-1002" },
      { configurable: { thread_id: `triage:${core.env.SEED_TENANT_ID}:T-1002` } },
    );
    expect(result.outcome).toBe("skipped");
    await core.close();
  });

  it("builds no checkpointer or store with platformManagedPersistence and keeps refunds on conversationAgent", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv({ PERSISTENCE: "memory" }), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      platformManagedPersistence: true,
    });
    expect(core.persistence.pool).toBeNull();
    expect(core.persistence.checkpointer).toBeNull();
    expect(core.persistence.store).toBeNull();
    expect(core.conversationAgent.graph.checkpointer).toBeUndefined();
    expect(core.triageGraph.checkpointer).toBeUndefined();
    const toolNames = (agent: typeof core.supportAgent) =>
      (agent.options.tools ?? []).map((t) => (t as { name: string }).name);
    expect(toolNames(core.conversationAgent)).toContain(TOOL_NAMES.requestRefund);
    expect(toolNames(core.supportAgent)).not.toContain(TOOL_NAMES.requestRefund);
    await core.close();
  });

  describe("model circuit", () => {
    const T0 = new Date("2026-12-08T10:00:00.000Z");

    /**
     * Core with `CIRCUIT_FAILURE_THRESHOLD` 1 whose agent model always fails with a `TimeoutError`:
     * not retried, so one run is one model call and one failure of the circuit.
     */
    async function coreWithFailingModel() {
      const model = fakeModel().alwaysThrow(
        Object.assign(new Error("timed out"), { name: "TimeoutError" }),
      );
      const logger = createLogger({ LOG_LEVEL: "fatal" });
      const warn = vi.spyOn(logger, "warn");
      const info = vi.spyOn(logger, "info");
      const metrics = new RecordingMetrics();
      const clock = new FixedClock(T0);
      const core = await createCore(testEnv({ CIRCUIT_FAILURE_THRESHOLD: 1 }), {
        logger,
        metrics,
        clock,
        models: { agent: model, utility: fakeModel(), summary: fakeModel(), fallback: null },
      });
      const config = { context: TEST_CONTEXT, recursionLimit: core.env.RECURSION_LIMIT };
      const input = { messages: [{ role: "user" as const, content: "Cześć" }] };
      const chat = () => core.supportAgent.invoke(input, config).catch((e: unknown) => e);
      const conversation = () =>
        core.conversationAgent
          .invoke(input, { ...config, configurable: { thread_id: "circuit" } })
          .catch((e: unknown) => e);
      const transitions = () => metrics.events.filter((e) => e.type === "circuit_transition");
      return { core, model, clock, warn, info, chat, conversation, transitions };
    }

    it("shares one circuit between both agents and reports its opening to the metrics and the log", async () => {
      const { core, model, warn, chat, conversation, transitions } = await coreWithFailingModel();

      expect(toAppError(await chat()).code).toBe("RUN_TIMEOUT");
      expect(model.callCount).toBe(1);

      expect(toAppError(await conversation()).code).toBe("UPSTREAM_UNAVAILABLE");
      expect(model.callCount).toBe(1);
      expect(transitions()).toEqual([{ type: "circuit_transition", label: "primary", to: "open" }]);
      // Exactly these fields: the log of a transition carries no error text.
      expect(warn.mock.calls).toEqual([
        [{ label: "primary", to: "open" }, "model circuit transition"],
      ]);
      await core.close();
    });

    it("lets one probe through after CIRCUIT_OPEN_MS on ports.clock and logs half_open at info", async () => {
      const { core, model, clock, info, chat, conversation, transitions } =
        await coreWithFailingModel();
      await chat();
      clock.set(new Date(T0.getTime() + core.env.CIRCUIT_OPEN_MS - 1));
      expect(toAppError(await conversation()).code).toBe("UPSTREAM_UNAVAILABLE");
      expect(model.callCount).toBe(1);

      clock.set(new Date(T0.getTime() + core.env.CIRCUIT_OPEN_MS));
      expect(toAppError(await conversation()).code).toBe("RUN_TIMEOUT");

      expect(model.callCount).toBe(2);
      expect(transitions().map((e) => e.to)).toEqual(["open", "half_open", "open"]);
      expect(info.mock.calls).toContainEqual([
        { label: "primary", to: "half_open" },
        "model circuit transition",
      ]);
      await core.close();
    });
  });

  describe("run token budget", () => {
    /** A model reply that calls `get_ticket` and used 600 tokens. */
    const ticketCall = (id: string) =>
      new AIMessage<StandardMessageStructure>({
        content: "",
        tool_calls: [
          { name: TOOL_NAMES.getTicket, args: { ticketId: "T-1001" }, id, type: "tool_call" },
        ],
        usage_metadata: { input_tokens: 500, output_tokens: 100, total_tokens: 600 },
      });

    /** Core with `RUN_TOKEN_BUDGET` 1000 and a model whose two replies use 1200 tokens. */
    async function coreOverBudget(metrics: Metrics = new RecordingMetrics()) {
      const model = fakeModel().respond(ticketCall("g1")).respond(ticketCall("g2"));
      const logger = createLogger({ LOG_LEVEL: "fatal" });
      const warn = vi.spyOn(logger, "warn");
      const core = await createCore(testEnv({ RUN_TOKEN_BUDGET: 1000 }), {
        logger,
        metrics,
        models: { agent: model, utility: fakeModel(), summary: fakeModel(), fallback: null },
      });
      const config = { context: TEST_CONTEXT, recursionLimit: core.env.RECURSION_LIMIT };
      const input = { messages: [{ role: "user" as const, content: "Status T-1001?" }] };
      return { core, model, warn, config, input };
    }

    it("gives both agents the budget of RUN_TOKEN_BUDGET", async () => {
      const model = fakeModel();
      const core = await createCore(testEnv(), {
        logger: createLogger({ LOG_LEVEL: "fatal" }),
        models: { agent: model, utility: model, summary: model, fallback: null },
      });
      for (const agent of [core.supportAgent, core.conversationAgent]) {
        expect((agent.options.middleware ?? []).map((m) => m.name)).toContain("RunTokenBudget");
      }
      await core.close();
    });

    it("stops the chat agent at the budget and reports it to the metrics and the log with the tenant", async () => {
      const metrics = new RecordingMetrics();
      const { core, model, warn, config, input } = await coreOverBudget(metrics);

      const result = await core.supportAgent.invoke(input, config);

      expect(result.messages.at(-1)?.text).toBe(RUN_BUDGET_ANSWER_TEXT);
      expect(model.callCount).toBe(2);
      expect(metrics.events.filter((e) => e.type === "budget_exceeded")).toEqual([
        { type: "budget_exceeded", scope: "run" },
      ]);
      expect(warn.mock.calls).toEqual([
        [
          {
            requestId: TEST_REQUEST_ID,
            tenantId: TEST_CONTEXT.tenantId,
            usedTokens: 1200,
            maxTokens: 1000,
            modelCalls: 2,
            reason: "turn",
          },
          "run token budget exceeded",
        ],
      ]);
      await core.close();
    });

    it("stops the conversation agent at the same budget", async () => {
      const metrics = new RecordingMetrics();
      const { core, model, config, input } = await coreOverBudget(metrics);

      const result = await core.conversationAgent.invoke(input, {
        ...config,
        configurable: { thread_id: "budget" },
      });

      expect(result.messages.at(-1)?.text).toBe(RUN_BUDGET_ANSWER_TEXT);
      expect(model.callCount).toBe(2);
      expect(metrics.events.filter((e) => e.type === "budget_exceeded")).toHaveLength(1);
      await core.close();
    });

    it("ends the run with the budget text and the log when the metrics sink throws", async () => {
      const failing: Metrics = {
        record: (event) => {
          if (event.type === "budget_exceeded") throw new Error("metrics down");
        },
      };
      const { core, warn, config, input } = await coreOverBudget(failing);

      const result = await core.supportAgent.invoke(input, config);

      expect(result.messages.at(-1)?.text).toBe(RUN_BUDGET_ANSWER_TEXT);
      expect(warn.mock.calls.map(([, message]) => message)).toEqual(["run token budget exceeded"]);
      await core.close();
    });
  });

  describe("PERSISTENCE=postgres", () => {
    beforeEach(() => {
      fakes.events.length = 0;
      fakes.startError = null;
      fakes.stopError = null;
      fakes.onErrors.length = 0;
      fakes.agentError = null;
      fakes.agentErrorFor = "conversation";
    });

    /** Postgres-mode core whose flush and logger also write to `fakes.events`. */
    function postgresCore(overrides: Parameters<typeof createCore>[1] = {}) {
      const model = fakeModel();
      const logger = createLogger(
        { LOG_LEVEL: "info" },
        { write: (line: string) => void fakes.events.push(JSON.parse(line).msg) },
      );
      return createCore(testEnv({ PERSISTENCE: "postgres" }), {
        logger,
        tracing: {
          client: null,
          callbacks: [],
          flush: async () => void fakes.events.push("flush"),
        },
        models: { agent: model, utility: model, summary: model, fallback: null },
        ...overrides,
      });
    }

    it("builds the pool, the Postgres checkpointer, the started store and pg adapters", async () => {
      const core = await postgresCore();
      expect(core.persistence.pool).not.toBeNull();
      expect(core.persistence.checkpointer).toBeInstanceOf(PostgresSaver);
      expect(core.conversationAgent.graph.checkpointer).toBe(core.persistence.checkpointer);
      expect(core.ports.threadLease).toBeInstanceOf(PgThreadLease);
      expect(core.ports.idempotency).toBeInstanceOf(PgIdempotencyStore);
      expect(core.ports.audit).toBeInstanceOf(PgAuditLog);
      expect(core.vectorIndex).toBeInstanceOf(PgVectorIndex);
      expect(fakes.events).toEqual(["store.start"]);
      await core.close();
    });

    it("logs an idle-client error of the pool and of the store at warn instead of crashing", async () => {
      const core = await postgresCore();
      fakes.events.length = 0;
      expect(fakes.onErrors).toHaveLength(2);

      for (const onError of fakes.onErrors) onError?.(new Error("connection reset"));

      expect(fakes.events).toEqual(["postgres pool error", "postgres pool error"]);
      await core.close();
    });

    it("close flushes tracing, stops the store, then ends the pool; a second close does nothing", async () => {
      const core = await postgresCore();
      fakes.events.length = 0;

      await core.close();
      await core.close();

      expect(fakes.events).toEqual(["flush", "store.stop", "pool.end", "core closed"]);
    });

    it("close leaves overrides open and closes only what the core created", async () => {
      const store = new InMemoryStore();
      const stop = vi.spyOn(store, "stop");
      const checkpointer = new MemorySaver();
      const core = await postgresCore({ store, checkpointer });
      expect(core.persistence.store).toBe(store);
      expect(core.persistence.checkpointer).toBe(checkpointer);
      fakes.events.length = 0;

      await core.close();

      expect(stop).not.toHaveBeenCalled();
      expect(fakes.events).toEqual(["flush", "pool.end", "core closed"]);
    });

    it("close still ends the pool when store.stop rejects", async () => {
      const core = await postgresCore();
      fakes.stopError = new Error("stop failed");
      fakes.events.length = 0;

      await expect(core.close()).resolves.toBeUndefined();

      expect(fakes.events).toEqual([
        "flush",
        "store.stop",
        "store stop failed",
        "pool.end",
        "core closed",
      ]);
    });

    it("stops the store, ends the pool and rethrows when a step after them fails", async () => {
      fakes.agentError = new Error("bad agent config");

      await expect(postgresCore()).rejects.toThrow("bad agent config");

      expect(fakes.events).toEqual(["store.start", "store.stop", "pool.end"]);
    });

    it("stops the store, ends the pool and rethrows when the chat agent fails to build", async () => {
      fakes.agentError = new Error("bad chat agent");
      fakes.agentErrorFor = "chat";

      await expect(postgresCore()).rejects.toThrow("bad chat agent");

      expect(fakes.events).toEqual(["store.start", "store.stop", "pool.end"]);
    });

    it("ends the pool and rethrows when store.start fails", async () => {
      fakes.startError = new Error("no database");

      await expect(postgresCore()).rejects.toThrow("no database");

      expect(fakes.events).toEqual(["store.start", "store.stop", "pool.end"]);
    });

    it("with platformManagedPersistence opens only the pool and close ends only the pool", async () => {
      const core = await postgresCore({ platformManagedPersistence: true });
      expect(fakes.events).not.toContain("store.start");
      // One `onError`: the pool's. The store was never created.
      expect(fakes.onErrors).toHaveLength(1);
      expect(core.persistence.pool).not.toBeNull();
      expect(core.persistence.checkpointer).toBeNull();
      expect(core.persistence.store).toBeNull();
      expect(core.conversationAgent.graph.checkpointer).toBeUndefined();
      expect(core.triageGraph.checkpointer).toBeUndefined();
      expect(core.ports.threadLease).toBeInstanceOf(PgThreadLease);
      expect(core.vectorIndex).toBeInstanceOf(PgVectorIndex);
      fakes.events.length = 0;

      await core.close();

      expect(fakes.events).toEqual(["flush", "pool.end", "core closed"]);
    });

    it.each([
      ["checkpointer", { checkpointer: new MemorySaver() }],
      ["store", { store: new InMemoryStore() }],
    ])(
      "rejects platformManagedPersistence with a %s override before opening the pool",
      async (_name, override) => {
        await expect(
          postgresCore({ platformManagedPersistence: true, ...override }),
        ).rejects.toThrow("platformManagedPersistence");

        expect(fakes.events).toEqual([]);
        expect(fakes.onErrors).toHaveLength(0);
      },
    );
  });
});
