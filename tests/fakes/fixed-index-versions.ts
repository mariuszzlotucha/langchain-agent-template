import type { IndexManifest, IndexVersions } from "../../src/ports/index-versions.js";

/** Manifests held in a map. Records each `get` call in `gets`; `record` does not check settings. */
export class FixedIndexVersions implements IndexVersions {
  readonly gets: string[] = [];
  readonly #manifests = new Map<string, IndexManifest>();

  constructor(manifests: ReadonlyArray<Omit<IndexManifest, "createdAt">> = []) {
    for (const manifest of manifests)
      this.#manifests.set(manifest.indexVersion, { ...manifest, createdAt: new Date(0) });
  }

  async record(manifest: Omit<IndexManifest, "createdAt">): Promise<void> {
    if (!this.#manifests.has(manifest.indexVersion)) {
      this.#manifests.set(manifest.indexVersion, { ...manifest, createdAt: new Date() });
    }
  }

  async get(indexVersion: string): Promise<IndexManifest | null> {
    this.gets.push(indexVersion);
    return this.#manifests.get(indexVersion) ?? null;
  }

  async list(): Promise<Array<IndexManifest & { chunks: number }>> {
    return [...this.#manifests.values()].map((manifest) => ({ ...manifest, chunks: 0 }));
  }

  async remove(indexVersion: string): Promise<{ chunks: number }> {
    this.#manifests.delete(indexVersion);
    return { chunks: 0 };
  }
}
