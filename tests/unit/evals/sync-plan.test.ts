import { describe, expect, it } from "vitest";
import type { DatasetLine } from "../../../evals/dataset-schema.js";
import {
  planSync,
  selectRunExamples,
  toCreateRequests,
  toUpdateRequests,
} from "../../../evals/sync-plan.js";

const line = (id: string, message: string): DatasetLine => ({
  id,
  inputs: { message },
  outputs: { expectedTools: ["search_knowledge_base"], expectApproval: false, mustCiteSources: [] },
});

const remoteOf = (example: DatasetLine) => ({
  id: example.id,
  inputs: { ...example.inputs },
  // Another key order than the file: the comparison is structural.
  outputs: {
    mustCiteSources: example.outputs.mustCiteSources,
    expectApproval: example.outputs.expectApproval,
    expectedTools: example.outputs.expectedTools,
  },
});

const ID_A = "0b6e1b4e-8f7a-4c2d-9a51-2f3e4d5c6b7a";
const ID_B = "5d2c7f1a-3b4e-4a6d-8c9b-1e2f3a4b5c6d";
const ID_C = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

describe("planSync", () => {
  it("creates a line missing remotely", () => {
    const a = line(ID_A, "Ile mam dni na zwrot?");
    expect(planSync([a], [])).toEqual({ create: [a], update: [], remove: [] });
  });

  it("does nothing for an unchanged example, whatever the key order", () => {
    const a = line(ID_A, "Ile mam dni na zwrot?");
    expect(planSync([a], [remoteOf(a)])).toEqual({ create: [], update: [], remove: [] });
  });

  it("updates an example whose inputs or outputs changed", () => {
    const a = line(ID_A, "Ile mam dni na zwrot?");
    const b = line(ID_B, "Ile kosztuje dostawa?");
    const changedInputs = { ...remoteOf(a), inputs: { message: "Stara treść" } };
    const changedOutputs = {
      ...remoteOf(b),
      outputs: { ...remoteOf(b).outputs, expectApproval: true },
    };
    expect(planSync([a, b], [changedInputs, changedOutputs])).toEqual({
      create: [],
      update: [a, b],
      remove: [],
    });
  });

  it("removes a remote example missing from the file", () => {
    const a = line(ID_A, "Ile mam dni na zwrot?");
    const c = line(ID_C, "Usunięty przykład");
    expect(planSync([a], [remoteOf(a), remoteOf(c)])).toEqual({
      create: [],
      update: [],
      remove: [ID_C],
    });
  });
});

describe("planSync with an empty file", () => {
  it("refuses to sync instead of deleting every remote example", () => {
    const a = line(ID_A, "Ile mam dni na zwrot?");
    expect(() => planSync([], [remoteOf(a)])).toThrow(/no examples/);
  });
});

describe("sync requests", () => {
  const a = line(ID_A, "Ile mam dni na zwrot?");

  it("puts the reference in reference_outputs for createExamples", () => {
    expect(toCreateRequests([a], "ds-1")).toEqual([
      { id: ID_A, inputs: a.inputs, reference_outputs: a.outputs, dataset_id: "ds-1" },
    ]);
  });

  it("puts the reference in outputs for updateExamples", () => {
    expect(toUpdateRequests([a], "ds-1")).toEqual([
      { id: ID_A, inputs: a.inputs, outputs: a.outputs, dataset_id: "ds-1" },
    ]);
  });
});

describe("selectRunExamples", () => {
  const a = line(ID_A, "Ile mam dni na zwrot?");
  const b = line(ID_B, "Ile kosztuje dostawa?");

  it("takes the file's examples in file order and ignores extra remote ones", () => {
    const extra = remoteOf(line(ID_C, "Przykład innego PR"));
    const { examples, problems } = selectRunExamples([b, a], [remoteOf(a), extra, remoteOf(b)]);
    expect(examples.map((example) => example.id)).toEqual([ID_B, ID_A]);
    expect(problems).toEqual([]);
  });

  it("reports an example missing remotely or changed by another sync", () => {
    const changed = { ...remoteOf(b), inputs: { message: "Inna treść" } };
    const { problems } = selectRunExamples([a, b], [changed]);
    expect(problems).toEqual([`${ID_A}: missing in the dataset`, `${ID_B}: differs from the file`]);
  });
});
