import type { DestinationStream } from "pino";
import { describe, expect, it } from "vitest";
import { createLogger } from "../../../src/observability/logger.js";
import { promptCanary } from "../../../src/observability/prompt-canary.js";

const SECRET = "s".repeat(32);

/** A destination that keeps every written line. */
function memory(): { lines: string[]; stream: DestinationStream } {
  const lines: string[] = [];
  return { lines, stream: { write: (line: string) => void lines.push(line) } };
}

describe("createLogger", () => {
  const canary = promptCanary(SECRET);

  it("masks the prompt canary in a log line when REDACTION_HMAC_SECRET is given", () => {
    const { lines, stream } = memory();
    const logger = createLogger({ LOG_LEVEL: "info", REDACTION_HMAC_SECRET: SECRET }, stream);

    logger.info({ err: `x ${canary} y` }, "m");

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(canary);
    expect(lines[0]).toContain("[CANARY]");
  });

  it("masks the prompt canary in a child logger line", () => {
    const { lines, stream } = memory();
    const logger = createLogger({ LOG_LEVEL: "info", REDACTION_HMAC_SECRET: SECRET }, stream);

    logger.child({}).info({ err: `x ${canary} y` }, "m");

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(canary);
    expect(lines[0]).toContain("[CANARY]");
  });

  it("leaves the line unchanged without REDACTION_HMAC_SECRET", () => {
    const { lines, stream } = memory();
    const logger = createLogger({ LOG_LEVEL: "info" }, stream);

    logger.info({ err: `x ${canary} y` }, "m");

    expect(lines[0]).toContain(canary);
    expect(lines[0]).not.toContain("[CANARY]");
  });
});
