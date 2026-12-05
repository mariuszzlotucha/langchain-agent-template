import { AppError } from "../errors/app-error.js";
import type { IndexedChunk, ScoredChunk, VectorIndex } from "../ports/vector-index.js";

/**
 * Index for `PERSISTENCE=memory` and tests: one process, one index version, brute-force cosine
 * similarity filtered by tenant. Stores and returns copies, so callers cannot change stored chunks.
 */
export class InMemoryVectorIndex implements VectorIndex {
  readonly #chunks = new Map<string, IndexedChunk>();

  async search(
    embedding: readonly number[],
    options: { tenantId: string; k: number },
  ): Promise<ScoredChunk[]> {
    const scored: ScoredChunk[] = [];
    for (const chunk of this.#chunks.values()) {
      if (chunk.tenantId !== options.tenantId) continue;
      scored.push({
        chunkId: chunk.chunkId,
        sourceId: chunk.sourceId,
        title: chunk.title,
        ...(chunk.url === undefined ? {} : { url: chunk.url }),
        text: chunk.text,
        similarity: 1 - cosineDistance(embedding, chunk.embedding),
      });
    }
    scored.sort((a, b) => b.similarity - a.similarity || compare(a.chunkId, b.chunkId));
    return structuredClone(scored.slice(0, options.k));
  }

  async existingHashes(tenantId: string, sourceId: string): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const chunk of this.#chunks.values()) {
      if (chunk.tenantId === tenantId && chunk.sourceId === sourceId) hashes.add(chunk.contentHash);
    }
    return hashes;
  }

  async upsert(chunks: readonly IndexedChunk[]): Promise<number> {
    let inserted = 0;
    for (const chunk of chunks) {
      const id = key(chunk.tenantId, chunk.sourceId, chunk.contentHash);
      if (this.#chunks.has(id)) continue;
      this.#chunks.set(id, structuredClone(chunk));
      inserted++;
    }
    return inserted;
  }

  async deleteStale(
    tenantId: string,
    sourceId: string,
    keepHashes: readonly string[],
  ): Promise<number> {
    const keep = new Set(keepHashes);
    let deleted = 0;
    for (const [id, chunk] of this.#chunks) {
      if (chunk.tenantId !== tenantId || chunk.sourceId !== sourceId) continue;
      if (keep.has(chunk.contentHash)) continue;
      this.#chunks.delete(id);
      deleted++;
    }
    return deleted;
  }

  async deleteMissingSources(tenantId: string, keepSourceIds: readonly string[]): Promise<number> {
    const keep = new Set(keepSourceIds);
    const removed = new Set<string>();
    for (const [id, chunk] of this.#chunks) {
      if (chunk.tenantId !== tenantId || keep.has(chunk.sourceId)) continue;
      this.#chunks.delete(id);
      removed.add(chunk.sourceId);
    }
    return removed.size;
  }
}

function key(tenantId: string, sourceId: string, contentHash: string): string {
  return JSON.stringify([tenantId, sourceId, contentHash]);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Cosine distance as in pgvector `<=>`; a zero vector gives distance 1 (similarity 0). */
function cosineDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new AppError("VALIDATION_FAILED", "Embedding dimensions differ", {
      expected: b.length,
      actual: a.length,
    });
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 1;
  return 1 - dot / Math.sqrt(normA * normB);
}
