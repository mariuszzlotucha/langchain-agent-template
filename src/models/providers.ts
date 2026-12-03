import type { Env } from "../config/env.js";

/**
 * The only list of supported model providers. Plain data without LangChain imports, so
 * `src/config/` can validate `.env` against it. Adding a provider: one entry here plus its
 * package and a branch in the factories.
 */
export const MODEL_PROVIDERS = {
  openai: { apiKeyVar: "OPENAI_API_KEY", embeddings: true },
  anthropic: { apiKeyVar: "ANTHROPIC_API_KEY", embeddings: false },
  openrouter: { apiKeyVar: "OPENROUTER_API_KEY", embeddings: true },
} as const satisfies Record<
  string,
  {
    apiKeyVar: "OPENAI_API_KEY" | "ANTHROPIC_API_KEY" | "OPENROUTER_API_KEY";
    embeddings: boolean;
  }
>;

export type ModelProvider = keyof typeof MODEL_PROVIDERS;

/** OpenAI-compatible endpoint, used for OpenRouter embeddings. */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export function isModelProvider(name: string): name is ModelProvider {
  return Object.hasOwn(MODEL_PROVIDERS, name);
}

/** Splits on the first `:`, so `openrouter:anthropic/claude-sonnet-4.5` keeps the model path. */
export function parseModelSpec(spec: string): { provider: ModelProvider; model: string } {
  const separator = spec.indexOf(":");
  if (separator === -1) throw new Error("Model spec must match provider:model");
  const provider = spec.slice(0, separator);
  // The prefix is not echoed: it comes from configuration and may end up in logs.
  if (!isModelProvider(provider)) throw new Error("Unknown model provider");
  return { provider, model: spec.slice(separator + 1) };
}

/** API key for the provider named in `spec`, read from the validated env. */
export function apiKeyFor(env: Env, spec: string): string | undefined {
  return env[MODEL_PROVIDERS[parseModelSpec(spec).provider].apiKeyVar];
}
