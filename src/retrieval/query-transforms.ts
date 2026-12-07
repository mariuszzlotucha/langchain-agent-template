import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { z } from "zod";

/** Turns a user query into the queries to search: the original first. */
export type QueryTransform = (query: string) => Promise<string[]>;

const MultiQuerySchema = z
  .object({ queries: z.array(z.string().min(2).max(300)).min(1).max(5) })
  .meta({ title: "multi_query" });

/**
 * System prompt of the multi-query call. `{variants}` stands for the number of variants and is
 * filled in at call time. Versioned in `src/prompts/registry.ts`.
 */
export const MULTI_QUERY_PROMPT = [
  "Write up to {variants} alternative search queries for the user's question.",
  "They search a customer support knowledge base.",
  "Keep the language of the question. Use other words and synonyms, not a copy of the question.",
].join(" ");

/**
 * Multi-query: `[query, ...variants]` with variants unique (trimmed, case-insensitive, never the
 * query itself), cut to `variants + 1` items. Any model error or invalid output gives `[query]`,
 * so retrieval works without the utility model.
 */
export function createMultiQueryTransform(
  model: BaseChatModel,
  options: { variants: number },
): QueryTransform {
  return async (query) => {
    try {
      const raw = await model.withStructuredOutput(MultiQuerySchema).invoke([
        {
          role: "system",
          content: MULTI_QUERY_PROMPT.replace("{variants}", String(options.variants)),
        },
        { role: "user", content: query },
      ]);
      const { queries } = MultiQuerySchema.parse(raw);
      const seen = new Set([normalize(query)]);
      const result = [query];
      for (const candidate of queries) {
        const variant = candidate.trim();
        const normalized = normalize(variant);
        if (variant === "" || seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(variant);
      }
      return result.slice(0, options.variants + 1);
    } catch {
      return [query];
    }
  };
}

function normalize(text: string): string {
  return text.trim().toLowerCase();
}
