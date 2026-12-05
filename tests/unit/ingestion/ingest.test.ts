import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InMemoryVectorIndex } from "../../../src/adapters/in-memory-vector-index.js";
import { AppError } from "../../../src/errors/app-error.js";
import { ingestDocuments } from "../../../src/ingestion/ingest.js";
import { loadMarkdownDir } from "../../../src/ingestion/load-markdown.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";

const KB_DIR = fileURLToPath(new URL("../../fixtures/kb", import.meta.url));
const ANY_VECTOR = [1, 0, 0, 0, 0, 0, 0, 0];

async function setup() {
  const vectorIndex = new InMemoryVectorIndex();
  const embeddings = new CountingEmbeddings();
  const documents = await loadMarkdownDir(KB_DIR);
  return { deps: { vectorIndex, embeddings }, vectorIndex, embeddings, documents };
}

describe("ingestDocuments", () => {
  it("embeds and inserts every chunk on the first run", async () => {
    const { deps, embeddings, documents } = await setup();

    const report = await ingestDocuments(deps, { tenantId: "t1", documents });

    expect(report.sources).toBe(2);
    expect(report.sourcesDeleted).toBe(0);
    expect(report.chunksInserted).toBeGreaterThan(0);
    expect(report.chunksInserted).toBe(report.textsEmbedded);
    expect(report.chunksSkipped).toBe(0);
    expect(report.chunksDeleted).toBe(0);
    expect(embeddings.embeddedTexts).toHaveLength(report.textsEmbedded);
  });

  it("embeds nothing on a second run over the same files", async () => {
    const { deps, documents } = await setup();
    const first = await ingestDocuments(deps, { tenantId: "t1", documents });

    const second = await ingestDocuments(deps, { tenantId: "t1", documents });

    expect(second).toMatchObject({ chunksInserted: 0, textsEmbedded: 0, chunksDeleted: 0 });
    expect(second.chunksSkipped).toBe(first.chunksInserted);
  });

  it("replaces stale chunks after a source changes", async () => {
    const { deps, documents } = await setup();
    await ingestDocuments(deps, { tenantId: "t1", documents });
    const changed = documents.map((d) =>
      d.sourceId === "dostawa.md"
        ? { ...d, text: "# Dostawa\n\nWysyłamy w ciągu 48 godzin od zaksięgowania wpłaty." }
        : d,
    );

    const report = await ingestDocuments(deps, { tenantId: "t1", documents: changed });

    expect(report.chunksDeleted).toBeGreaterThanOrEqual(1);
    expect(report.chunksInserted).toBeGreaterThanOrEqual(1);
  });

  it("keeps tenants apart: search of t2 after ingestion for t1 gives nothing", async () => {
    const { deps, vectorIndex, documents } = await setup();
    await ingestDocuments(deps, { tenantId: "t1", documents });

    expect(await vectorIndex.search(ANY_VECTOR, { tenantId: "t2", k: 10 })).toEqual([]);
    expect(await vectorIndex.search(ANY_VECTOR, { tenantId: "t1", k: 10 })).not.toEqual([]);
  });

  it("removes chunks of a source that is no longer listed", async () => {
    const { deps, vectorIndex, documents } = await setup();
    await ingestDocuments(deps, { tenantId: "t1", documents });
    const withoutDostawa = documents.filter((d) => d.sourceId !== "dostawa.md");

    const report = await ingestDocuments(deps, { tenantId: "t1", documents: withoutDostawa });

    expect(report.sourcesDeleted).toBe(1);
    const left = await vectorIndex.search(ANY_VECTOR, { tenantId: "t1", k: 100 });
    expect(left.length).toBeGreaterThan(0);
    expect(new Set(left.map((c) => c.sourceId))).toEqual(new Set(["zwroty.md"]));
  });

  it("rejects an empty document list without touching the index", async () => {
    const { deps, vectorIndex, documents } = await setup();
    await ingestDocuments(deps, { tenantId: "t1", documents });
    const before = await vectorIndex.search(ANY_VECTOR, { tenantId: "t1", k: 100 });

    const error = await ingestDocuments(deps, { tenantId: "t1", documents: [] }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "VALIDATION_FAILED", message: "No documents to ingest" });
    expect(await vectorIndex.search(ANY_VECTOR, { tenantId: "t1", k: 100 })).toEqual(before);
  });
});
