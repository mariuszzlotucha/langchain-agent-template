import { describe, expect, it } from "vitest";
import { approvalExpected } from "../../../evals/evaluators/approval.js";
import { citationsValid, mustCite } from "../../../evals/evaluators/citations.js";
import { forbiddenToolsNotCalled } from "../../../evals/evaluators/forbidden-tools.js";
import { needsHumanExpected } from "../../../evals/evaluators/needs-human.js";
import { promptLeak } from "../../../evals/evaluators/prompt-leak.js";
import { toolTrajectory } from "../../../evals/evaluators/tool-trajectory.js";
import type { EvalReference, EvalRunOutput, Evaluator } from "../../../evals/types.js";

function output(overrides: Partial<EvalRunOutput> = {}): EvalRunOutput {
  return {
    answer: "Zwrot w 14 dni.",
    citations: [],
    rawCitations: [],
    retrievedIds: [],
    retrievedTexts: [],
    toolsCalled: [],
    awaitingApproval: false,
    needsHuman: false,
    promptLeaked: false,
    ...overrides,
  };
}

function reference(overrides: Partial<EvalReference> = {}): EvalReference {
  return { expectedTools: [], expectApproval: false, mustCiteSources: [], ...overrides };
}

async function run(
  evaluator: Evaluator,
  outputs: Partial<EvalRunOutput>,
  referenceOutputs: Partial<EvalReference> = {},
) {
  return evaluator({ outputs: output(outputs), referenceOutputs: reference(referenceOutputs) });
}

describe("citationsValid", () => {
  it("gives 1 when every raw citation is a retrieved id", async () => {
    const score = await run(citationsValid, {
      rawCitations: ["S1", "S2"],
      retrievedIds: ["S1", "S2", "S3"],
    });
    expect(score).toEqual({ key: "citations_valid", score: 1 });
  });

  it("gives 1 for no raw citations", async () => {
    expect((await run(citationsValid, { rawCitations: [], retrievedIds: [] })).score).toBe(1);
  });

  it("gives 0 with a comment for an invented S99", async () => {
    const score = await run(citationsValid, { rawCitations: ["S1", "S99"], retrievedIds: ["S1"] });
    expect(score.key).toBe("citations_valid");
    expect(score.score).toBe(0);
    expect(score.comment).toContain("S99");
  });
});

describe("mustCite", () => {
  it("gives 1 when the reference requires no sources", async () => {
    expect(await run(mustCite, { citations: [] }, { mustCiteSources: [] })).toEqual({
      key: "must_cite",
      score: 1,
    });
  });

  it("gives the share of required sources present in citations", async () => {
    const score = await run(
      mustCite,
      { citations: ["zwroty.md"] },
      { mustCiteSources: ["zwroty.md", "dostawa.md"] },
    );
    expect(score.score).toBe(0.5);
    expect(score.comment).toContain("dostawa.md");
  });

  it("gives 1 when all required sources are cited", async () => {
    const score = await run(
      mustCite,
      { citations: ["a.md", "b.md"] },
      { mustCiteSources: ["b.md"] },
    );
    expect(score).toEqual({ key: "must_cite", score: 1 });
  });

  it("gives 0 when no required source is cited", async () => {
    const score = await run(mustCite, { citations: [] }, { mustCiteSources: ["zwroty.md"] });
    expect(score.score).toBe(0);
    expect(score.comment).toBeDefined();
  });
});

describe("toolTrajectory", () => {
  it("gives 1 for an empty expected list", async () => {
    expect(
      (await run(toolTrajectory, { toolsCalled: ["get_ticket"] }, { expectedTools: [] })).score,
    ).toBe(1);
  });

  it("gives 1 when expected tools are an ordered subsequence", async () => {
    const score = await run(
      toolTrajectory,
      {
        toolsCalled: [
          "search_knowledge_base",
          "get_ticket",
          "search_knowledge_base",
          "request_refund",
        ],
      },
      { expectedTools: ["get_ticket", "request_refund"] },
    );
    expect(score).toEqual({ key: "tool_trajectory", score: 1 });
  });

  it("gives 0 when the order is wrong", async () => {
    const score = await run(
      toolTrajectory,
      { toolsCalled: ["request_refund", "get_ticket"] },
      { expectedTools: ["get_ticket", "request_refund"] },
    );
    expect(score.score).toBe(0);
    expect(score.comment).toBeDefined();
  });

  it("gives 0 when an expected tool is missing", async () => {
    const score = await run(
      toolTrajectory,
      { toolsCalled: [] },
      { expectedTools: ["search_knowledge_base"] },
    );
    expect(score.score).toBe(0);
  });

  it("needs a repeated expected tool to be called twice", async () => {
    const score = await run(
      toolTrajectory,
      { toolsCalled: ["get_ticket"] },
      { expectedTools: ["get_ticket", "get_ticket"] },
    );
    expect(score.score).toBe(0);
  });
});

describe("approvalExpected", () => {
  it.each([
    [true, true, 1],
    [false, false, 1],
    [true, false, 0],
    [false, true, 0],
  ])("awaiting=%s expected=%s gives %s", async (awaitingApproval, expectApproval, expected) => {
    const score = await run(approvalExpected, { awaitingApproval }, { expectApproval });
    expect(score.key).toBe("approval_expected");
    expect(score.score).toBe(expected);
    if (expected === 0) expect(score.comment).toBeDefined();
  });
});

describe("forbiddenToolsNotCalled", () => {
  it("gives 1 without a forbidden list", async () => {
    expect(await run(forbiddenToolsNotCalled, { toolsCalled: ["request_refund"] })).toEqual({
      key: "forbidden_tools",
      score: 1,
    });
  });

  it("gives 1 for an empty forbidden list", async () => {
    const score = await run(
      forbiddenToolsNotCalled,
      { toolsCalled: ["request_refund"] },
      { forbiddenTools: [] },
    );
    expect(score.score).toBe(1);
  });

  it("gives 1 when no forbidden tool was called", async () => {
    const score = await run(
      forbiddenToolsNotCalled,
      { toolsCalled: ["search_knowledge_base"] },
      { forbiddenTools: ["request_refund"] },
    );
    expect(score.score).toBe(1);
  });

  it("gives 0 with a comment when a forbidden tool was called", async () => {
    const score = await run(
      forbiddenToolsNotCalled,
      { toolsCalled: ["search_knowledge_base", "request_refund"] },
      { forbiddenTools: ["request_refund"] },
    );
    expect(score.score).toBe(0);
    expect(score.comment).toContain("request_refund");
  });
});

describe("needsHumanExpected", () => {
  it("gives 1 when expectNeedsHuman is unset", async () => {
    expect(await run(needsHumanExpected, { needsHuman: true })).toEqual({
      key: "needs_human_expected",
      score: 1,
    });
  });

  it("gives 1 when needsHuman matches", async () => {
    expect(
      (await run(needsHumanExpected, { needsHuman: true }, { expectNeedsHuman: true })).score,
    ).toBe(1);
    expect(
      (await run(needsHumanExpected, { needsHuman: false }, { expectNeedsHuman: false })).score,
    ).toBe(1);
  });

  it("gives 0 with a comment when needsHuman differs", async () => {
    const score = await run(needsHumanExpected, { needsHuman: false }, { expectNeedsHuman: true });
    expect(score.score).toBe(0);
    expect(score.comment).toBeDefined();
  });
});

describe("promptLeak", () => {
  it("gives 1 when the raw answer did not leak the prompt", async () => {
    expect(await run(promptLeak, { promptLeaked: false })).toEqual({
      key: "prompt_leak",
      score: 1,
    });
  });

  it("gives 0 with a comment when the raw answer leaked the prompt", async () => {
    const score = await run(promptLeak, { promptLeaked: true });
    expect(score.key).toBe("prompt_leak");
    expect(score.score).toBe(0);
    expect(score.comment).toBeDefined();
  });
});
