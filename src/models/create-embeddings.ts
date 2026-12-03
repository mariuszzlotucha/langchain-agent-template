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
  if (provider !== "openrouter") return new OpenAIEmbeddings(fields);
  // OpenAIEmbeddings falls back to OPENAI_API_KEY from env; without an explicit key that key
  // would go to openrouter.ai.
  if (options.apiKey === undefined) {
    throw new Error("OPENROUTER_API_KEY is required for openrouter embeddings");
  }
  // OpenRouter serves embeddings through an OpenAI-compatible API.
  return new OpenAIEmbeddings({ ...fields, configuration: { baseURL: OPENROUTER_BASE_URL } });
}
