import { describe, expect, it } from "vitest";
import { ActiveRuns } from "../../../src/api/common/active-runs.js";
import { toAppError } from "../../../src/errors/app-error.js";

describe("ActiveRuns", () => {
  it("aborts every registered run with an AbortError reason", () => {
    const runs = new ActiveRuns();
    const a = new AbortController();
    const b = new AbortController();
    runs.register(a);
    runs.register(b);
    expect(runs.size).toBe(2);
    runs.abortAll("shutdown");
    for (const controller of [a, b]) {
      expect(controller.signal.aborted).toBe(true);
      expect((controller.signal.reason as Error).name).toBe("AbortError");
      expect((controller.signal.reason as Error).message).toBe("shutdown");
      expect(toAppError(controller.signal.reason).code).toBe("RUN_ABORTED");
    }
  });

  it("does not abort an unregistered run", () => {
    const runs = new ActiveRuns();
    const kept = new AbortController();
    const removed = new AbortController();
    runs.register(kept);
    const unregister = runs.register(removed);
    unregister();
    expect(runs.size).toBe(1);
    runs.abortAll("shutdown");
    expect(kept.signal.aborted).toBe(true);
    expect(removed.signal.aborted).toBe(false);
  });

  it("aborts a run registered after abortAll", () => {
    const runs = new ActiveRuns();
    runs.abortAll("shutdown");
    const late = new AbortController();
    const unregister = runs.register(late);
    expect(late.signal.aborted).toBe(true);
    expect((late.signal.reason as Error).name).toBe("AbortError");
    expect((late.signal.reason as Error).message).toBe("shutdown");
    unregister();
    expect(runs.size).toBe(0);
  });
});
