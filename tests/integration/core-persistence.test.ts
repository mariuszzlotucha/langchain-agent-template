import { AIMessage, HumanMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { PgThreadLease } from "../../src/adapters/pg-thread-lease.js";
import { PgUsageLedger } from "../../src/adapters/pg-usage-ledger.js";
import { streamSupportAgent } from "../../src/agents/support/stream.js";
import { SUPPORT_ANSWER_TOOL } from "../../src/agents/support/support.schema.js";
import { type Core, type CoreOverrides, createCore } from "../../src/composition.js";
import type { Env } from "../../src/config/env.js";
import { setupDatabase } from "../../src/memory/postgres.js";
import { threadIds } from "../../src/memory/thread-id.js";
import { createLogger } from "../../src/observability/logger.js";
import { supportRunVersions } from "../../src/prompts/registry.js";
import { FixedClock } from "../fakes/fixed-clock.js";
import { RecordingMetrics } from "../fakes/recording-metrics.js";
import { testEnv } from "../support/test-env.js";
import { TEST_CONTEXT, TEST_IDENTITY } from "../support/test-identity.js";
import { createTestDatabase } from "./support/postgres.js";

const finalAnswer = (answer: string) =>
  new AIMessage<StandardMessageStructure>({
    content: "",
    tool_calls: [
      {
        name: SUPPORT_ANSWER_TOOL,
        args: { answer, citations: [], needsHuman: false },
        id: "final",
        type: "tool_call",
      },
    ],
  });

/** One conversation turn of `core` on `threadId`, like the conversation stream runs it. */
const turn = (core: Core, threadId: string, message: string) =>
  streamSupportAgent(
    {
      agent: core.conversationAgent,
      spec: core.env.MODEL,
      versions: supportRunVersions(core.env),
      usage: core.usage,
      callbacks: core.tracing.callbacks,
      logger: core.logger,
      metrics: new RecordingMetrics(),
      usageLedger: core.ports.usageLedger,
      clock: core.ports.clock,
      canary: core.promptCanary,
    },
    message,
    {
      signal: new AbortController().signal,
      recursionLimit: core.env.RECURSION_LIMIT,
      context: TEST_CONTEXT,
      threadId,
      onChunk: () => {},
    },
  );

describe("createCore with PERSISTENCE=postgres", () => {
  let env: Env;
  const cores: Core[] = [];

  /** A core on the test database; `afterEach` closes it if the test did not. */
  const newCore = async (model = fakeModel(), overrides: CoreOverrides = {}) => {
    const core = await createCore(env, {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
      ...overrides,
    });
    cores.push(core);
    return core;
  };

  beforeAll(async () => {
    const databaseUrl = await createTestDatabase(inject("databaseUrl"));
    env = testEnv({
      PERSISTENCE: "postgres",
      DATABASE_URL: databaseUrl,
      DB_STATEMENT_TIMEOUT_MS: 5_000,
      LANGSMITH_TRACING: false,
    });
    await setupDatabase({
      DATABASE_URL: databaseUrl,
      EMBEDDING_DIMENSIONS: env.EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    });
  });

  afterEach(async () => {
    // close() is idempotent, so a core closed by the test is a no-op here.
    await Promise.all(cores.splice(0).map((core) => core.close()));
  });

  it("remembers the first turn after close() and a new core on the same database", async () => {
    const threadId = threadIds.conversation(TEST_IDENTITY, "restart-1");

    const first = await newCore(fakeModel().respond(finalAnswer("Cześć Ola")));
    await turn(first, threadId, "Mam na imię Ola");
    await first.close();

    const model = fakeModel().respond(finalAnswer("Ola"));
    const second = await newCore(model);
    const reply = await turn(second, threadId, "Jak mam na imię?");

    expect(reply.answer.answer).toBe("Ola");
    const humanTexts = (model.calls[0]?.messages ?? [])
      .filter((m) => HumanMessage.isInstance(m))
      .map((m) => m.text);
    expect(humanTexts).toEqual(["Mam na imię Ola", "Jak mam na imię?"]);
  });

  it("shares the thread lease between two cores on one database", async () => {
    const a = await newCore();
    const b = await newCore();
    expect(a.ports.threadLease).toBeInstanceOf(PgThreadLease);
    expect(b.ports.threadLease).toBeInstanceOf(PgThreadLease);
    const threadId = threadIds.conversation(TEST_IDENTITY, "lease-1");

    const [fromA, fromB] = await Promise.all([
      a.ports.threadLease.acquire(threadId, 30_000),
      b.ports.threadLease.acquire(threadId, 30_000),
    ]);

    expect([fromA, fromB].filter((handle) => handle !== null)).toHaveLength(1);
    await (fromA ?? fromB)?.release();
  });

  it("leaves the tokens of a turn in usage_daily for the tenant and the UTC day", async () => {
    const reply = finalAnswer("Cześć");
    reply.usage_metadata = { input_tokens: 1_000, output_tokens: 500, total_tokens: 1_500 };
    const core = await newCore(fakeModel().respond(reply), {
      clock: new FixedClock(new Date("2026-01-01T23:59:59Z")),
    });
    expect(core.ports.usageLedger).toBeInstanceOf(PgUsageLedger);

    await turn(core, threadIds.conversation(TEST_IDENTITY, "usage-1"), "Cześć");

    const { rows } = await (
      core.persistence.pool as NonNullable<Core["persistence"]["pool"]>
    ).query<{
      tenant_id: string;
      day: string;
      tokens: string;
    }>("SELECT tenant_id, day::text AS day, tokens FROM usage_daily");
    expect(rows).toEqual([
      { tenant_id: TEST_IDENTITY.tenantId, day: "2026-01-01", tokens: "1500" },
    ]);
    expect(await core.ports.usageLedger.get(TEST_IDENTITY.tenantId, "2026-01-01")).toBe(1_500);
  });

  it("ends its own pool on close()", async () => {
    const core = await newCore();
    const pool = core.persistence.pool;
    expect(pool).not.toBeNull();
    const { rows } = await (pool as NonNullable<typeof pool>).query<{ one: number }>(
      "SELECT 1 AS one",
    );
    expect(rows).toEqual([{ one: 1 }]);

    await core.close();

    expect(pool?.ended).toBe(true);
  });
});
