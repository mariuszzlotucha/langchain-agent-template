import { describe, expect, it } from "vitest";
import { verifyDraftCitations } from "../../../src/graphs/ticket-triage/nodes/draft-reply.js";

const doc = (id: string) => ({
  id,
  source: { id, sourceId: `${id}.md`, chunkId: `${id}.md#1`, title: id },
});
const documents = [doc("S1"), doc("S2"), doc("S3")];

describe("verifyDraftCitations", () => {
  it("keeps known ids in citation order", () => {
    expect(verifyDraftCitations(["S3", "S1"], documents).map((s) => s.id)).toEqual(["S3", "S1"]);
  });

  it("drops unknown ids", () => {
    expect(verifyDraftCitations(["S9", "S2"], documents).map((s) => s.id)).toEqual(["S2"]);
  });

  it("drops repeated ids", () => {
    expect(verifyDraftCitations(["S2", "S2", "S1", "S2"], documents).map((s) => s.id)).toEqual([
      "S2",
      "S1",
    ]);
  });

  it("returns no sources for only unknown ids or no citations", () => {
    expect(verifyDraftCitations(["S9"], documents)).toEqual([]);
    expect(verifyDraftCitations([], documents)).toEqual([]);
  });

  it("returns the source of the document", () => {
    expect(verifyDraftCitations(["S1"], documents)).toEqual([documents[0]?.source]);
  });
});
