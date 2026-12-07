import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import type { Client } from "langsmith";
import { traceable } from "langsmith/traceable";
import type { Logger } from "pino";
import { describeErrorForLog } from "../observability/redact.js";
import type { MetricEvent, Metrics } from "../ports/metrics.js";
import type { RetrievalResult, Retriever } from "../ports/retriever.js";
import type { VectorIndex } from "../ports/vector-index.js";
import { reciprocalRankFusion } from "./fusion.js";
import { applyQualityGate } from "./quality-gate.js";
import type { QueryTransform } from "./query-transforms.js";

export interface RetrieverDeps {
  vectorIndex: VectorIndex;
  embeddings: EmbeddingsInterface;
  /** Without it only the query itself is searched. */
  transform?: QueryTransform;
  minScore: number;
  /** Chunks kept after the quality gate; each query searches `topK * 2`. */
  topK: number;
  tracingClient: Client | null;
  /** Gets one `retrieval` per call: its status and duration, never the query or the tenant. */
  metrics: Metrics;
  /** Gets `retrieval metric failed` on `warn` when `metrics` throws; without it, nothing is logged. */
  logger?: Logger;
}

/**
 * Pipeline: transform → one `embedDocuments` for all queries → `search` with `k = topK * 2` per
 * query → RRF → quality gate. With a tracing client the run is a LangSmith `retriever` run whose
 * outputs carry only the status and chunk ids, never chunk text. Every call records one
 * `retrieval` (`ok`, `no_relevant_context`, or `error` before the error is rethrown); a failing
 * metrics sink never fails the retrieval.
 */
export function createRetriever(deps: RetrieverDeps): Retriever {
  const run = async (query: string, tenantId: string): Promise<RetrievalResult> => {
    const queries = deps.transform === undefined ? [query] : await deps.transform(query);
    const vectors = await deps.embeddings.embedDocuments(queries);
    const k = deps.topK * 2;
    const rankings = await Promise.all(
      vectors.map((vector) => deps.vectorIndex.search(vector, { tenantId, k })),
    );
    return applyQualityGate(reciprocalRankFusion(rankings), {
      minScore: deps.minScore,
      maxChunks: deps.topK,
    });
  };

  // No client means tracing is off: no wrapper, so no run can reach LangSmith through a default
  // client without the anonymizer.
  const traced =
    deps.tracingClient === null
      ? run
      : traceable(run, {
          name: "retrieve",
          run_type: "retriever",
          client: deps.tracingClient,
          tracingEnabled: true,
          processOutputs: (outputs) => ({
            status: outputs.status,
            chunkIds: outputs.chunks.map((chunk) => chunk.chunkId),
          }),
        });

  const record = (
    status: Extract<MetricEvent, { type: "retrieval" }>["status"],
    started: number,
  ) => {
    try {
      deps.metrics.record({
        type: "retrieval",
        status,
        mode: "dense",
        durationMs: performance.now() - started,
      });
    } catch (error: unknown) {
      // A broken metrics sink must not fail the search: the error is only logged, without the
      // stack and without the query or the tenant.
      try {
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        deps.logger?.warn(fields, "retrieval metric failed");
      } catch {
        // A failing logger must not fail the search either.
      }
    }
  };

  return {
    retrieve: async (query, options) => {
      const started = performance.now();
      try {
        const result = await traced(query, options.tenantId);
        record(result.status, started);
        return result;
      } catch (error: unknown) {
        record("error", started);
        throw error;
      }
    },
  };
}
