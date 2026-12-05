import { fakeModel } from "@langchain/core/testing";
import { InMemoryStore, MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { InMemoryThreadLease } from "../../src/adapters/in-memory-thread-lease.js";
import { createCore } from "../../src/composition.js";
import type { Tracing } from "../../src/observability/langsmith.js";
import { createLogger } from "../../src/observability/logger.js";
import type { ThreadLease } from "../../src/ports/thread-lease.js";
import { testEnv } from "../support/test-env.js";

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
});
