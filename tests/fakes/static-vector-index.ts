import type { IndexedChunk, ScoredChunk, VectorIndex } from "../../src/ports/vector-index.js";

/** One chunk of `zwroty.md` with high similarity: the default knowledge base of tool and graph tests. */
export const DEFAULT_KB_CHUNKS: readonly ScoredChunk[] = Object.freeze([
  {
    chunkId: "zwroty.md#a1b2c3d4e5f6",
    sourceId: "zwroty.md",
    title: "Zwroty",
    text: "Masz 14 dni na zwrot towaru od dnia doręczenia.",
    similarity: 0.92,
  },
]);

/**
 * Index with fixed search results: a list, or a function of the 0-based search call number.
 * Records each search scope in `searches`. Writes do nothing.
 */
export class StaticVectorIndex implements VectorIndex {
  readonly searches: Array<{ tenantId: string; k: number }> = [];
  readonly #results: readonly ScoredChunk[] | ((call: number) => ScoredChunk[]);

  constructor(results: readonly ScoredChunk[] | ((call: number) => ScoredChunk[])) {
    this.#results = results;
  }

  async search(
    _embedding: readonly number[],
    options: { tenantId: string; k: number },
  ): Promise<ScoredChunk[]> {
    const call = this.searches.length;
    this.searches.push({ tenantId: options.tenantId, k: options.k });
    const results = typeof this.#results === "function" ? this.#results(call) : this.#results;
    return structuredClone([...results]);
  }

  async existingHashes(_tenantId: string, _sourceId: string): Promise<Set<string>> {
    return new Set();
  }

  async upsert(_chunks: readonly IndexedChunk[]): Promise<number> {
    return 0;
  }

  async deleteStale(
    _tenantId: string,
    _sourceId: string,
    _keepHashes: readonly string[],
  ): Promise<number> {
    return 0;
  }

  async deleteMissingSources(
    _tenantId: string,
    _keepSourceIds: readonly string[],
  ): Promise<number> {
    return 0;
  }
}
