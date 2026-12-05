import { describe, expect, it } from "vitest";
import type { IndexedChunk, VectorIndex } from "../../../src/ports/vector-index.js";

/** Unit vector along `axis`, plus `tilt` along the next axis. */
function vector(dimensions: number, axis: number, tilt = 0): number[] {
  const v = new Array<number>(dimensions).fill(0);
  v[axis] = 1;
  v[(axis + 1) % dimensions] = tilt;
  return v;
}

function chunk(
  dimensions: number,
  fields: { tenantId?: string; sourceId?: string; hash: string; axis?: number; tilt?: number },
): IndexedChunk {
  const sourceId = fields.sourceId ?? "zwroty.md";
  return {
    tenantId: fields.tenantId ?? "t1",
    sourceId,
    chunkId: `${sourceId}#${fields.hash}`,
    contentHash: fields.hash,
    title: "Zwroty",
    text: `Fragment ${fields.hash}`,
    embedding: vector(dimensions, fields.axis ?? 0, fields.tilt ?? 0),
  };
}

/** Cases every `VectorIndex` adapter must pass: in memory and Postgres. */
export function describeVectorIndexContract(
  name: string,
  factory: () => Promise<VectorIndex>,
  options: { dimensions: number },
): void {
  const d = options.dimensions;

  describe(`VectorIndex contract: ${name}`, () => {
    it("orders results by similarity and limits them to k", async () => {
      const index = await factory();
      await index.upsert([
        chunk(d, { hash: "far", axis: 1 }),
        chunk(d, { hash: "same", axis: 0 }),
        chunk(d, { hash: "near", axis: 0, tilt: 1 }),
      ]);

      const all = await index.search(vector(d, 0), { tenantId: "t1", k: 10 });
      expect(all.map((c) => c.chunkId)).toEqual([
        "zwroty.md#same",
        "zwroty.md#near",
        "zwroty.md#far",
      ]);
      expect(all[0]?.similarity).toBeCloseTo(1, 5);
      expect(all[1]?.similarity).toBeCloseTo(Math.SQRT1_2, 5);
      expect(all[2]?.similarity).toBeCloseTo(0, 5);

      const top = await index.search(vector(d, 0), { tenantId: "t1", k: 2 });
      expect(top.map((c) => c.chunkId)).toEqual(["zwroty.md#same", "zwroty.md#near"]);
    });

    it("returns the stored fields of a chunk", async () => {
      const index = await factory();
      await index.upsert([{ ...chunk(d, { hash: "a1" }), url: "https://example.com/zwroty" }]);
      await index.upsert([chunk(d, { sourceId: "dostawa.md", hash: "b1", axis: 1 })]);

      const [withUrl, withoutUrl] = await index.search(vector(d, 0), { tenantId: "t1", k: 2 });
      expect(withUrl).toMatchObject({
        chunkId: "zwroty.md#a1",
        sourceId: "zwroty.md",
        title: "Zwroty",
        url: "https://example.com/zwroty",
        text: "Fragment a1",
      });
      expect(withoutUrl?.chunkId).toBe("dostawa.md#b1");
      expect(withoutUrl?.url).toBeUndefined();
    });

    it("inserts the same chunk only once", async () => {
      const index = await factory();
      expect(await index.upsert([chunk(d, { hash: "a1" }), chunk(d, { hash: "a2" })])).toBe(2);
      expect(await index.upsert([chunk(d, { hash: "a1" })])).toBe(0);
      expect(await index.search(vector(d, 0), { tenantId: "t1", k: 10 })).toHaveLength(2);
    });

    it("lists the content hashes of one source", async () => {
      const index = await factory();
      await index.upsert([
        chunk(d, { hash: "a1" }),
        chunk(d, { hash: "a2" }),
        chunk(d, { sourceId: "dostawa.md", hash: "b1" }),
        chunk(d, { tenantId: "t2", hash: "c1" }),
      ]);

      expect(await index.existingHashes("t1", "zwroty.md")).toEqual(new Set(["a1", "a2"]));
      expect(await index.existingHashes("t1", "brak.md")).toEqual(new Set());
    });

    it("deleteStale removes only hashes missing from the keep list", async () => {
      const index = await factory();
      await index.upsert([
        chunk(d, { hash: "a1" }),
        chunk(d, { hash: "a2" }),
        chunk(d, { sourceId: "dostawa.md", hash: "b1" }),
        chunk(d, { tenantId: "t2", hash: "a2" }),
      ]);

      expect(await index.deleteStale("t1", "zwroty.md", ["a1"])).toBe(1);

      expect(await index.existingHashes("t1", "zwroty.md")).toEqual(new Set(["a1"]));
      expect(await index.existingHashes("t1", "dostawa.md")).toEqual(new Set(["b1"]));
      expect(await index.existingHashes("t2", "zwroty.md")).toEqual(new Set(["a2"]));
    });

    it("deleteMissingSources removes only unlisted sources of the tenant", async () => {
      const index = await factory();
      await index.upsert([
        chunk(d, { hash: "a1" }),
        chunk(d, { sourceId: "dostawa.md", hash: "b1" }),
        chunk(d, { sourceId: "dostawa.md", hash: "b2" }),
        chunk(d, { sourceId: "platnosci.md", hash: "c1" }),
        chunk(d, { tenantId: "t2", sourceId: "dostawa.md", hash: "b1" }),
      ]);

      expect(await index.deleteMissingSources("t1", ["zwroty.md"])).toBe(2);

      const left = await index.search(vector(d, 0), { tenantId: "t1", k: 10 });
      expect(left.map((c) => c.sourceId)).toEqual(["zwroty.md"]);
      expect(await index.existingHashes("t2", "dostawa.md")).toEqual(new Set(["b1"]));
      expect(await index.deleteMissingSources("t1", ["zwroty.md"])).toBe(0);
    });

    it("search of tenant t2 does not see chunks of t1", async () => {
      const index = await factory();
      await index.upsert([chunk(d, { tenantId: "t1", hash: "a1" })]);

      expect(await index.search(vector(d, 0), { tenantId: "t2", k: 10 })).toEqual([]);
    });
  });
}
