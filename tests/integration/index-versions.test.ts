import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgIndexVersions } from "../../src/adapters/pg-index-versions.js";
import { PgVectorIndex } from "../../src/adapters/pg-vector-index.js";
import { runMigrations } from "../../src/memory/migrations.js";
import { createPgPool } from "../../src/memory/postgres.js";
import { createTestDatabase } from "./support/postgres.js";

const SETTINGS = {
  embeddingModel: "openai:text-embedding-3-small",
  embeddingDimensions: 8,
  chunkerId: "recursive-800-120",
};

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

async function indexExists(name: string): Promise<boolean> {
  const { rowCount } = await pool.query("SELECT 1 FROM pg_indexes WHERE indexname = $1", [name]);
  return rowCount === 1;
}

function embedding(axis: number): number[] {
  const v = new Array<number>(8).fill(0);
  v[axis] = 1;
  return v;
}

describe("PgIndexVersions", () => {
  it("records a version once and creates its HNSW index", async () => {
    await versions.record({ indexVersion: "rec", ...SETTINGS });
    await versions.record({ indexVersion: "rec", ...SETTINGS });

    expect(await versions.get("rec")).toMatchObject({ indexVersion: "rec", ...SETTINGS });
    expect((await versions.get("rec"))?.createdAt).toBeInstanceOf(Date);
    expect(await indexExists("kb_chunks_hnsw_rec")).toBe(true);
  });

  it("rejects a second record with other settings", async () => {
    await versions.record({ indexVersion: "differ", ...SETTINGS });

    await expect(
      versions.record({
        indexVersion: "differ",
        ...SETTINGS,
        embeddingModel: "openai:text-embedding-3-large",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      message: "Index version settings differ",
    });
  });

  it("gives null for an unknown version", async () => {
    expect(await versions.get("missing")).toBeNull();
  });

  it("lists versions with their chunk count, and remove drops chunks, manifest and index", async () => {
    await versions.record({ indexVersion: "listed", ...SETTINGS });
    const index = new PgVectorIndex(pool, { indexVersion: "listed", dimensions: 8 });
    await index.upsert(
      [0, 1].map((axis) => ({
        tenantId: "t1",
        sourceId: "zwroty.md",
        chunkId: `zwroty.md#${axis}`,
        contentHash: `h${axis}`,
        title: "Zwroty",
        text: "Tekst",
        embedding: embedding(axis),
      })),
    );

    const listed = (await versions.list()).find((v) => v.indexVersion === "listed");
    expect(listed).toMatchObject({ indexVersion: "listed", ...SETTINGS, chunks: 2 });

    expect(await versions.remove("listed")).toEqual({ chunks: 2 });

    expect(await versions.get("listed")).toBeNull();
    expect(await indexExists("kb_chunks_hnsw_listed")).toBe(false);
    expect(await index.existingHashes("t1", "zwroty.md")).toEqual(new Set());
    expect((await versions.list()).some((v) => v.indexVersion === "listed")).toBe(false);
  });

  it("rejects an invalid version name before any SQL", async () => {
    await expect(versions.record({ indexVersion: "v1; DROP", ...SETTINGS })).rejects.toThrow();
    await expect(versions.remove("Bad-Name")).rejects.toThrow();
  });
});
