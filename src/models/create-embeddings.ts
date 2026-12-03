import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { OpenAIEmbeddings } from "@langchain/openai";
import { MODEL_PROVIDERS, OPENROUTER_BASE_URL, parseModelSpec } from "./providers.js";

export interface EmbeddingsOptions {
  dimensions: number;
  apiKey?: string;
}

/** Builds the embeddings for a `<provider>:<model>` spec. Does not touch the network. */
export function createEmbeddings(spec: string, options: EmbeddingsOptions): EmbeddingsInterface {
  const { provider, model } = parseModelSpec(spec);
  // loadEnv rejects such specs; this guards direct callers.
  if (!MODEL_PROVIDERS[provider].embeddings) {
    throw new Error(`Provider ${provider} has no embeddings`);
  }
  const fields = {
    model,
    dimensions: options.dimensions,
    ...(options.apiKey === undefined ? {} : { apiKey: options.apiKey }),
  };
  // OpenRouter serves embeddings through an OpenAI-compatible API.
  return provider === "openrouter"
    ? new OpenAIEmbeddings({ ...fields, configuration: { baseURL: OPENROUTER_BASE_URL } })
    : new OpenAIEmbeddings(fields);
}
