import { describe, expect, it } from "vitest";
import { MIGRATIONS } from "../../../src/memory/migrations.js";
import { pgPoolConfig } from "../../../src/memory/postgres.js";

describe("pgPoolConfig", () => {
  it("sets the pool limits and statement_timeout", () => {
    expect(
      pgPoolConfig("postgresql://agent:agent@localhost:5432/agent", { statementTimeoutMs: 500 }),
    ).toEqual({
      connectionString: "postgresql://agent:agent@localhost:5432/agent",
      max: 10,
      application_name: "langchain-agent-template",
      idleTimeoutMillis: 30_000,
      statement_timeout: 500,
    });
  });
});

describe("MIGRATIONS", () => {
  const [appTables] = MIGRATIONS;

  it("starts with 001_app_tables", () => {
    expect(MIGRATIONS.map((migration) => migration.id)).toEqual(["001_app_tables"]);
  });

  it("puts the vector dimension into the SQL", () => {
    expect(appTables?.up({ embeddingDimensions: 1536 })).toContain("embedding vector(1536)");
  });

  it.each([1.5, 0, Number.NaN])("rejects embeddingDimensions %s", (embeddingDimensions) => {
    expect(() => appTables?.up({ embeddingDimensions })).toThrow(/positive integer/);
  });
});
