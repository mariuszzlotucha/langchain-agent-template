import { describe, expect, it } from "vitest";
import { buildTriageRunConfig } from "../../../src/graphs/ticket-triage/run-config.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";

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
      }),
    ).toEqual({
      configurable: { thread_id: "triage:t1:T-1001" },
      recursionLimit: 25,
      signal,
      callbacks,
      runName: "ticket-triage",
      tags: ["graph:triage", "tenant:t1"],
      metadata: { tenantId: "t1", ticketId: "T-1001", requestId: "req_12345678" },
    });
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
      }),
    ).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
});
