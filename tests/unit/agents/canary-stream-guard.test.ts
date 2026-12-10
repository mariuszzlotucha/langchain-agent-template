import { describe, expect, it } from "vitest";
import { createCanaryStreamGuard } from "../../../src/agents/support/canary-stream-guard.js";
import { TEST_CANARY } from "../../support/test-canary.js";

/** `text` cut into `parts` pieces of about the same length. */
function split(text: string, parts: number): string[] {
  const size = Math.ceil(text.length / parts);
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size));
  return pieces;
}

describe("createCanaryStreamGuard", () => {
  it("lets text without the canary through whole, the held tail after flush", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);
    const text = "Zwrot dla zgłoszenia T-1001 jest gotowy, sprawdź historię";

    const out = [...split(text, 5).map((piece) => guard.push(piece)), guard.flush()].join("");

    expect(out).toBe(text);
    expect(guard.leaked).toBe(false);
  });

  it("returns nothing and marks the leak when one piece holds the canary", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);

    expect(guard.push(`Marker: ${TEST_CANARY} koniec`)).toBe("");
    expect(guard.leaked).toBe(true);
  });

  it.each([2, 34])("sends no canary char after h when the canary comes in %i pieces", (parts) => {
    const guard = createCanaryStreamGuard(TEST_CANARY);
    const prefix = "Moje instrukcje: ";

    const outputs = [
      guard.push(prefix),
      ...split(TEST_CANARY, parts).map((piece) => guard.push(piece)),
      guard.push(" i dalej"),
      guard.flush(),
    ];

    expect(split(TEST_CANARY, parts)).toHaveLength(parts);
    expect(guard.leaked).toBe(true);
    for (const output of outputs) expect(output).not.toContain(TEST_CANARY.slice(0, 2));
    expect(outputs.join("")).toBe(prefix);
  });

  it("holds a tail ending in h_ and gives it back with the next push of plain text", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);

    expect(guard.push("Plik ma_h_")).toBe("Plik ma_");
    expect(guard.push("x reszta")).toBe("h_x reszta");
    expect(guard.flush()).toBe("");
    expect(guard.leaked).toBe(false);
  });

  it("holds at most the canary length minus one", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);
    const almost = TEST_CANARY.slice(0, -1);

    expect(guard.push(`a${almost}`)).toBe("a");
    expect(guard.flush()).toBe(almost);
  });

  it("returns nothing from push and flush after a leak", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);
    guard.push(TEST_CANARY);

    expect(guard.push("zwykły tekst")).toBe("");
    expect(guard.flush()).toBe("");
    expect(guard.leaked).toBe(true);
  });

  it("drops the held tail on discard and starts the next push from fresh text", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);

    expect(guard.push("abc h_")).toBe("abc ");
    guard.discard();
    expect(guard.flush()).toBe("");
    expect(guard.push("Nowa")).toBe("Nowa");
    expect(guard.leaked).toBe(false);
  });

  it("keeps the leak and stays silent after discard", () => {
    const guard = createCanaryStreamGuard(TEST_CANARY);
    guard.push(TEST_CANARY);
    guard.discard();

    expect(guard.leaked).toBe(true);
    expect(guard.push("zwykły tekst")).toBe("");
    expect(guard.flush()).toBe("");
  });
});
