import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgIndexVersions } from "../../src/adapters/pg-index-versions.js";
import { PgVectorIndex, searchSql, toVectorLiteral } from "../../src/adapters/pg-vector-index.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import type { IndexedChunk } from "../../src/ports/vector-index.js";
import { describeVectorIndexContract } from "../support/contracts/vector-index.contract.js";
import { createTestDatabase } from "./support/postgres.js";

let pool: pg.Pool;
let versions: PgIndexVersions;

beforeAll(async () => {
  pool = createPgPool(await createTestDatabase(inject("databaseUrl")), {
    statementTimeoutMs: 15_000,
  });
  await runMigrations(pool, { embeddingDimensions: 1536 });
  versions = new PgIndexVersions(pool);
});

afterAll(async () => {
  await pool.end();
});

/** A recorded version with its own HNSW index, as `npm run ingest` prepares it. */
async function indexFor(indexVersion: string, dimensions: number): Promise<PgVectorIndex> {
  await versions.record({
    indexVersion,
    embeddingModel: "openai:text-embedding-3-small",
    embeddingDimensions: dimensions,
    chunkerId: "recursive-800-120",
  });
  return new PgVectorIndex(pool, { indexVersion, dimensions });
}

/** Unit vector along `axis`, plus `tilt` along the next axis. */
function vector(dimensions: number, axis: number, tilt = 0): number[] {
  const v = new Array<number>(dimensions).fill(0);
  v[axis % dimensions] = 1;
  v[(axis + 1) % dimensions] = tilt;
  return v;
}

function chunk(fields: {
  tenantId?: string;
  hash: string;
  embedding: number[];
  sourceId?: string;
}): IndexedChunk {
  const sourceId = fields.sourceId ?? "zwroty.md";
  return {
    tenantId: fields.tenantId ?? "t1",
    sourceId,
    chunkId: `${sourceId}#${fields.hash}`,
    contentHash: fields.hash,
    title: "Zwroty",
    text: `Fragment ${fields.hash}`,
    embedding: fields.embedding,
  };
}

let contractVersion = 0;
describeVectorIndexContract(
  "PgVectorIndex",
  // Each case gets its own version, so cases do not see each other's chunks.
  async () => indexFor(`contract_${++contractVersion}`, 8),
  { dimensions: 8 },
);

describe("toVectorLiteral", () => {
  it("formats a pgvector literal", () => {
    expect(toVectorLiteral([0.1, 0.2])).toBe("[0.1,0.2]");
  });
});

describe("PgVectorIndex", () => {
  it("rejects an invalid version or dimension before any SQL", () => {
    expect(() => new PgVectorIndex(pool, { indexVersion: "V1;drop", dimensions: 8 })).toThrow();
    expect(() => new PgVectorIndex(pool, { indexVersion: "v1", dimensions: 0 })).toThrow();
  });

  it("finds all chunks of a small tenant next to a large one under HNSW", async () => {
    const index = await indexFor("tenant_filter", 8);
    const big = Array.from({ length: 200 }, (_, i) =>
      chunk({ tenantId: "a", hash: `a${i}`, embedding: vector(8, 0, i / 200) }),
    );
    await index.upsert(big);
    await index.upsert(
      [0, 1, 2].map((i) => chunk({ tenantId: "b", hash: `b${i}`, embedding: vector(8, 4 + i) })),
    );

    const found = await index.search(vector(8, 0), { tenantId: "b", k: 3 });

    expect(found).toHaveLength(3);
    expect(found.every((c) => c.chunkId.startsWith("zwroty.md#b"))).toBe(true);
  });

  it("keeps the same chunk apart in two versions", async () => {
    const first = await indexFor("same_v1", 8);
    const second = await indexFor("same_v2", 8);
    const same = chunk({ hash: "h1", embedding: vector(8, 0) });

    expect(await first.upsert([same])).toBe(1);
    expect(await second.upsert([same])).toBe(1);
    await first.upsert([chunk({ hash: "only_v1", embedding: vector(8, 0, 0.5) })]);

    const found = await second.search(vector(8, 0), { tenantId: "t1", k: 10 });
    expect(found.map((c) => c.chunkId)).toEqual(["zwroty.md#h1"]);
    expect(await second.existingHashes("t1", "zwroty.md")).toEqual(new Set(["h1"]));
  });

  it("deletes in one version without touching the same chunk in another", async () => {
    const first = await indexFor("delete_v1", 8);
    const second = await indexFor("delete_v2", 8);
    const same = chunk({ hash: "h1", embedding: vector(8, 0) });
    await first.upsert([same]);
    await second.upsert([same]);

    expect(await first.deleteStale("t1", "zwroty.md", [])).toBe(1);
    await first.upsert([same]);
    expect(await first.deleteMissingSources("t1", [])).toBe(1);

    const found = await second.search(vector(8, 0), { tenantId: "t1", k: 10 });
    expect(found.map((c) => c.chunkId)).toEqual(["zwroty.md#h1"]);
    expect(await second.existingHashes("t1", "zwroty.md")).toEqual(new Set(["h1"]));
    expect(await first.existingHashes("t1", "zwroty.md")).toEqual(new Set());
  });

  it("serves versions of different dimensions from one table", async () => {
    const small = await indexFor("dim_v1", 8);
    const large = await indexFor("dim_v2", 16);

    expect(await small.upsert([chunk({ hash: "s1", embedding: vector(8, 0) })])).toBe(1);
    expect(await large.upsert([chunk({ hash: "l1", embedding: vector(16, 0) })])).toBe(1);

    expect(
      (await small.search(vector(8, 0), { tenantId: "t1", k: 5 })).map((c) => c.chunkId),
    ).toEqual(["zwroty.md#s1"]);
    expect(
      (await large.search(vector(16, 0), { tenantId: "t1", k: 5 })).map((c) => c.chunkId),
    ).toEqual(["zwroty.md#l1"]);

    // A tiny table makes a sequential scan cheaper; turning it off shows the index can serve the query.
    const client = await pool.connect();
    try {
      await client.query("SET enable_seqscan = off");
      const { rows } = await client.query<{ "QUERY PLAN": string }>(
        `EXPLAIN ${searchSql("dim_v2", 16)}`,
        ["t1", toVectorLiteral(vector(16, 0)), 5],
      );
      expect(rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain("kb_chunks_hnsw_dim_v2");
    } finally {
      client.release();
    }
  });

  it("rejects a vector of the wrong length", async () => {
    const index = await indexFor("wrong_length", 8);

    await expect(
      index.upsert([chunk({ hash: "x", embedding: vector(16, 0) })]),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await index.existingHashes("t1", "zwroty.md")).toEqual(new Set());
  });
});
