/** Settings an index version was built with (task 11.4). */
export interface IndexManifest {
  indexVersion: string;
  embeddingModel: string;
  embeddingDimensions: number;
  chunkerId: string;
  createdAt: Date;
}

/** Manifests of knowledge base index versions and their partial HNSW indexes. */
export interface IndexVersions {
  /** Same settings: no-op. Other settings: VALIDATION_FAILED "Index version settings differ". Creates the version's HNSW index. */
  record(manifest: Omit<IndexManifest, "createdAt">): Promise<void>;
  get(indexVersion: string): Promise<IndexManifest | null>;
  list(): Promise<Array<IndexManifest & { chunks: number }>>;
  /** Chunks, manifest and the version's HNSW index, in one transaction. */
  remove(indexVersion: string): Promise<{ chunks: number }>;
}
