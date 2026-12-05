import { describe, expect, it } from "vitest";
import { InMemoryVectorIndex } from "../../../src/adapters/in-memory-vector-index.js";
import { describeVectorIndexContract } from "../../support/contracts/vector-index.contract.js";

describeVectorIndexContract("InMemoryVectorIndex", async () => new InMemoryVectorIndex(), {
  dimensions: 8,
});

describe("InMemoryVectorIndex", () => {
  it("returns copies: changing a result does not change the stored chunk", async () => {
    const index = new InMemoryVectorIndex();
    await index.upsert([
      {
        tenantId: "t1",
        sourceId: "zwroty.md",
        chunkId: "zwroty.md#a1",
        contentHash: "a1",
        title: "Zwroty",
        text: "Masz 14 dni na zwrot.",
        embedding: [1, 0],
      },
    ]);

    const [first] = await index.search([1, 0], { tenantId: "t1", k: 1 });
    if (first) first.text = "zmienione";

    const [again] = await index.search([1, 0], { tenantId: "t1", k: 1 });
    expect(again?.text).toBe("Masz 14 dni na zwrot.");
  });
});
