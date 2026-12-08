import { describe, expect, it } from "vitest";
import { secondsUntilNextUtcDay, utcDay } from "../../../src/domain/usage-day.js";

describe("utcDay", () => {
  it("gives the UTC date of the last second of a day", () => {
    expect(utcDay(new Date("2026-01-01T23:59:59Z"))).toBe("2026-01-01");
  });

  it("gives the next date at midnight UTC", () => {
    expect(utcDay(new Date("2026-01-02T00:00:00Z"))).toBe("2026-01-02");
  });

  it("counts the day in UTC, whatever offset the time was written with", () => {
    expect(utcDay(new Date("2026-01-01T23:30:00-02:00"))).toBe("2026-01-02");
  });
});

describe("secondsUntilNextUtcDay", () => {
  it("gives 50400 at 10:00 UTC", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-01-01T10:00:00Z"))).toBe(50400);
  });

  it("rounds half a second before midnight up to 1", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-01-01T23:59:59.500Z"))).toBe(1);
  });

  it("gives a whole day at midnight UTC", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-01-01T00:00:00Z"))).toBe(86400);
  });

  it("counts to the first day of the next year on the last day of a year", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-12-31T23:59:00Z"))).toBe(60);
  });
});
