import type { ScoredChunk } from "./vector-index.js";

export type RetrievedChunk = ScoredChunk & { fusedScore: number };

export type RetrievalResult =
  | { status: "ok"; chunks: RetrievedChunk[] }
  | { status: "no_relevant_context"; chunks: [] };

/** Knowledge base search for one tenant: query transforms, fusion and the quality gate. */
export interface Retriever {
  retrieve(query: string, options: { tenantId: string }): Promise<RetrievalResult>;
}
