import { createHash } from "node:crypto";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import type { SourceDocument } from "./load-markdown.js";

/** Chunker settings recorded in the index manifest: a change means a new index version. */
export const CHUNKER_ID = "recursive-800-120";

export interface DocChunk {
  sourceId: string;
  chunkId: string;
  /** sha256 hex of `text`. */
  contentHash: string;
  title: string;
  url?: string;
  text: string;
}

/**
 * Splits with `RecursiveCharacterTextSplitter` (defaults 800 / 120, matching `CHUNKER_ID`).
 * `chunkId = ${sourceId}#${contentHash.slice(0, 12)}`; chunks with a repeated hash are dropped.
 */
export async function splitDocument(
  doc: SourceDocument,
  options: { chunkSize?: number; chunkOverlap?: number } = {},
): Promise<DocChunk[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: options.chunkSize ?? 800,
    chunkOverlap: options.chunkOverlap ?? 120,
  });
  const seen = new Set<string>();
  const chunks: DocChunk[] = [];
  for (const text of await splitter.splitText(doc.text)) {
    const contentHash = createHash("sha256").update(text).digest("hex");
    if (seen.has(contentHash)) continue;
    seen.add(contentHash);
    chunks.push({
      sourceId: doc.sourceId,
      chunkId: `${doc.sourceId}#${contentHash.slice(0, 12)}`,
      contentHash,
      title: doc.title,
      ...(doc.url === undefined ? {} : { url: doc.url }),
      text,
    });
  }
  return chunks;
}
