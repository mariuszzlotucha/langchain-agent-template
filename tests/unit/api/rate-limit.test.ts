import { AIMessage, type StandardMessageStructure } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };

/** 30 s into a minute: a denied request waits the 30 s left of the window. */
const NOW = new Date("2026-12-06T10:00:30.000Z");

/** Queues one agent turn that answers at once with `support_answer`. */
const answerNow = (model: FakeBuiltModel, answer: string) =>
  model.respond(
    new AIMessage<StandardMessageStructure>({
      content: "",
      tool_calls: [
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer, citations: [], needsHuman: false },
          id: "a1",
          type: "tool_call",
        },
      ],
    }),
  );

describe("rate limit of model and graph endpoints (RATE_LIMIT_PER_MINUTE=1)", () => {
  let app: TestApp;
  let model: FakeBuiltModel;

  // Each case uses its own user: the window lasts a minute of the fixed clock.
  const headers = (userId: string) => ({
    "content-type": "application/json",
    ...authHeaders({ userId }),
  });
  const chat = (userId: string) =>
    fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: headers(userId),
      body: JSON.stringify({ message: "Jak zwrócić towar?" }),
    });

  const expectRateLimited = async (res: Response) => {
    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(res.headers.get("retry-after")).toBe("30");
    const text = await res.text();
    expect((JSON.parse(text) as ErrorBody).error.code).toBe("RATE_LIMITED");
    expect(text).not.toContain("retryAfterSeconds");
  };

  beforeAll(async () => {
    model = fakeModel();
    app = await startTestApp({
      env: { RATE_LIMIT_PER_MINUTE: "1" },
      core: {
        models: { agent: model, utility: fakeModel() },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        clock: new FixedClock(NOW),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("answers the second POST /v1/chat with 429 RATE_LIMITED and Retry-After, without the model", async () => {
    answerNow(model, "Masz 14 dni.");
    const first = await chat("u-chat");
    expect(first.status).toBe(200);
    const calls = model.callCount;

    await expectRateLimited(await chat("u-chat"));
    expect(model.callCount).toBe(calls);
  });

  it("answers the second POST …/messages with 429 as JSON, before the stream opens", async () => {
    const post = () =>
      fetch(`${app.url}/v1/conversations/c-limit/messages`, {
        method: "POST",
        headers: headers("u-stream"),
        body: JSON.stringify({ message: "Jak zwrócić towar?" }),
      });
    answerNow(model, "Masz 14 dni.");
    const first = await post();
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toMatch(/^text\/event-stream/);
    await first.text();

    await expectRateLimited(await post());
  });

  it("does not limit GET of a conversation", async () => {
    answerNow(model, "Masz 14 dni.");
    const posted = await fetch(`${app.url}/v1/conversations/c-read/messages`, {
      method: "POST",
      headers: headers("u-read"),
      body: JSON.stringify({ message: "Jak zwrócić towar?" }),
    });
    expect(posted.status).toBe(200);
    await posted.text();

    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${app.url}/v1/conversations/c-read`, {
        headers: headers("u-read"),
      });
      expect(res.status).toBe(200);
      await res.text();
    }
  });

  it("shares one counter between /v1/chat and triage of the same user", async () => {
    answerNow(model, "Masz 14 dni.");
    expect((await chat("u-shared")).status).toBe(200);

    const triage = await fetch(`${app.url}/v1/tickets/T-1001/triage`, {
      method: "POST",
      headers: headers("u-shared"),
    });

    await expectRateLimited(triage);
  });

  it("does not count requests refused with 403 FORBIDDEN to the limit", async () => {
    const calls = model.callCount;
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${app.url}/v1/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...authHeaders({ userId: "u-norole", roles: [] }),
        },
        body: JSON.stringify({ message: "Jak zwrócić towar?" }),
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).error.code).toBe("FORBIDDEN");
    }
    expect(model.callCount).toBe(calls);

    // The same user with the role: the first request of the minute that counts.
    answerNow(model, "Masz 14 dni.");
    expect((await chat("u-norole")).status).toBe(200);
    await expectRateLimited(await chat("u-norole"));
  });

  it("counts another x-user-id on its own", async () => {
    answerNow(model, "Masz 14 dni.");
    expect((await chat("u-first")).status).toBe(200);
    await expectRateLimited(await chat("u-first"));

    answerNow(model, "Masz 14 dni.");
    expect((await chat("u-second")).status).toBe(200);
  });
});
