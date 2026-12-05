/**
 * Name of one knowledge base index version, e.g. `v1`. It goes into SQL text and into the name
 * of the version's HNSW index (`kb_chunks_hnsw_<version>`), so it is narrower than `ID_SEGMENT`:
 * no capitals or `-`, and short enough for Postgres' 63-character identifiers without quoting.
 */
export const INDEX_VERSION_PATTERN = /^[a-z0-9_]{1,40}$/;

/** `value` when it matches `INDEX_VERSION_PATTERN`; otherwise throws before it reaches SQL. */
export function assertIndexVersion(value: string): string {
  if (!INDEX_VERSION_PATTERN.test(value)) {
    throw new Error(`indexVersion must match ${INDEX_VERSION_PATTERN.source}`);
  }
  return value;
}

/** Name of the partial HNSW index of one version. */
export function indexVersionIndexName(indexVersion: string): string {
  return `kb_chunks_hnsw_${assertIndexVersion(indexVersion)}`;
}
