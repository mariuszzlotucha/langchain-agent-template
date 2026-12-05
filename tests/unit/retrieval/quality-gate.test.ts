import { describe, expect, it } from "vitest";
import type { RetrievedChunk } from "../../../src/ports/retriever.js";
import { applyQualityGate } from "../../../src/retrieval/quality-gate.js";

let fused = 1;
const nextFused = (): number => {
  fused -= 0.01;
  return fused;
};
const f = (chunkId: string, similarity: number): RetrievedChunk => ({
  chunkId,
  sourceId: "zwroty.md",
  title: "Zwroty",
  text: `Fragment ${chunkId}`,
  similarity,
  fusedScore: nextFused(),
});

describe("applyQualityGate", () => {
  it("gate keeps only chunks above minScore", () =>
    expect(
      applyQualityGate([f("x", 0.9), f("y", 0.2), f("z", 0.5)], {
        minScore: 0.3,
        maxChunks: 5,
      }).chunks.map((c) => c.chunkId),
    ).toEqual(["x", "z"]));

  it("gate reports no_relevant_context", () =>
    expect(applyQualityGate([f("y", 0.1)], { minScore: 0.3, maxChunks: 5 })).toEqual({
      status: "no_relevant_context",
      chunks: [],
    }));

  it("keeps at most maxChunks, in the given order", () => {
    const out = applyQualityGate([f("a", 0.9), f("b", 0.8), f("c", 0.7)], {
      minScore: 0.3,
      maxChunks: 2,
    });
    expect(out.status).toBe("ok");
    expect(out.chunks.map((c) => c.chunkId)).toEqual(["a", "b"]);
  });

  it("keeps a chunk exactly at minScore", () =>
    expect(applyQualityGate([f("a", 0.3)], { minScore: 0.3, maxChunks: 5 }).status).toBe("ok"));
});
