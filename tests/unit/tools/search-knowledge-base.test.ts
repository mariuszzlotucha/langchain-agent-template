import { describe, expect, it } from "vitest";
import { createRetriever } from "../../../src/retrieval/retriever.js";
import { DOCUMENTS_PREAMBLE } from "../../../src/tools/format-documents.js";
import {
  createSearchKnowledgeBaseTool,
  type SearchArtifact,
} from "../../../src/tools/search-knowledge-base.tool.js";
import { toolContextFor } from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { staticRetriever } from "../../support/kb-retriever.js";
import { runToolViaAgent } from "../../support/run-tool.js";
import { TEST_IDENTITY, TEST_REQUEST_ID } from "../../support/test-identity.js";

const retrieverOn = (index: StaticVectorIndex) =>
  createRetriever({
    vectorIndex: index,
    embeddings: new CountingEmbeddings(),
    minScore: 0.3,
    topK: 5,
    tracingClient: null,
    metrics: new RecordingMetrics(),
  });

describe("search_knowledge_base", () => {
  it("is named search_knowledge_base", () =>
    expect(createSearchKnowledgeBaseTool({ retriever: staticRetriever() }).name).toBe(
      TOOL_NAMES.searchKnowledgeBase,
    ));

  it("returns the chunks as documents with source ids from S1", async () => {
    const message = await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: staticRetriever() }),
      { query: "zwrot towaru" },
    );
    expect(message.text.startsWith(DOCUMENTS_PREAMBLE)).toBe(true);
    expect(message.text).toContain('<document id="S1" title="Zwroty">');
    expect(message.text).toContain("Masz 14 dni na zwrot towaru od dnia doręczenia.");
    expect((message.artifact as SearchArtifact).sources).toEqual([
      { id: "S1", sourceId: "zwroty.md", chunkId: "zwroty.md#a1b2c3d4e5f6", title: "Zwroty" },
    ]);
  });

  it("keeps the url of a chunk in its source", async () => {
    const chunk = {
      chunkId: "zwroty.md#a1b2c3d4e5f6",
      sourceId: "zwroty.md",
      title: "Zwroty",
      url: "https://example.com/zwroty",
      text: "Masz 14 dni na zwrot.",
      similarity: 0.9,
    };
    const message = await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: staticRetriever([chunk]) }),
      { query: "zwrot" },
    );
    expect((message.artifact as SearchArtifact).sources[0]?.url).toBe("https://example.com/zwroty");
  });

  it("cuts the fragments to maxContextTokens and cites only the kept ones", async () => {
    const chunks = ["a", "b"].map((letter, index) => ({
      chunkId: `zwroty.md#${letter}`,
      sourceId: "zwroty.md",
      title: "Zwroty",
      text: letter.repeat(1600),
      similarity: 0.9 - index * 0.01,
    }));
    const message = await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: staticRetriever(chunks), maxContextTokens: 250 }),
      { query: "zwrot" },
    );
    expect((message.artifact as SearchArtifact).sources).toEqual([
      { id: "S1", sourceId: "zwroty.md", chunkId: "zwroty.md#a", title: "Zwroty" },
    ]);
    expect(message.text).toContain(" […]");
    expect(message.text).not.toContain('id="S2"');
  });

  it("returns NO_RELEVANT_CONTEXT and no sources without results", async () => {
    const message = await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: staticRetriever([]) }),
      { query: "zwrot towaru" },
    );
    expect(message.text).toBe("NO_RELEVANT_CONTEXT");
    expect(message.artifact).toEqual({ sources: [] });
  });

  it("searches only the tenant of the run", async () => {
    const index = new StaticVectorIndex(DEFAULT_KB_CHUNKS);
    await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: retrieverOn(index) }),
      { query: "zwrot" },
      toolContextFor({ ...TEST_IDENTITY, tenantId: "t2" }, TEST_REQUEST_ID),
    );
    expect(index.searches.map((search) => search.tenantId)).toEqual(["t2"]);
  });

  it("returns a validation error for a one-character query without searching", async () => {
    const index = new StaticVectorIndex(DEFAULT_KB_CHUNKS);
    const message = await runToolViaAgent(
      createSearchKnowledgeBaseTool({ retriever: retrieverOn(index) }),
      { query: "z" },
    );
    expect(message.status).toBe("error");
    expect(index.searches).toEqual([]);
  });
});
