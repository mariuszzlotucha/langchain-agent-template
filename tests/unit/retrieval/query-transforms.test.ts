import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import {
  createMultiQueryTransform,
  MULTI_QUERY_PROMPT,
} from "../../../src/retrieval/query-transforms.js";

describe("createMultiQueryTransform", () => {
  it("multi-query keeps original first and dedupes", async () => {
    const m = fakeModel().structuredResponse({
      queries: ["zwrot pieniędzy", "jak zwrócić towar?"],
    });
    expect(await createMultiQueryTransform(m, { variants: 3 })("Jak zwrócić towar?")).toEqual([
      "Jak zwrócić towar?",
      "zwrot pieniędzy",
    ]);
  });

  it("trims variants, drops repeats and cuts to variants + 1", async () => {
    const m = fakeModel().structuredResponse({
      queries: ["  koszt dostawy ", "Koszt dostawy", "czas dostawy", "dostawa za darmo"],
    });
    expect(await createMultiQueryTransform(m, { variants: 2 })("Ile kosztuje dostawa?")).toEqual([
      "Ile kosztuje dostawa?",
      "koszt dostawy",
      "czas dostawy",
    ]);
  });

  it("multi-query falls back on model error", async () => {
    const broken = {
      withStructuredOutput: () => ({
        invoke: async () => {
          throw new Error("boom");
        },
      }),
    } as unknown as BaseChatModel;
    expect(await createMultiQueryTransform(broken, { variants: 2 })("q")).toEqual(["q"]);
  });

  it("falls back when the model breaks the schema", async () => {
    const m = fakeModel().structuredResponse({ queries: [] });
    expect(await createMultiQueryTransform(m, { variants: 2 })("q")).toEqual(["q"]);
  });

  it("sends the same system prompt for variants: 2 as before the prompt registry", async () => {
    const seen: unknown[] = [];
    const recording = {
      withStructuredOutput: () => ({
        invoke: async (messages: unknown) => {
          seen.push(messages);
          return { queries: ["zwrot pieniędzy"] };
        },
      }),
    } as unknown as BaseChatModel;
    expect(
      await createMultiQueryTransform(recording, { variants: 2 })("Jak zwrócić towar?"),
    ).toEqual(["Jak zwrócić towar?", "zwrot pieniędzy"]);
    expect(seen).toEqual([
      [
        {
          role: "system",
          content:
            "Write up to 2 alternative search queries for the user's question. They search a customer support knowledge base. Keep the language of the question. Use other words and synonyms, not a copy of the question.",
        },
        { role: "user", content: "Jak zwrócić towar?" },
      ],
    ]);
  });
});

describe("MULTI_QUERY_PROMPT", () => {
  it("has the {variants} placeholder exactly once", () => {
    expect(MULTI_QUERY_PROMPT.split("{variants}")).toHaveLength(2);
  });
});
