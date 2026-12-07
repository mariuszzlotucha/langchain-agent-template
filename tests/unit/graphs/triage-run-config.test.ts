import { describe, expect, it } from "vitest";
import { buildTriageRunConfig } from "../../../src/graphs/ticket-triage/run-config.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";

const VERSIONS = {
  model: "openai:gpt-4.1-mini",
  prompt: "triage_classify@1,triage_draft@1,multi_query@1",
  index: "v1",
};

describe("buildTriageRunConfig", () => {
  it("builds triage run config", () => {
    const signal = new AbortController().signal;
    const callbacks = [new RecordingCallbackHandler()];
    expect(
      buildTriageRunConfig({
        tenantId: "t1",
        ticketId: "T-1001",
        requestId: "req_12345678",
        signal,
        callbacks,
        recursionLimit: 25,
        versions: VERSIONS,
      }),
    ).toEqual({
      configurable: { thread_id: "triage:t1:T-1001" },
      recursionLimit: 25,
      signal,
      callbacks,
      runName: "ticket-triage",
      tags: ["graph:triage", "tenant:t1", "prompt:triage_classify@1,triage_draft@1,multi_query@1"],
      metadata: {
        tenantId: "t1",
        ticketId: "T-1001",
        requestId: "req_12345678",
        model: "openai:gpt-4.1-mini",
        promptVersion: "triage_classify@1,triage_draft@1,multi_query@1",
        indexVersion: "v1",
      },
    });
  });

  it("takes model, promptVersion and indexVersion from the given versions", () => {
    const config = buildTriageRunConfig({
      tenantId: "t1",
      ticketId: "T-1001",
      requestId: "req_12345678",
      signal: new AbortController().signal,
      callbacks: [],
      recursionLimit: 25,
      versions: {
        model: "anthropic:claude-sonnet-4-5",
        prompt: "triage_classify@2,triage_draft@1,multi_query@3",
        index: "v2",
      },
    });
    expect(config.metadata).toMatchObject({
      model: "anthropic:claude-sonnet-4-5",
      promptVersion: "triage_classify@2,triage_draft@1,multi_query@3",
      indexVersion: "v2",
    });
    expect(config.tags).toContain("prompt:triage_classify@2,triage_draft@1,multi_query@3");
  });

  it("rejects a ticketId that is not one id segment", () => {
    expect(() =>
      buildTriageRunConfig({
        tenantId: "t1",
        ticketId: "T:1",
        requestId: "req_12345678",
        signal: new AbortController().signal,
        callbacks: [],
        recursionLimit: 25,
        versions: VERSIONS,
      }),
    ).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
});
