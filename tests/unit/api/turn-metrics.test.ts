import { describe, expect, it } from "vitest";
import type { FinalAnswer } from "../../../src/agents/support/finalize.js";
import { supportAnswerEvents } from "../../../src/api/common/metrics/turn-metrics.js";

const answer = (warnings: FinalAnswer["warnings"] = []): FinalAnswer => ({
  answer: "Odpowiedź",
  citations: [],
  needsHuman: false,
  warnings,
});

const leaks = (events: ReturnType<typeof supportAnswerEvents>) =>
  events.filter((event) => event.type === "prompt_leak");

describe("supportAnswerEvents", () => {
  it("records structured_output and answer, without prompt_leak when nothing leaked", () => {
    expect(supportAnswerEvents(answer(), "valid_first_try")).toEqual([
      { type: "structured_output", agent: "support", outcome: "valid_first_try" },
      { type: "answer", agent: "support", needsHuman: false },
    ]);
    expect(
      leaks(supportAnswerEvents(answer(), "valid_first_try", { streamLeaked: false })),
    ).toEqual([]);
  });

  it("records one prompt_leak for a leak in the stream only", () => {
    expect(leaks(supportAnswerEvents(answer(), "valid_first_try", { streamLeaked: true }))).toEqual(
      [{ type: "prompt_leak", agent: "support" }],
    );
  });

  it("records one prompt_leak for PROMPT_LEAK in the warnings only", () => {
    expect(leaks(supportAnswerEvents(answer(["PROMPT_LEAK"]), "valid_first_try"))).toEqual([
      { type: "prompt_leak", agent: "support" },
    ]);
  });

  it("records one prompt_leak, not two, for a leak in the stream and in the answer", () => {
    expect(
      leaks(
        supportAnswerEvents(answer(["PROMPT_LEAK"]), "valid_first_try", { streamLeaked: true }),
      ),
    ).toEqual([{ type: "prompt_leak", agent: "support" }]);
  });
});
