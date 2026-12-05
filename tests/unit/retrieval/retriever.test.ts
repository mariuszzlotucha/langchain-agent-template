import type { Client } from "langsmith";
import { describe, expect, it, vi } from "vitest";
import type { ScoredChunk } from "../../../src/ports/vector-index.js";
import { createRetriever } from "../../../src/retrieval/retriever.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { StaticVectorIndex } from "../../fakes/static-vector-index.js";

const chunk = (chunkId: string, similarity: number): ScoredChunk => ({
  chunkId,
  sourceId: chunkId.split("#")[0] ?? chunkId,
  title: "Zwroty",
  text: `Fragment ${chunkId}`,
  similarity,
});

describe("createRetriever", () => {
  it("retriever embeds queries once and scopes by tenant", async () => {
    const index = new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]);
    const embeddings = new CountingEmbeddings();
    const embedDocuments = vi.spyOn(embeddings, "embedDocuments");
    const r = createRetriever({
      vectorIndex: index,
      embeddings,
      transform: async (q) => [q, `${q} 2`],
      minScore: 0.3,
      topK: 3,
      tracingClient: null,
    });
    const out = await r.retrieve("q", { tenantId: "t1" });
    expect(embeddings.embeddedTexts).toEqual(["q", "q 2"]);
    expect(embedDocuments).toHaveBeenCalledTimes(1);
    expect(index.searches).toEqual([
      { tenantId: "t1", k: 6 },
      { tenantId: "t1", k: 6 },
    ]);
    expect(out.status).toBe("ok");
    expect(out.chunks.map((c) => c.chunkId)).toEqual(["zwroty.md#1"]);
  });

  it("searches only the query itself without a transform", async () => {
    const index = new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]);
    const embeddings = new CountingEmbeddings();
    const r = createRetriever({
      vectorIndex: index,
      embeddings,
      minScore: 0.3,
      topK: 2,
      tracingClient: null,
    });
    await r.retrieve("q", { tenantId: "t1" });
    expect(embeddings.embeddedTexts).toEqual(["q"]);
    expect(index.searches).toEqual([{ tenantId: "t1", k: 4 }]);
  });

  it("fuses rankings of all queries and cuts to topK", async () => {
    const index = new StaticVectorIndex((call) =>
      call === 0
        ? [chunk("a.md#1", 0.9), chunk("b.md#1", 0.8), chunk("c.md#1", 0.7)]
        : [chunk("b.md#1", 0.85), chunk("d.md#1", 0.6)],
    );
    const r = createRetriever({
      vectorIndex: index,
      embeddings: new CountingEmbeddings(),
      transform: async (q) => [q, `${q} 2`],
      minScore: 0.3,
      topK: 2,
      tracingClient: null,
    });
    const out = await r.retrieve("q", { tenantId: "t1" });
    expect(out.chunks.map((c) => c.chunkId)).toEqual(["b.md#1", "a.md#1"]);
    expect(out.chunks[0]?.similarity).toBe(0.85);
  });

  it("reports no_relevant_context below minScore", async () => {
    const r = createRetriever({
      vectorIndex: new StaticVectorIndex([chunk("zwroty.md#1", 0.1)]),
      embeddings: new CountingEmbeddings(),
      minScore: 0.3,
      topK: 3,
      tracingClient: null,
    });
    expect(await r.retrieve("q", { tenantId: "t1" })).toEqual({
      status: "no_relevant_context",
      chunks: [],
    });
  });
});

describe("createRetriever tracing", () => {
  it("traces a retriever run with chunk ids and without chunk text", async () => {
    const runs: Array<Record<string, unknown>> = [];
    const client = {
      createRun: async (run: Record<string, unknown>) => {
        runs.push({ ...run });
      },
      updateRun: async (_id: string, run: Record<string, unknown>) => {
        runs.push({ ...run });
      },
    } as unknown as Client;
    const r = createRetriever({
      vectorIndex: new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]),
      embeddings: new CountingEmbeddings(),
      minScore: 0.3,
      topK: 3,
      tracingClient: client,
    });

    await r.retrieve("q", { tenantId: "t1" });

    await vi.waitFor(() => expect(runs.some((run) => run.outputs !== undefined)).toBe(true));
    expect(runs[0]).toMatchObject({ name: "retrieve", run_type: "retriever" });
    const outputs = runs.find((run) => run.outputs !== undefined)?.outputs;
    expect(outputs).toEqual({ status: "ok", chunkIds: ["zwroty.md#1"] });
    expect(JSON.stringify(runs)).not.toContain("Fragment zwroty.md#1");
  });
});
