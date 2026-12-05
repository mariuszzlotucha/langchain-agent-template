import { describe, expect, it } from "vitest";
import { checkIndexReadiness } from "../../../src/retrieval/index-readiness.js";
import { FixedIndexVersions } from "../../fakes/fixed-index-versions.js";

const EXPECTED = {
  indexVersion: "v1",
  embeddingModel: "openai:text-embedding-3-small",
  embeddingDimensions: 1536,
  chunkerId: "recursive-800-120",
};

describe("checkIndexReadiness", () => {
  it("is ready when the manifest of the version matches every setting", async () => {
    const versions = new FixedIndexVersions([EXPECTED]);
    expect(await checkIndexReadiness(versions, EXPECTED)).toEqual({ ready: true });
    expect(versions.gets).toEqual(["v1"]);
  });

  it("gives missing without a manifest of the expected version", async () => {
    const versions = new FixedIndexVersions([{ ...EXPECTED, indexVersion: "v2" }]);
    expect(await checkIndexReadiness(versions, EXPECTED)).toEqual({
      ready: false,
      reason: "missing",
    });
  });

  it.each([
    ["embedding model", { embeddingModel: "openai:text-embedding-3-large" }],
    ["embedding dimensions", { embeddingDimensions: 1024 }],
    ["chunker", { chunkerId: "recursive-1000-200" }],
  ])("gives settings_mismatch for another %s", async (_name, differs) => {
    const versions = new FixedIndexVersions([{ ...EXPECTED, ...differs }]);
    expect(await checkIndexReadiness(versions, EXPECTED)).toEqual({
      ready: false,
      reason: "settings_mismatch",
    });
  });
});
