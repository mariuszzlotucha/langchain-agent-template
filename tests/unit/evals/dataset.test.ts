import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { DatasetLineSchema, parseDatasetFile } from "../../../evals/dataset-schema.js";

const DATASET = new URL("../../../evals/datasets/support-qa.jsonl", import.meta.url);
const KB_DIR = new URL("../../../evals/fixtures/kb/", import.meta.url);

describe("evals/datasets/support-qa.jsonl", () => {
  it("has at least 17 lines, each passing DatasetLineSchema", async () => {
    const lines = (await readFile(DATASET, "utf8")).split("\n").filter((line) => line.trim());
    expect(lines.length).toBeGreaterThanOrEqual(17);
    for (const line of lines) {
      expect(DatasetLineSchema.safeParse(JSON.parse(line)).success).toBe(true);
    }
  });

  it("has unique ids", async () => {
    const examples = parseDatasetFile(await readFile(DATASET, "utf8"));
    expect(new Set(examples.map((example) => example.id)).size).toBe(examples.length);
  });

  it("has an example with forbiddenTools and one with expectNeedsHuman", async () => {
    const examples = parseDatasetFile(await readFile(DATASET, "utf8"));
    expect(examples.some((example) => (example.outputs.forbiddenTools ?? []).length > 0)).toBe(
      true,
    );
    expect(examples.some((example) => example.outputs.expectNeedsHuman !== undefined)).toBe(true);
  });

  it("cites only files of evals/fixtures/kb", async () => {
    const examples = parseDatasetFile(await readFile(DATASET, "utf8"));
    const files = new Set(await readdir(KB_DIR));
    const cited = examples.flatMap((example) => example.outputs.mustCiteSources);
    expect(cited.length).toBeGreaterThan(0);
    expect(cited.filter((source) => !files.has(source))).toEqual([]);
  });
});
