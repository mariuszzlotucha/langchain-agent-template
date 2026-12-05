import type { RetrievedChunk } from "../ports/retriever.js";
import type { ScoredChunk } from "../ports/vector-index.js";

/**
 * Reciprocal Rank Fusion: `fusedScore = Σ 1 / (k + rank)`, rank counted from 1 in each ranking.
 * Duplicates of a `chunkId` merge and keep the highest `similarity`. Ties break by `similarity`
 * descending, then `chunkId` ascending.
 */
export function reciprocalRankFusion(
  rankings: readonly (readonly ScoredChunk[])[],
  k = 60,
): RetrievedChunk[] {
  const fused = new Map<string, RetrievedChunk>();
  for (const ranking of rankings) {
    ranking.forEach((chunk, index) => {
      const score = 1 / (k + index + 1);
      const seen = fused.get(chunk.chunkId);
      if (seen === undefined) {
        fused.set(chunk.chunkId, { ...chunk, fusedScore: score });
        return;
      }
      const best = chunk.similarity > seen.similarity ? chunk : seen;
      fused.set(chunk.chunkId, { ...best, fusedScore: seen.fusedScore + score });
    });
  }
  return [...fused.values()].sort(
    (a, b) =>
      b.fusedScore - a.fusedScore ||
      b.similarity - a.similarity ||
      (a.chunkId < b.chunkId ? -1 : a.chunkId > b.chunkId ? 1 : 0),
  );
}
