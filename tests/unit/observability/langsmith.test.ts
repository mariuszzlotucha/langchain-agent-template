import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
import { describe, expect, it } from "vitest";
import {
  anonymizeTraceValues,
  createTracing,
  traceClientOptions,
} from "../../../src/observability/langsmith.js";
import { testEnv } from "../../support/test-env.js";

/** Wraps `value` in `levels` objects: `{ nested: { nested: ... value } }`. */
function nest(value: unknown, levels: number): unknown {
  let result = value;
  for (let i = 0; i < levels; i++) result = { nested: result };
  return result;
}

describe("anonymizeTraceValues", () => {
  it("anonymizes nested trace values", () =>
    expect(anonymizeTraceValues({ input: { text: "a@b.pl" } })).toEqual({
      input: { text: "[EMAIL]" },
    }));

  it("anonymizes strings nested deeper than 10 levels", () => {
    const payload = (text: string) =>
      nest({ messages: [{ kwargs: { content: [{ type: "text", text }] } }] }, 12);
    expect(anonymizeTraceValues(payload("Pisz na a@b.pl"))).toEqual(payload("Pisz na [EMAIL]"));
  });
});

describe("traceClientOptions", () => {
  it("does not set hideInputs or hideOutputs when the flags are false", () => {
    const options = traceClientOptions(
      testEnv({
        LANGSMITH_API_KEY: "lsv2_test",
        LANGSMITH_HIDE_INPUTS: false,
        LANGSMITH_HIDE_OUTPUTS: false,
      }),
    );
    expect(options).not.toHaveProperty("hideInputs");
    expect(options).not.toHaveProperty("hideOutputs");
    expect(options.anonymizer).toBe(anonymizeTraceValues);
    expect(options.apiKey).toBe("lsv2_test");
  });

  it("sets hideInputs and hideOutputs to true when the flags are true", () => {
    const options = traceClientOptions(
      testEnv({
        LANGSMITH_API_KEY: "lsv2_test",
        LANGSMITH_HIDE_INPUTS: true,
        LANGSMITH_HIDE_OUTPUTS: true,
      }),
    );
    expect(options.hideInputs).toBe(true);
    expect(options.hideOutputs).toBe(true);
    expect(options.anonymizer).toBe(anonymizeTraceValues);
  });
});

describe("createTracing", () => {
  it("has no callbacks when tracing is off", async () => {
    const tracing = createTracing(testEnv({ LANGSMITH_TRACING: false }));
    expect(tracing.callbacks).toEqual([]);
    expect(tracing.client).toBeNull();
    await expect(tracing.flush()).resolves.toBeUndefined();
  });

  it("builds a LangChainTracer named langchain_tracer when tracing is on", async () => {
    const tracing = createTracing(
      testEnv({
        LANGSMITH_TRACING: true,
        LANGSMITH_API_KEY: "lsv2_test",
        LANGSMITH_PROJECT: "test-project",
      }),
    );
    expect(tracing.client).not.toBeNull();
    expect(tracing.callbacks).toHaveLength(1);
    const [tracer] = tracing.callbacks;
    expect(tracer).toBeInstanceOf(LangChainTracer);
    expect(tracer?.name).toBe("langchain_tracer");
    expect((tracer as LangChainTracer).projectName).toBe("test-project");
    expect((tracer as LangChainTracer).client).toBe(tracing.client);
    await expect(tracing.flush()).resolves.toBeUndefined();
  });
});
