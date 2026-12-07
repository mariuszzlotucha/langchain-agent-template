import type { Client } from "langsmith";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/observability/logger.js";
import type { Metrics } from "../../../src/ports/metrics.js";
import type { ScoredChunk } from "../../../src/ports/vector-index.js";
import { createRetriever } from "../../../src/retrieval/retriever.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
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
      metrics: new RecordingMetrics(),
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
      metrics: new RecordingMetrics(),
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
      metrics: new RecordingMetrics(),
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
      metrics: new RecordingMetrics(),
    });
    expect(await r.retrieve("q", { tenantId: "t1" })).toEqual({
      status: "no_relevant_context",
      chunks: [],
    });
  });
});

describe("createRetriever metrics", () => {
  const retrieverOn = (index: StaticVectorIndex, metrics: Metrics) =>
    createRetriever({
      vectorIndex: index,
      embeddings: new CountingEmbeddings(),
      minScore: 0.3,
      topK: 3,
      tracingClient: null,
      metrics,
    });

  it("records retrieval ok in dense mode with its duration", async () => {
    const metrics = new RecordingMetrics();
    await retrieverOn(new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]), metrics).retrieve("q", {
      tenantId: "t1",
    });
    expect(metrics.events).toEqual([
      { type: "retrieval", status: "ok", mode: "dense", durationMs: expect.any(Number) },
    ]);
  });

  it("records no_relevant_context when nothing passes minScore", async () => {
    const metrics = new RecordingMetrics();
    await retrieverOn(new StaticVectorIndex([chunk("zwroty.md#1", 0.1)]), metrics).retrieve("q", {
      tenantId: "t1",
    });
    expect(metrics.events).toEqual([
      {
        type: "retrieval",
        status: "no_relevant_context",
        mode: "dense",
        durationMs: expect.any(Number),
      },
    ]);
  });

  it("records error and rethrows when the search fails", async () => {
    const metrics = new RecordingMetrics();
    const index = new StaticVectorIndex([]);
    vi.spyOn(index, "search").mockRejectedValue(new Error("index down"));
    await expect(retrieverOn(index, metrics).retrieve("q", { tenantId: "t1" })).rejects.toThrow(
      "index down",
    );
    expect(metrics.events).toEqual([
      { type: "retrieval", status: "error", mode: "dense", durationMs: expect.any(Number) },
    ]);
  });

  it("returns the result when the metrics sink throws", async () => {
    const metrics: Metrics = {
      record: () => {
        throw new Error("sink down");
      },
    };
    const out = await retrieverOn(
      new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]),
      metrics,
    ).retrieve("q", { tenantId: "t1" });
    expect(out.status).toBe("ok");
  });

  it("logs a failing metrics sink at warn without the stack and still returns the result", async () => {
    const lines: Array<Record<string, unknown>> = [];
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line)) },
    );
    const retriever = createRetriever({
      vectorIndex: new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]),
      embeddings: new CountingEmbeddings(),
      minScore: 0.3,
      topK: 3,
      tracingClient: null,
      metrics: {
        record: () => {
          throw new Error("sink down");
        },
      },
      logger,
    });

    const out = await retriever.retrieve("tajne pytanie", { tenantId: "t1" });

    expect(out.status).toBe("ok");
    const warnings = lines.filter((line) => line.msg === "retrieval metric failed");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 40, message: "sink down" });
    expect(warnings[0]).not.toHaveProperty("stack");
    expect(JSON.stringify(warnings[0])).not.toContain("tajne pytanie");
    expect(JSON.stringify(warnings[0])).not.toContain("t1");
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
      metrics: new RecordingMetrics(),
    });

    await r.retrieve("q", { tenantId: "t1" });

    await vi.waitFor(() => expect(runs.some((run) => run.outputs !== undefined)).toBe(true));
    expect(runs[0]).toMatchObject({ name: "retrieve", run_type: "retriever" });
    const outputs = runs.find((run) => run.outputs !== undefined)?.outputs;
    expect(outputs).toEqual({ status: "ok", chunkIds: ["zwroty.md#1"] });
    expect(JSON.stringify(runs)).not.toContain("Fragment zwroty.md#1");
  });
});
