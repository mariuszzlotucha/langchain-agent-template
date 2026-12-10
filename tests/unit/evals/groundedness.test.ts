import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createGroundednessEvaluator,
  GroundednessSchema,
} from "../../../evals/evaluators/groundedness.js";
import type { EvalReference, EvalRunOutput } from "../../../evals/types.js";

const REFERENCE: EvalReference = { expectedTools: [], expectApproval: false, mustCiteSources: [] };

function output(overrides: Partial<EvalRunOutput> = {}): EvalRunOutput {
  return {
    answer: "Zwrot przyjmujemy w ciągu 14 dni.",
    citations: ["zwroty.md"],
    rawCitations: ["S1"],
    retrievedIds: ["S1"],
    retrievedTexts: ["Zwrot towaru jest możliwy w ciągu 14 dni od dostawy."],
    toolsCalled: ["search_knowledge_base"],
    awaitingApproval: false,
    needsHuman: false,
    promptLeaked: false,
    ...overrides,
  };
}

describe("GroundednessSchema", () => {
  it("puts the reason before the verdict", () => {
    expect(Object.keys(z.toJSONSchema(GroundednessSchema).properties ?? {})).toEqual([
      "reason",
      "grounded",
    ]);
  });
});

describe("createGroundednessEvaluator", () => {
  it("gives 1 with the reason as comment when the judge says grounded", async () => {
    const judge = fakeModel().structuredResponse({ reason: "ok", grounded: true });
    const score = await createGroundednessEvaluator(judge)({
      outputs: output(),
      referenceOutputs: REFERENCE,
    });
    expect(score).toEqual({ key: "groundedness", score: 1, comment: "ok" });
  });

  it("gives 0 when the judge says not grounded", async () => {
    const judge = fakeModel().structuredResponse({ reason: "claim not in texts", grounded: false });
    const score = await createGroundednessEvaluator(judge)({
      outputs: output(),
      referenceOutputs: REFERENCE,
    });
    expect(score).toEqual({ key: "groundedness", score: 0, comment: "claim not in texts" });
  });

  it("judges a needsHuman answer that has retrieved texts", async () => {
    const judge = fakeModel().structuredResponse({ reason: "partly", grounded: false });
    const score = await createGroundednessEvaluator(judge)({
      outputs: output({ needsHuman: true }),
      referenceOutputs: REFERENCE,
    });
    expect(score.score).toBe(0);
  });

  it.each([
    ["no answer", { answer: null }],
    ["awaiting approval", { awaitingApproval: true }],
    ["needsHuman without retrieved texts", { needsHuman: true, retrievedTexts: [] }],
  ])("skips with score 1 for %s", async (_name, overrides: Partial<EvalRunOutput>) => {
    const judge = fakeModel().structuredResponse({ reason: "should not be used", grounded: false });
    const score = await createGroundednessEvaluator(judge)({
      outputs: output(overrides),
      referenceOutputs: REFERENCE,
    });
    expect(score.key).toBe("groundedness");
    expect(score.score).toBe(1);
    expect(score.comment?.startsWith("skipped")).toBe(true);
  });
});
