import { describe, expect, it } from "vitest";
import { buildSupportRunConfig } from "../../../src/agents/support/run-config.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { TEST_CONTEXT, TEST_IDENTITY, TEST_REQUEST_ID } from "../../support/test-identity.js";

const VERSIONS = { model: "openai:gpt-4.1-mini", prompt: "support@1,multi_query@1", index: "v1" };

const build = (callbacks = [new RecordingCallbackHandler()]) =>
  buildSupportRunConfig({
    context: TEST_CONTEXT,
    signal: new AbortController().signal,
    recursionLimit: 25,
    callbacks,
    versions: VERSIONS,
  });

describe("buildSupportRunConfig", () => {
  it("puts requestId, tenantId, userIdHash and the run versions into support run metadata", () => {
    const config = build();
    expect(config.metadata).toEqual({
      requestId: TEST_REQUEST_ID,
      tenantId: "t1",
      userIdHash: TEST_IDENTITY.userIdHash,
      model: "openai:gpt-4.1-mini",
      promptVersion: "support@1,multi_query@1",
      indexVersion: "v1",
    });
    expect(
      Object.keys(config.metadata).filter((k) => /^(ls_|langgraph_)|^usage_metadata$/.test(k)),
    ).toEqual([]);
  });

  it("takes model, promptVersion and indexVersion from the given versions", () => {
    const config = buildSupportRunConfig({
      context: TEST_CONTEXT,
      signal: new AbortController().signal,
      recursionLimit: 25,
      callbacks: [],
      versions: {
        model: "anthropic:claude-sonnet-4-5",
        prompt: "support@2,multi_query@3",
        index: "v2",
      },
    });
    expect(config.metadata).toMatchObject({
      model: "anthropic:claude-sonnet-4-5",
      promptVersion: "support@2,multi_query@3",
      indexVersion: "v2",
    });
    expect(config.tags).toContain("prompt:support@2,multi_query@3");
  });

  it("names and tags the run and keeps context, signal and recursion limit", () => {
    const signal = new AbortController().signal;
    const config = buildSupportRunConfig({
      context: TEST_CONTEXT,
      signal,
      recursionLimit: 7,
      callbacks: [],
      versions: VERSIONS,
    });
    expect(config).toMatchObject({
      runName: "support-agent",
      tags: ["agent:support", "tenant:t1", "prompt:support@1,multi_query@1"],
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

  it("puts threadId into configurable.thread_id only, not into tags or metadata", () => {
    const config = buildSupportRunConfig({
      context: TEST_CONTEXT,
      signal: new AbortController().signal,
      recursionLimit: 25,
      callbacks: [],
      threadId: "conv:t1:h:c1",
      versions: VERSIONS,
    });
    expect(config.configurable).toEqual({ thread_id: "conv:t1:h:c1" });
    expect(config.tags.join(" ")).not.toContain("conv:t1:h:c1");
    expect(JSON.stringify(config.metadata)).not.toContain("conv:t1:h:c1");
  });

  it("has no configurable key without threadId", () => {
    expect(build()).not.toHaveProperty("configurable");
  });
});
