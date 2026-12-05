import type { RetrievalResult, RetrievedChunk } from "../ports/retriever.js";

/** Drops chunks with `similarity < minScore` and keeps the first `maxChunks` of the rest. */
export function applyQualityGate(
  chunks: readonly RetrievedChunk[],
  options: { minScore: number; maxChunks: number },
): RetrievalResult {
  const kept = chunks
    .filter((chunk) => chunk.similarity >= options.minScore)
    .slice(0, options.maxChunks);
  return kept.length === 0
    ? { status: "no_relevant_context", chunks: [] }
    : { status: "ok", chunks: kept };
}
