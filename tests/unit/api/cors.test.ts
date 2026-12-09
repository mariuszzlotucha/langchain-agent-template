import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { answerCall } from "../../support/model-replies.js";
import { parseSse } from "../../support/sse.js";

type ErrorBody = { error: { code: string } };

const ALLOWED_ORIGINS = ["https://app.example", "http://localhost:5173"];
const OTHER_ORIGIN = "https://evil.example";

/** Every request header a browser client of the API sends, as a preflight asks for them. */
const REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "x-tenant-id",
  "x-user-id",
  "x-user-roles",
  "idempotency-key",
  "x-request-id",
];

/** Names of the CORS response headers of `res`. */
const corsHeaderNames = (res: Response): string[] =>
  [...res.headers.keys()].filter((name) => name.startsWith("access-control-"));

/** Items of a comma-separated header value, in lower case. */
const listOf = (value: string | null): string[] =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item !== "");

/** The fakes of a core whose agent answers from `agent`, without a provider or a database. */
const coreWith = (agent: FakeBuiltModel) => ({
  models: { agent, utility: fakeModel() },
  embeddings: new CountingEmbeddings(),
  vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
});

const json = (headers: Record<string, string>) => ({
  "content-type": "application/json",
  ...headers,
});

/** A preflight of a browser at `origin` for a POST with every header of `REQUEST_HEADERS`. */
const preflight = (url: string, origin: string) =>
  fetch(`${url}/v1/chat`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": REQUEST_HEADERS.join(","),
    },
  });

/** What a response to an allowed `origin` carries, whatever its status. */
const expectAllowed = (res: Response, origin: string) => {
  expect(res.headers.get("access-control-allow-origin")).toBe(origin);
  expect(listOf(res.headers.get("vary"))).toContain("origin");
  expect(listOf(res.headers.get("access-control-expose-headers")).sort()).toEqual([
    "retry-after",
    "x-request-id",
  ]);
  expect(res.headers.get("access-control-allow-credentials")).toBeNull();
};

describe("CORS without CORS_ALLOWED_ORIGINS", () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("sends no access-control header to a request with Origin, whatever the status", async () => {
    const origin = ALLOWED_ORIGINS[0] ?? "";
    const responses = [
      await fetch(`${app.url}/v1/health`, { headers: { origin } }),
      await fetch(`${app.url}/v1/me`, { headers: { origin, ...authHeaders() } }),
      await fetch(`${app.url}/v1/me`, { headers: { origin } }),
      await fetch(`${app.url}/v1/does-not-exist`, { headers: { origin } }),
    ];

    expect(responses.map((res) => res.status)).toEqual([200, 200, 401, 404]);
    expect(responses.map(corsHeaderNames)).toEqual([[], [], [], []]);
  });

  it("answers a preflight with 404, without an access-control header", async () => {
    const res = await preflight(app.url, ALLOWED_ORIGINS[0] ?? "");

    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
    expect(corsHeaderNames(res)).toEqual([]);
  });
});

describe(`CORS with CORS_ALLOWED_ORIGINS=${ALLOWED_ORIGINS.join(",")}`, () => {
  let app: TestApp;
  let agent: FakeBuiltModel;
  let metrics: RecordingMetrics;

  beforeAll(async () => {
    agent = fakeModel();
    metrics = new RecordingMetrics();
    app = await startTestApp({
      env: { CORS_ALLOWED_ORIGINS: ALLOWED_ORIGINS.join(",") },
      core: { ...coreWith(agent), metrics },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each(ALLOWED_ORIGINS)("allows %s to read a 200 response", async (origin) => {
    const res = await fetch(`${app.url}/v1/me`, { headers: { origin, ...authHeaders() } });

    expect(res.status).toBe(200);
    expectAllowed(res, origin);
  });

  it.each(ALLOWED_ORIGINS)("allows %s to read a 401 response", async (origin) => {
    const res = await fetch(`${app.url}/v1/me`, { headers: { origin } });

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error.code).toBe("UNAUTHENTICATED");
    expectAllowed(res, origin);
  });

  // The parser answers before routing: CORS must be set before it.
  it("allows an origin of the list to read the 413 of the body parser", async () => {
    const origin = ALLOWED_ORIGINS[0] ?? "";

    const res = await fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: json({ origin, ...authHeaders() }),
      body: JSON.stringify({ message: "x".repeat(70 * 1024) }),
    });

    expect(res.status).toBe(413);
    expectAllowed(res, origin);
  });

  it("allows an origin of the list to read an SSE stream, which runs to done", async () => {
    const origin = ALLOWED_ORIGINS[1] ?? "";
    agent.respondWithTools([answerCall("Masz 14 dni.")]);

    const res = await fetch(`${app.url}/v1/conversations/c-cors/messages`, {
      method: "POST",
      headers: json({ origin, ...authHeaders() }),
      body: JSON.stringify({ message: "Jak zwrócić towar?" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expectAllowed(res, origin);
    const events = parseSse(await res.text());
    expect(events.map((event) => event.event)).toEqual(["usage", "final", "done"]);
  });

  it.each(ALLOWED_ORIGINS)(
    "answers the preflight of %s with 204, without the API key",
    async (origin) => {
      const res = await preflight(app.url, origin);

      expect(res.status).toBe(204);
      expect(await res.text()).toBe("");
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(listOf(res.headers.get("vary"))).toContain("origin");
      expect(listOf(res.headers.get("access-control-allow-methods"))).toEqual(["get", "post"]);
      expect(listOf(res.headers.get("access-control-allow-headers"))).toEqual(REQUEST_HEADERS);
      expect(res.headers.get("access-control-max-age")).toBe("600");
      expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    },
  );

  it("records the preflight as http_request with the route unmatched", async () => {
    const before = metrics.events.length;

    const res = await preflight(app.url, ALLOWED_ORIGINS[0] ?? "");
    await res.text();

    // `close` of the response comes after the body.
    await vi.waitFor(() => expect(metrics.events.length).toBeGreaterThan(before));
    expect(metrics.events.slice(before)).toEqual([
      {
        type: "http_request",
        method: "OPTIONS",
        route: "unmatched",
        statusCode: 204,
        durationMs: expect.any(Number),
      },
    ]);
  });

  it("gives an origin outside the list no access-control-allow-origin: 401 without the API key, 200 with it", async () => {
    const withoutKey = await fetch(`${app.url}/v1/me`, { headers: { origin: OTHER_ORIGIN } });
    const withKey = await fetch(`${app.url}/v1/me`, {
      headers: { origin: OTHER_ORIGIN, ...authHeaders() },
    });

    expect([withoutKey.status, withKey.status]).toEqual([401, 200]);
    for (const res of [withoutKey, withKey]) {
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    }
    expect(await withKey.json()).toMatchObject({ tenantId: "t1" });
  });

  it("answers the preflight of an origin outside the list with 204 and no access-control-allow-origin", async () => {
    const res = await preflight(app.url, OTHER_ORIGIN);

    // The cors package ends every preflight itself, also for an origin it does not allow.
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });
});

describe("CORS of a rate-limited response (RATE_LIMIT_PER_MINUTE=1)", () => {
  let app: TestApp;
  let agent: FakeBuiltModel;

  beforeAll(async () => {
    agent = fakeModel();
    app = await startTestApp({
      env: { CORS_ALLOWED_ORIGINS: ALLOWED_ORIGINS.join(","), RATE_LIMIT_PER_MINUTE: "1" },
      // A fixed clock: both requests fall in one minute of the limiter.
      core: { ...coreWith(agent), clock: new FixedClock(new Date("2026-12-09T10:00:30.000Z")) },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("allows an origin of the list to read the 429 and its Retry-After", async () => {
    const origin = ALLOWED_ORIGINS[0] ?? "";
    const chat = () =>
      fetch(`${app.url}/v1/chat`, {
        method: "POST",
        headers: json({ origin, ...authHeaders() }),
        body: JSON.stringify({ message: "Jak zwrócić towar?" }),
      });
    agent.respondWithTools([answerCall("Masz 14 dni.")]);
    const first = await chat();
    expect(first.status).toBe(200);
    await first.text();

    const res = await chat();

    expect(res.status).toBe(429);
    expect(((await res.json()) as ErrorBody).error.code).toBe("RATE_LIMITED");
    expect(res.headers.get("retry-after")).toBe("30");
    expectAllowed(res, origin);
  });
});
