import type pg from "pg";
import { AppError } from "../errors/app-error.js";
import { vectorDimensions } from "../memory/migrations.js";
import { withTransaction } from "../memory/pg-transaction.js";
import type { IndexedChunk, ScoredChunk, VectorIndex } from "../ports/vector-index.js";
import { assertIndexVersion } from "../retrieval/index-version.js";

/** pgvector text literal, e.g. `[0.1,0.2]`. */
export function toVectorLiteral(v: readonly number[]): string {
  return `[${v.join(",")}]`;
}

/**
 * Search SQL of one version. Version and dimension are literals, not parameters: the planner
 * uses the version's partial index `kb_chunks_hnsw_<v>` only when the query repeats its
 * expression `embedding::vector(<d>)` and its predicate `index_version = '<v>'`. Parameters:
 * `$1` tenant, `$2` query vector literal, `$3` k. `relaxed_order` may return rows slightly out
 * of order, so the outer query sorts them again (pgvector's iterative scan pattern).
 */
export function searchSql(indexVersion: string, dimensions: number): string {
  const version = assertIndexVersion(indexVersion);
  const d = vectorDimensions(dimensions);
  return `WITH nearest AS MATERIALIZED (
  SELECT chunk_id, source_id, title, url, content,
    embedding::vector(${d}) <=> $2::vector(${d}) AS distance
  FROM kb_chunks
  WHERE tenant_id = $1 AND index_version = '${version}'
  ORDER BY embedding::vector(${d}) <=> $2::vector(${d})
  LIMIT $3)
SELECT chunk_id, source_id, title, url, content, 1 - distance AS similarity
FROM nearest ORDER BY distance`;
}

interface SearchRow {
  chunk_id: string;
  source_id: string;
  title: string;
  url: string | null;
  content: string;
  similarity: number;
}

/**
 * `VectorIndex` on `kb_chunks` (task 4.2), bound to one index version and its dimension. The
 * version must be recorded first (`IndexVersions.record`), which creates its HNSW index.
 */
export class PgVectorIndex implements VectorIndex {
  readonly #pool: pg.Pool;
  readonly #version: string;
  readonly #dimensions: number;
  readonly #searchSql: string;

  constructor(pool: pg.Pool, options: { indexVersion: string; dimensions: number }) {
    this.#pool = pool;
    this.#version = assertIndexVersion(options.indexVersion);
    this.#dimensions = vectorDimensions(options.dimensions);
    this.#searchSql = searchSql(this.#version, this.#dimensions);
  }

  async search(
    embedding: readonly number[],
    options: { tenantId: string; k: number },
  ): Promise<ScoredChunk[]> {
    this.#assertLength(embedding);
    const rows = await withTransaction(this.#pool, async (client) => {
      // Iterative scan keeps reading the HNSW index until k rows pass the tenant filter.
      await client.query("SET LOCAL hnsw.iterative_scan = relaxed_order");
      await client.query("SET LOCAL hnsw.ef_search = 100");
      const result = await client.query<SearchRow>(this.#searchSql, [
        options.tenantId,
        toVectorLiteral(embedding),
        options.k,
      ]);
      return result.rows;
    });
    return rows.map((row) => ({
      chunkId: row.chunk_id,
      sourceId: row.source_id,
      title: row.title,
      ...(row.url === null ? {} : { url: row.url }),
      text: row.content,
      similarity: row.similarity,
    }));
  }

  async existingHashes(tenantId: string, sourceId: string): Promise<Set<string>> {
    const { rows } = await this.#pool.query<{ content_hash: string }>(
      "SELECT content_hash FROM kb_chunks WHERE tenant_id = $1 AND index_version = $2 AND source_id = $3",
      [tenantId, this.#version, sourceId],
    );
    return new Set(rows.map((row) => row.content_hash));
  }

  async upsert(chunks: readonly IndexedChunk[]): Promise<number> {
    for (const chunk of chunks) this.#assertLength(chunk.embedding);
    if (chunks.length === 0) return 0;
    const { rowCount } = await this.#pool.query(
      `INSERT INTO kb_chunks
         (tenant_id, index_version, source_id, content_hash, chunk_id, title, url, content, embedding)
       SELECT t.tenant_id, $1, t.source_id, t.content_hash, t.chunk_id, t.title, t.url, t.content,
         t.embedding::vector
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
         $8::text[], $9::text[])
         AS t(tenant_id, source_id, content_hash, chunk_id, title, url, content, embedding)
       ON CONFLICT DO NOTHING
       RETURNING 1`,
      [
        this.#version,
        chunks.map((c) => c.tenantId),
        chunks.map((c) => c.sourceId),
        chunks.map((c) => c.contentHash),
        chunks.map((c) => c.chunkId),
        chunks.map((c) => c.title),
        chunks.map((c) => c.url ?? null),
        chunks.map((c) => c.text),
        chunks.map((c) => toVectorLiteral(c.embedding)),
      ],
    );
    return rowCount ?? 0;
  }

  async deleteStale(
    tenantId: string,
    sourceId: string,
    keepHashes: readonly string[],
  ): Promise<number> {
    const { rowCount } = await this.#pool.query(
      `DELETE FROM kb_chunks
       WHERE tenant_id = $1 AND index_version = $2 AND source_id = $3
         AND NOT (content_hash = ANY($4::text[]))`,
      [tenantId, this.#version, sourceId, [...keepHashes]],
    );
    return rowCount ?? 0;
  }

  async deleteMissingSources(tenantId: string, keepSourceIds: readonly string[]): Promise<number> {
    const { rows } = await this.#pool.query<{ sources: number }>(
      `WITH removed AS (
         DELETE FROM kb_chunks
         WHERE tenant_id = $1 AND index_version = $2 AND NOT (source_id = ANY($3::text[]))
         RETURNING source_id)
       SELECT count(DISTINCT source_id)::int AS sources FROM removed`,
      [tenantId, this.#version, [...keepSourceIds]],
    );
    return rows[0]?.sources ?? 0;
  }

  /** A vector of another length would fail the `vector(<d>)` cast or hide in the wrong index. */
  #assertLength(embedding: readonly number[]): void {
    if (embedding.length !== this.#dimensions) {
      throw new AppError("VALIDATION_FAILED", "Embedding length differs from index dimensions", {
        expected: this.#dimensions,
        actual: embedding.length,
      });
    }
  }
}
