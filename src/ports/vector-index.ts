/** A chunk found by a search, with `similarity = 1 - cosine distance` to the query vector. */
export interface ScoredChunk {
  chunkId: string;
  sourceId: string;
  title: string;
  url?: string;
  text: string;
  similarity: number;
}

/** A chunk to store. The key is `(tenantId, sourceId, contentHash)` within the index version. */
export interface IndexedChunk {
  tenantId: string;
  sourceId: string;
  chunkId: string;
  contentHash: string;
  title: string;
  url?: string;
  text: string;
  embedding: number[];
}

/**
 * Knowledge base chunks of every tenant. The index version is adapter state (one adapter
 * instance serves one version), not a parameter of these methods. In memory
 * (`InMemoryVectorIndex`) or in pgvector.
 */
export interface VectorIndex {
  /** At most `k` chunks of the tenant, most similar first. */
  search(
    embedding: readonly number[],
    options: { tenantId: string; k: number },
  ): Promise<ScoredChunk[]>;
  existingHashes(tenantId: string, sourceId: string): Promise<Set<string>>;
  /** Skips chunks whose key already exists; returns the number of inserted chunks. */
  upsert(chunks: readonly IndexedChunk[]): Promise<number>;
  /** Removes chunks of the source whose hash is not listed; returns the number of removed chunks. */
  deleteStale(tenantId: string, sourceId: string, keepHashes: readonly string[]): Promise<number>;
  /** Removes every chunk of the tenant whose source is not listed; returns the number of removed sources. */
  deleteMissingSources(tenantId: string, keepSourceIds: readonly string[]): Promise<number>;
}
