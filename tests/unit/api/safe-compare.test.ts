import { describe, expect, it } from "vitest";
import { timingSafeEqualText } from "../../../src/api/common/auth/safe-compare.js";

describe("timingSafeEqualText", () => {
  it("is true for equal values", () => {
    expect(timingSafeEqualText("a".repeat(32), "a".repeat(32))).toBe(true);
  });

  it("is false for different values of the same length", () => {
    expect(timingSafeEqualText("a".repeat(32), "b".repeat(32))).toBe(false);
  });

  it("is false for values of different length, without throwing", () => {
    expect(timingSafeEqualText("a".repeat(32), "a".repeat(33))).toBe(false);
    expect(timingSafeEqualText("", "a")).toBe(false);
  });
});
