import type pg from "pg";
import { AppError } from "../errors/app-error.js";
import { MIGRATION_LOCK_KEY, vectorDimensions } from "../memory/migrations.js";
import { withTransaction } from "../memory/pg-transaction.js";
import type { IndexManifest, IndexVersions } from "../ports/index-versions.js";
import { assertIndexVersion, indexVersionIndexName } from "../retrieval/index-version.js";

interface ManifestRow {
  index_version: string;
  embedding_model: string;
  embedding_dimensions: number;
  chunker_id: string;
  created_at: Date;
}

function toManifest(row: ManifestRow): IndexManifest {
  return {
    indexVersion: row.index_version,
    embeddingModel: row.embedding_model,
    embeddingDimensions: row.embedding_dimensions,
    chunkerId: row.chunker_id,
    createdAt: row.created_at,
  };
}

const MANIFEST_COLUMNS =
  "index_version, embedding_model, embedding_dimensions, chunker_id, created_at";

/** Manifests in `kb_index_versions`; each version has the partial index `kb_chunks_hnsw_<v>`. */
export class PgIndexVersions implements IndexVersions {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /**
   * One transaction: no statement limit (an HNSW build on existing rows takes long), the
   * migration lock (index DDL never races a migration or another record), then the manifest
   * and the index. Version and dimension are literals in the DDL, checked first.
   */
  async record(manifest: Omit<IndexManifest, "createdAt">): Promise<void> {
    const version = assertIndexVersion(manifest.indexVersion);
    const d = vectorDimensions(manifest.embeddingDimensions);
    await withTransaction(this.#pool, async (client) => {
      await client.query("SET LOCAL statement_timeout = 0");
      await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
      const inserted = await client.query(
        `INSERT INTO kb_index_versions (index_version, embedding_model, embedding_dimensions, chunker_id)
         VALUES ($1, $2, $3, $4) ON CONFLICT (index_version) DO NOTHING`,
        [version, manifest.embeddingModel, d, manifest.chunkerId],
      );
      if (inserted.rowCount === 0) {
        const { rows } = await client.query<ManifestRow>(
          `SELECT ${MANIFEST_COLUMNS} FROM kb_index_versions WHERE index_version = $1`,
          [version],
        );
        const existing = rows[0];
        if (
          existing === undefined ||
          existing.embedding_model !== manifest.embeddingModel ||
          existing.embedding_dimensions !== d ||
          existing.chunker_id !== manifest.chunkerId
        ) {
          throw new AppError("VALIDATION_FAILED", "Index version settings differ", {
            indexVersion: version,
          });
        }
      }
      await client.query(
        `CREATE INDEX IF NOT EXISTS ${indexVersionIndexName(version)} ON kb_chunks
         USING hnsw ((embedding::vector(${d})) vector_cosine_ops) WHERE index_version = '${version}'`,
      );
    });
  }

  async get(indexVersion: string): Promise<IndexManifest | null> {
    const { rows } = await this.#pool.query<ManifestRow>(
      `SELECT ${MANIFEST_COLUMNS} FROM kb_index_versions WHERE index_version = $1`,
      [indexVersion],
    );
    const row = rows[0];
    return row === undefined ? null : toManifest(row);
  }

  async list(): Promise<Array<IndexManifest & { chunks: number }>> {
    const { rows } = await this.#pool.query<ManifestRow & { chunks: number }>(
      `SELECT ${MANIFEST_COLUMNS},
         (SELECT count(*)::int FROM kb_chunks c WHERE c.index_version = v.index_version) AS chunks
       FROM kb_index_versions v ORDER BY created_at, index_version`,
    );
    return rows.map((row) => ({ ...toManifest(row), chunks: row.chunks }));
  }

  async remove(indexVersion: string): Promise<{ chunks: number }> {
    const version = assertIndexVersion(indexVersion);
    return withTransaction(this.#pool, async (client) => {
      await client.query("SET LOCAL statement_timeout = 0");
      await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
      const deleted = await client.query("DELETE FROM kb_chunks WHERE index_version = $1", [
        version,
      ]);
      await client.query("DELETE FROM kb_index_versions WHERE index_version = $1", [version]);
      await client.query(`DROP INDEX IF EXISTS ${indexVersionIndexName(version)}`);
      return { chunks: deleted.rowCount ?? 0 };
    });
  }
}
