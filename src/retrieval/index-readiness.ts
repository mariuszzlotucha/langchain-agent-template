import type { IndexManifest, IndexVersions } from "../ports/index-versions.js";

/** Whether the index of the active version can serve traffic (task 11.4, RF15). */
export type IndexReadiness =
  | { ready: true }
  | { ready: false; reason: "missing" | "settings_mismatch" };

/** Settings the instance runs with: `INDEX_VERSION`, the embedding model and the chunker. */
export type ExpectedIndexSettings = Omit<IndexManifest, "createdAt">;

/**
 * Compares the manifest of `expected.indexVersion` with the instance's settings. No manifest:
 * `missing`. Another embedding model, dimension or chunker: `settings_mismatch`, because query
 * vectors would not match the stored ones.
 */
export async function checkIndexReadiness(
  versions: IndexVersions,
  expected: ExpectedIndexSettings,
): Promise<IndexReadiness> {
  const manifest = await versions.get(expected.indexVersion);
  if (manifest === null) return { ready: false, reason: "missing" };
  if (
    manifest.embeddingModel !== expected.embeddingModel ||
    manifest.embeddingDimensions !== expected.embeddingDimensions ||
    manifest.chunkerId !== expected.chunkerId
  ) {
    return { ready: false, reason: "settings_mismatch" };
  }
  return { ready: true };
}
