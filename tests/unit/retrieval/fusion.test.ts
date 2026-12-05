import { describe, expect, it } from "vitest";
import type { ScoredChunk } from "../../../src/ports/vector-index.js";
import { reciprocalRankFusion } from "../../../src/retrieval/fusion.js";

const scored = (chunkId: string, similarity = 0.5): ScoredChunk => ({
  chunkId,
  sourceId: "zwroty.md",
  title: "Zwroty",
  text: `Fragment ${chunkId}`,
  similarity,
});

describe("reciprocalRankFusion", () => {
  it("fuses rankings with RRF k=60", () => {
    const [a, b, c, d] = [scored("a"), scored("b"), scored("c"), scored("d")];
    const r = reciprocalRankFusion([
      [a, b, c],
      [b, d],
    ]);
    expect(r.map((x) => x.chunkId)).toEqual(["b", "a", "d", "c"]);
    expect(r[0]?.fusedScore).toBeCloseTo(1 / 61 + 1 / 62, 6);
  });

  it("merges duplicates and keeps the highest similarity", () => {
    const r = reciprocalRankFusion([[scored("a", 0.4)], [scored("a", 0.8)]]);
    expect(r).toHaveLength(1);
    expect(r[0]?.similarity).toBe(0.8);
  });

  it("breaks ties by similarity, then by chunkId", () => {
    const r = reciprocalRankFusion([[scored("b", 0.5)], [scored("c", 0.5)], [scored("a", 0.7)]]);
    expect(r.map((x) => x.chunkId)).toEqual(["a", "b", "c"]);
  });

  it("uses the given k", () => {
    expect(reciprocalRankFusion([[scored("a")]], 10)[0]?.fusedScore).toBeCloseTo(1 / 11, 6);
  });
});
