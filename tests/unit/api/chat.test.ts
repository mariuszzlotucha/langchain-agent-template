import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../support/http-app.js";

const MAX_INPUT_CHARS = 200;

type ErrorBody = { error: { code: string; message: string; requestId: string } };

const withUsage = (content: string) =>
  new AIMessage<StandardMessageStructure>({
    content,
    usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
  });

/** Error shaped like the provider SDKs': only `name` and `status` matter to `toAppError`. */
const providerError = (fields: { name?: string; status?: number }) =>
  Object.assign(new Error("provider failed"), fields);

describe("POST /v1/chat", () => {
  let app: TestApp;
  let model: FakeBuiltModel;

  const post = (body: unknown) =>
    fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    model = fakeModel();
    app = await startTestApp({
      env: { MAX_INPUT_CHARS: String(MAX_INPUT_CHARS) },
      core: { models: { utility: model } },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("answers 200 with the model reply and an x-request-id header", async () => {
    model.respond(withUsage("Hej"));
    const res = await post({ message: "Cześć" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "Hej" });
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it.each([
    ["a blank message", { message: "   " }],
    ["a message one character over MAX_INPUT_CHARS", { message: "a".repeat(MAX_INPUT_CHARS + 1) }],
    ["a missing message", {}],
  ])("rejects %s with 400 VALIDATION_FAILED without calling the model", async (_, body) => {
    const before = model.callCount;
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
    expect(model.callCount).toBe(before);
  });

  it("accepts a message of exactly MAX_INPUT_CHARS", async () => {
    model.respond(withUsage("ok"));
    const res = await post({ message: "a".repeat(MAX_INPUT_CHARS) });
    expect(res.status).toBe(200);
  });

  it("maps a provider timeout to 504 RUN_TIMEOUT with the requestId", async () => {
    model.respond(providerError({ name: "APIConnectionTimeoutError" }));
    const res = await post({ message: "Cześć" });
    expect(res.status).toBe(504);
    const body = (await res.json()) as ErrorBody;
    expect(body.error.code).toBe("RUN_TIMEOUT");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("maps a provider 429 to 503 UPSTREAM_UNAVAILABLE", async () => {
    model.respond(providerError({ status: 429 }));
    const res = await post({ message: "Cześć" });
    expect(res.status).toBe(503);
    expect(((await res.json()) as ErrorBody).error.code).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("answers 200 and counts a reply without usage_metadata", async () => {
    const before = app.core.usage.missingUsageTotal;
    model.respond(new AIMessage("Bez usage"));
    const res = await post({ message: "Cześć" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "Bez usage" });
    expect(app.core.usage.missingUsageTotal).toBe(before + 1);
  });
});
