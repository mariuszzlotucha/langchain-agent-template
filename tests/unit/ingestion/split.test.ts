import { describe, expect, it } from "vitest";
import { CHUNKER_ID, splitDocument } from "../../../src/ingestion/split.js";

const doc = (text: string) => ({ sourceId: "zwroty.md", title: "Zwroty", text });

describe("splitDocument", () => {
  it("names the chunker after its settings", () => expect(CHUNKER_ID).toBe("recursive-800-120"));

  it("gives chunk ids from the source and the sha256 of the text", async () => {
    const chunks = await splitDocument({ ...doc("Masz 14 dni na zwrot."), url: "https://x.pl/z" });
    expect(chunks).toHaveLength(1);
    const [only] = chunks;
    expect(only?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(only?.chunkId).toBe(`zwroty.md#${only?.contentHash.slice(0, 12)}`);
    expect(only).toMatchObject({
      sourceId: "zwroty.md",
      title: "Zwroty",
      url: "https://x.pl/z",
      text: "Masz 14 dni na zwrot.",
    });
  });

  it("splits long text by chunkSize", async () => {
    const text = Array.from({ length: 6 }, (_, i) => `Akapit ${i} ${"słowo ".repeat(20)}`).join(
      "\n\n",
    );
    const chunks = await splitDocument(doc(text), { chunkSize: 200, chunkOverlap: 20 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(200);
  });

  it("drops chunks with a duplicate hash", async () => {
    const chunks = await splitDocument(doc("Ten sam akapit.\n\nTen sam akapit."), {
      chunkSize: 20,
      chunkOverlap: 0,
    });
    expect(chunks.map((c) => c.text)).toEqual(["Ten sam akapit."]);
  });
});
