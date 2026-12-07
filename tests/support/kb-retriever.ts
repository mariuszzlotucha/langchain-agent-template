import type { Retriever } from "../../src/ports/retriever.js";
import type { ScoredChunk } from "../../src/ports/vector-index.js";
import type { QueryTransform } from "../../src/retrieval/query-transforms.js";
import { createRetriever } from "../../src/retrieval/retriever.js";
import { CountingEmbeddings } from "../fakes/counting-embeddings.js";
import { RecordingMetrics } from "../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../fakes/static-vector-index.js";

/**
 * Real retriever on fixed search results (`DEFAULT_KB_CHUNKS` by default), deterministic
 * embeddings and no tracing. Without `transform` only the query itself is searched.
 */
export function staticRetriever(
  chunks: readonly ScoredChunk[] = DEFAULT_KB_CHUNKS,
  options: { transform?: QueryTransform } = {},
): Retriever {
  return createRetriever({
    vectorIndex: new StaticVectorIndex(chunks),
    embeddings: new CountingEmbeddings(),
    ...(options.transform === undefined ? {} : { transform: options.transform }),
    minScore: 0.3,
    topK: 5,
    tracingClient: null,
    metrics: new RecordingMetrics(),
  });
}
