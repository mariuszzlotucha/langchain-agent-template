import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REPO_ROOT } from "../../support/import-graph.js";
import { testEnvSource } from "../../support/test-env.js";

/** `./src/studio.ts:supportAgent`: the file and the export the dev server loads. */
const GRAPH_SPEC = /^\.\/(src\/studio\.ts):([A-Za-z]+)$/;

describe("langgraph.json and src/studio.ts", () => {
  beforeAll(() => {
    // `src/studio.ts` reads `process.env` at import. Tracing off: no LangSmith client, no key.
    for (const [key, value] of Object.entries({ ...testEnvSource(), LANGSMITH_TRACING: "false" })) {
      vi.stubEnv(key, value);
    }
  });

  /** Listeners of the test worker before the import: the entry adds its own (`closeCoreOnSignal`). */
  const before = {
    SIGTERM: process.listeners("SIGTERM"),
    SIGINT: process.listeners("SIGINT"),
  };

  afterAll(() => {
    vi.unstubAllEnvs();
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      for (const listener of process.listeners(signal)) {
        if (!before[signal].includes(listener)) process.removeListener(signal, listener);
      }
    }
  });

  it("lists exactly support_agent and ticket_triage, each an exported graph without a checkpointer", async () => {
    const config = JSON.parse(readFileSync(join(REPO_ROOT, "langgraph.json"), "utf8")) as {
      graphs: Record<string, string>;
    };
    expect(Object.keys(config.graphs).sort()).toEqual(["support_agent", "ticket_triage"]);

    const entry: Record<string, unknown> = await import("../../../src/studio.js");

    for (const spec of Object.values(config.graphs)) {
      const [, file = "", exportName = ""] = GRAPH_SPEC.exec(spec) ?? [];
      expect(file, spec).toBe("src/studio.ts");
      expect(existsSync(join(REPO_ROOT, file)), spec).toBe(true);
      const graph = entry[exportName] as { builder?: unknown; checkpointer?: unknown } | undefined;
      // The dev server loads only a compiled graph: an object with `builder` (`load.utils.mjs`).
      expect(typeof graph?.builder, spec).toBe("object");
      expect(graph?.builder, spec).not.toBeNull();
      // The platform brings the checkpointer; the core builds none (`platformManagedPersistence`).
      expect(graph?.checkpointer, spec).toBeUndefined();
    }
    expect(config.graphs.support_agent).not.toBe(config.graphs.ticket_triage);
    // The entry closes its core when the dev CLI stops the process (`closeCoreOnSignal`).
    expect(process.listenerCount("SIGTERM")).toBe(before.SIGTERM.length + 1);
    expect(process.listenerCount("SIGINT")).toBe(before.SIGINT.length + 1);
  });
});
