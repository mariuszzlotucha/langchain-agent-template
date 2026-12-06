import { describe, expect, it } from "vitest";
import { DATASET_NAME, parseDatasetFile } from "../../../evals/dataset-schema.js";

const LINE_A = {
  id: "0b6e1b4e-8f7a-4c2d-9a51-2f3e4d5c6b7a",
  inputs: { message: "Ile mam dni na zwrot?" },
  outputs: {
    expectedTools: ["search_knowledge_base"],
    expectApproval: false,
    mustCiteSources: ["zwroty.md"],
  },
};
const LINE_B = {
  id: "5d2c7f1a-3b4e-4a6d-8c9b-1e2f3a4b5c6d",
  inputs: { message: "Jaki jest dziś kurs bitcoina?" },
  outputs: {
    expectedTools: [],
    expectApproval: false,
    mustCiteSources: [],
    expectNeedsHuman: true,
  },
};

describe("parseDatasetFile", () => {
  it("exports the dataset name", () => {
    expect(DATASET_NAME).toBe("support-qa");
  });

  it("parses lines and skips blank ones", () => {
    const text = `${JSON.stringify(LINE_A)}\n\n   \n${JSON.stringify(LINE_B)}\n`;
    expect(parseDatasetFile(text)).toEqual([LINE_A, LINE_B]);
  });

  it("throws with the line number for a line that fails the schema", () => {
    const bad = { ...LINE_B, id: "not-a-uuid" };
    const text = `${JSON.stringify(LINE_A)}\n\n${JSON.stringify(bad)}\n`;
    expect(() => parseDatasetFile(text)).toThrow(/line 3/);
  });

  it("throws with the line number for invalid JSON", () => {
    expect(() => parseDatasetFile(`${JSON.stringify(LINE_A)}\n{"id":`)).toThrow(/line 2/);
  });

  it("rejects an extra top-level field", () => {
    expect(() => parseDatasetFile(JSON.stringify({ ...LINE_A, extra: 1 }))).toThrow(/line 1/);
  });

  it("rejects an extra field in outputs", () => {
    const line = { ...LINE_A, outputs: { ...LINE_A.outputs, expectedTool: ["x"] } };
    expect(() => parseDatasetFile(JSON.stringify(line))).toThrow(/line 1/);
  });

  it("rejects an empty message", () => {
    const line = { ...LINE_A, inputs: { message: "" } };
    expect(() => parseDatasetFile(JSON.stringify(line))).toThrow(/line 1/);
  });
});
