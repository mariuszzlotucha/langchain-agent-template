import type pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MIGRATIONS } from "../../../src/memory/migrations.js";
import {
  createPgPool,
  createPostgresStore,
  pgPoolConfig,
  postgresStorePool,
} from "../../../src/memory/postgres.js";

const URL = "postgresql://agent:agent@localhost:5432/agent";

describe("pool error listener", () => {
  const pools: pg.Pool[] = [];
  afterEach(async () => {
    await Promise.all(pools.splice(0).map((pool) => pool.end()));
  });

  it("an idle-client error on the core pool goes to onError and does not throw", () => {
    const onError = vi.fn();
    const pool = createPgPool(URL, { statementTimeoutMs: 500, onError });
    pools.push(pool);
    const error = new Error("terminating connection due to administrator command");
    expect(() => pool.emit("error", error)).not.toThrow();
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("the core pool has a listener even without onError", () => {
    const pool = createPgPool(URL, { statementTimeoutMs: 500 });
    pools.push(pool);
    expect(() => pool.emit("error", new Error("boom"))).not.toThrow();
  });

  it("an idle-client error on the store's own pool goes to onError and does not throw", () => {
    const onError = vi.fn();
    const store = createPostgresStore(URL, { statementTimeoutMs: 500, onError });
    const pool = postgresStorePool(store);
    expect(pool).toBeDefined();
    if (pool === undefined) return;
    pools.push(pool);
    const error = new Error("connection reset");
    expect(() => pool.emit("error", error)).not.toThrow();
    expect(onError).toHaveBeenCalledWith(error);
  });
});

describe("pgPoolConfig", () => {
  it("sets the pool limits, a connect timeout and statement_timeout", () => {
    expect(
      pgPoolConfig("postgresql://agent:agent@localhost:5432/agent", { statementTimeoutMs: 500 }),
    ).toEqual({
      connectionString: "postgresql://agent:agent@localhost:5432/agent",
      max: 10,
      application_name: "langchain-agent-template",
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 500,
    });
  });
});

describe("MIGRATIONS", () => {
  const [appTables] = MIGRATIONS;

  it("lists 001_app_tables, 002_index_versions, 003_idempotency_created_at, 004_tickets_refunds, 005_audit_events, 006_rate_limits, then 007_usage_daily", () => {
    expect(MIGRATIONS.map((migration) => migration.id)).toEqual([
      "001_app_tables",
      "002_index_versions",
      "003_idempotency_created_at",
      "004_tickets_refunds",
      "005_audit_events",
      "006_rate_limits",
      "007_usage_daily",
    ]);
  });

  it("puts the vector dimension into the SQL", () => {
    expect(appTables?.up({ embeddingDimensions: 1536 })).toContain("embedding vector(1536)");
  });

  it.each([1.5, 0, Number.NaN])("rejects embeddingDimensions %s", (embeddingDimensions) => {
    expect(() => appTables?.up({ embeddingDimensions })).toThrow(/positive integer/);
  });
});
