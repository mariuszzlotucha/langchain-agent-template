import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
// "langsmith/client" in 0.12.0 is the generated REST client; the tracing Client lives here.
import { Client, type ClientConfig } from "langsmith";
import { createAnonymizer } from "langsmith/anonymizer";
import type { Env } from "../config/env.js";
import { redactText } from "./redact.js";

/**
 * Masks every string in run inputs, outputs, metadata and errors. `maxDepth: 24` because the
 * default 10 misses deep payloads such as `messages[].kwargs.content[].text`.
 */
export const anonymizeTraceValues = createAnonymizer((value) => redactText(value), {
  maxDepth: 24,
});

/**
 * Pass `hideInputs`/`hideOutputs` only as `true`: an explicit `false` makes the client skip the
 * anonymizer for that field (`config.hideInputs ?? config.anonymizer`).
 */
export function traceClientOptions(
  env: Pick<Env, "LANGSMITH_API_KEY" | "LANGSMITH_HIDE_INPUTS" | "LANGSMITH_HIDE_OUTPUTS">,
): ClientConfig {
  return {
    ...(env.LANGSMITH_API_KEY === undefined ? {} : { apiKey: env.LANGSMITH_API_KEY }),
    anonymizer: anonymizeTraceValues,
    ...(env.LANGSMITH_HIDE_INPUTS ? { hideInputs: true } : {}),
    ...(env.LANGSMITH_HIDE_OUTPUTS ? { hideOutputs: true } : {}),
  };
}

export interface Tracing {
  client: Client | null;
  /** Pass to every agent, graph and workflow call; empty when tracing is off. */
  callbacks: BaseCallbackHandler[];
  /** Waits until queued trace batches are sent. */
  flush(): Promise<void>;
}

export function createTracing(
  env: Pick<
    Env,
    | "LANGSMITH_TRACING"
    | "LANGSMITH_API_KEY"
    | "LANGSMITH_PROJECT"
    | "LANGSMITH_HIDE_INPUTS"
    | "LANGSMITH_HIDE_OUTPUTS"
  >,
): Tracing {
  if (!env.LANGSMITH_TRACING) return { client: null, callbacks: [], flush: async () => {} };
  const client = new Client(traceClientOptions(env));
  return {
    client,
    callbacks: [new LangChainTracer({ client, projectName: env.LANGSMITH_PROJECT })],
    flush: () => client.awaitPendingTraceBatches(),
  };
}
