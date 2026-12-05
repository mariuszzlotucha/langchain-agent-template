import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { createAgent } from "langchain";
import type pg from "pg";
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import {
  createPgPool,
  createPostgresCheckpointer,
  setupDatabase,
} from "../../src/memory/postgres.js";
import { createTestDatabase } from "./support/postgres.js";

/** Messages of the thread; `getState` types its values loosely. */
const messagesOf = (values: unknown): BaseMessage[] =>
  (values as { messages?: BaseMessage[] }).messages ?? [];

const agentOn = (pool: pg.Pool) =>
  createAgent({
    model: fakeModel().respond(new AIMessage("a")),
    tools: [],
    checkpointer: createPostgresCheckpointer(pool),
  });

describe("PostgresSaver", () => {
  let databaseUrl: string;
  const pools: pg.Pool[] = [];
  const newPool = () => {
    const pool = createPgPool(databaseUrl, { statementTimeoutMs: 5_000 });
    pools.push(pool);
    return pool;
  };

  beforeAll(async () => {
    databaseUrl = await createTestDatabase(inject("databaseUrl"));
    await setupDatabase({
      DATABASE_URL: databaseUrl,
      EMBEDDING_DIMENSIONS: 1536,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    });
  });

  afterEach(async () => {
    await Promise.all(pools.splice(0).map((pool) => pool.end()));
  });

  it("keeps a thread across pools and forgets it after deleteThread", async () => {
    const threadId = "conv:t1:u1:c1";
    const config = { configurable: { thread_id: threadId } };

    await agentOn(newPool()).invoke({ messages: [{ role: "user", content: "hej" }] }, config);

    const poolB = newPool();
    const agentB = agentOn(poolB);
    const state = await agentB.graph.getState(config);
    expect(messagesOf(state.values).map((m) => m.text)).toEqual(["hej", "a"]);

    await createPostgresCheckpointer(poolB).deleteThread(threadId);

    const after = await agentB.graph.getState(config);
    expect(messagesOf(after.values)).toEqual([]);
  });
});
