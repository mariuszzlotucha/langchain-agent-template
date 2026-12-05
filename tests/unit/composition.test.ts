import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it } from "vitest";
import { createCore } from "../../src/composition.js";
import type { Tracing } from "../../src/observability/langsmith.js";
import { createLogger } from "../../src/observability/logger.js";
import { testEnv } from "../support/test-env.js";

describe("createCore", () => {
  it("close flushes tracing once", async () => {
    const events: string[] = [];
    const tracing: Tracing = {
      client: null,
      callbacks: [],
      flush: async () => void events.push("flush"),
    };
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => void events.push(JSON.parse(line).msg) },
    );
    const model = fakeModel();
    const core = await createCore(testEnv(), {
      logger,
      tracing,
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.tracing).toBe(tracing);

    await core.close();
    await core.close();

    expect(events).toEqual(["flush", "core closed"]);
  });

  it("builds tracing off by default, without callbacks", async () => {
    const model = fakeModel();
    const core = await createCore(testEnv({ LANGSMITH_TRACING: false }), {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: model, summary: model, fallback: null },
    });
    expect(core.tracing.client).toBeNull();
    expect(core.tracing.callbacks).toEqual([]);
    await core.close();
  });
});
