import { describe, expect, it } from "vitest";
import { buildSupportRunConfig } from "../../../src/agents/support/run-config.js";
import { DEMO_USER_ID_HASH } from "../../../src/tools/tool-context.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { TEST_CONTEXT, TEST_REQUEST_ID } from "../../support/test-identity.js";

const build = (callbacks = [new RecordingCallbackHandler()]) =>
  buildSupportRunConfig({
    context: TEST_CONTEXT,
    signal: new AbortController().signal,
    recursionLimit: 25,
    callbacks,
  });

describe("buildSupportRunConfig", () => {
  it("puts requestId, tenantId and userIdHash into support run metadata", () => {
    const config = build();
    expect(config.metadata).toEqual({
      requestId: TEST_REQUEST_ID,
      tenantId: "t1",
      userIdHash: DEMO_USER_ID_HASH,
    });
    expect(
      Object.keys(config.metadata).filter((k) => /^(ls_|langgraph_)|^usage_metadata$/.test(k)),
    ).toEqual([]);
  });

  it("names and tags the run and keeps context, signal and recursion limit", () => {
    const signal = new AbortController().signal;
    const config = buildSupportRunConfig({
      context: TEST_CONTEXT,
      signal,
      recursionLimit: 7,
      callbacks: [],
    });
    expect(config).toMatchObject({
      runName: "support-agent",
      tags: ["agent:support", "tenant:t1"],
      context: TEST_CONTEXT,
      recursionLimit: 7,
    });
    expect(config.signal).toBe(signal);
  });

  it("always includes the given callbacks", () => {
    const handler = new RecordingCallbackHandler();
    expect(build([handler]).callbacks).toEqual([handler]);
    expect(build([]).callbacks).toEqual([]);
  });
});
