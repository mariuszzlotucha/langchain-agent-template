import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { AppError } from "../errors/app-error.js";
import type { VectorIndex } from "../ports/vector-index.js";
import type { SourceDocument } from "./load-markdown.js";
import { splitDocument } from "./split.js";

export interface IngestReport {
  sources: number;
  /** Sources of the tenant that were in the index but not in `documents`. */
  sourcesDeleted: number;
  chunksInserted: number;
  chunksSkipped: number;
  chunksDeleted: number;
  textsEmbedded: number;
}

/**
 * Hash-based dedupe (ADR 0003). For each source: split → `existingHashes` → embed only new
 * chunks → `upsert` → `deleteStale` with all current hashes. Then `deleteMissingSources` removes
 * sources that are no longer listed, so `documents` must be the whole knowledge base of the
 * tenant. An empty list is rejected before any change, so a wrong directory cannot wipe the index.
 * Run one ingestion per tenant and index version at a time: there is no lock between runs.
 */
export async function ingestDocuments(
  deps: { vectorIndex: VectorIndex; embeddings: EmbeddingsInterface },
  input: { tenantId: string; documents: readonly SourceDocument[] },
): Promise<IngestReport> {
  const { vectorIndex, embeddings } = deps;
  const { tenantId, documents } = input;
  if (documents.length === 0) throw new AppError("VALIDATION_FAILED", "No documents to ingest");

  const report: IngestReport = {
    sources: documents.length,
    sourcesDeleted: 0,
    chunksInserted: 0,
    chunksSkipped: 0,
    chunksDeleted: 0,
    textsEmbedded: 0,
  };

  for (const doc of documents) {
    const chunks = await splitDocument(doc);
    const existing = await vectorIndex.existingHashes(tenantId, doc.sourceId);
    const fresh = chunks.filter((chunk) => !existing.has(chunk.contentHash));
    const vectors =
      fresh.length === 0 ? [] : await embeddings.embedDocuments(fresh.map((c) => c.text));
    if (vectors.length !== fresh.length) {
      throw new AppError("INTERNAL", "Embeddings count does not match chunks");
    }
    const inserted = await vectorIndex.upsert(
      fresh.map((chunk, i) => ({ ...chunk, tenantId, embedding: vectors[i] ?? [] })),
    );
    report.textsEmbedded += fresh.length;
    report.chunksInserted += inserted;
    report.chunksSkipped += chunks.length - inserted;
    report.chunksDeleted += await vectorIndex.deleteStale(
      tenantId,
      doc.sourceId,
      chunks.map((chunk) => chunk.contentHash),
    );
  }

  report.sourcesDeleted = await vectorIndex.deleteMissingSources(
    tenantId,
    documents.map((doc) => doc.sourceId),
  );
  return report;
}
