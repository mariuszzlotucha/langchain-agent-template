import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrometheusMetrics } from "../../../src/adapters/prometheus-metrics.js";
import { METRICS_ROUTE } from "../../../src/api/common/metrics/http-metrics.middleware.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { answerCall } from "../../support/model-replies.js";
import { fillPath, routeKey } from "../../support/routes.js";
import { parseSse } from "../../support/sse.js";

type ErrorBody = { error: { code: string } };

const METRICS_TOKEN = "m".repeat(32);

/** `Cache-Control` of a response whose handler sets none. */
const NO_STORE = "no-store";

/**
 * The headers every response has. `x-powered-by` is `null`: the header must be absent.
 * `cache-control` is the default that a handler may replace, e.g. the SSE stream.
 */
const securityHeaders = (cacheControl = NO_STORE): Record<string, string | null> => ({
  "content-security-policy": "default-src 'none';frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "cross-origin-resource-policy": "same-origin",
  "cache-control": cacheControl,
  "x-powered-by": null,
});

/** The same headers as `res` has them. */
const securityHeadersOf = (res: Response): Record<string, string | null> =>
  Object.fromEntries(Object.keys(securityHeaders()).map((name) => [name, res.headers.get(name)]));

/** The fakes of a core whose agent answers from `agent`, without a provider or a database. */
const coreWith = (agent: FakeBuiltModel) => ({
  models: { agent, utility: fakeModel() },
  embeddings: new CountingEmbeddings(),
  vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
});

const json = (headers: Record<string, string> = {}) => ({
  "content-type": "application/json",
  ...headers,
});

describe("security headers", () => {
  let app: TestApp;
  let agent: FakeBuiltModel;

  beforeAll(async () => {
    agent = fakeModel();
    app = await startTestApp({
      // The default 20 per minute is one counter for five routes; `METRICS_TOKEN` makes
      // `GET /metrics` exist.
      env: { RATE_LIMIT_PER_MINUTE: "100", METRICS_TOKEN },
      // An own registry, so `GET /metrics` renders and no other test file shares its counters.
      core: { ...coreWith(agent), metrics: new PrometheusMetrics() },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("are on the response of every route the app serves: 200 of a public route, 401 of the rest without an identity", async () => {
    expect(app.routes.length).toBeGreaterThan(0);
    const failures: string[] = [];
    for (const route of app.routes) {
      const key = routeKey(route);
      // Refused before the handler reads them, so any value of a path parameter does.
      const ids = Object.fromEntries(route.params.map((name) => [name, "sample"]));
      // No API key and no identity. The scraper token is not one: it only opens `GET /metrics`.
      const headers: Record<string, string> =
        key === `GET ${METRICS_ROUTE}` ? { authorization: `Bearer ${METRICS_TOKEN}` } : {};
      const res = await fetch(`${app.url}${fillPath(route.path, ids)}`, {
        method: route.method,
        headers,
      });
      await res.text();

      const status = route.access?.kind === "public" ? 200 : 401;
      if (res.status !== status) failures.push(`${key}: status ${res.status}, not ${status}`);
      const expected = securityHeaders();
      const actual = securityHeadersOf(res);
      for (const [name, value] of Object.entries(expected)) {
        if (actual[name] !== value) {
          failures.push(`${key}: ${name} is ${JSON.stringify(actual[name])}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("are on a 200 JSON response", async () => {
    const res = await fetch(`${app.url}/v1/me`, { headers: authHeaders() });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
    expect(await res.json()).toMatchObject({ tenantId: "t1" });
  });

  it("are on the 404 of an unknown route", async () => {
    const res = await fetch(`${app.url}/v1/does-not-exist`);

    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
  });

  // The two body-parser cases: the parser answers before routing, so the headers must be set
  // before it.
  it("are on the 413 of a JSON body over 64 KB", async () => {
    const res = await fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: json(authHeaders()),
      body: JSON.stringify({ message: "x".repeat(70 * 1024) }),
    });

    expect(res.status).toBe(413);
    expect(((await res.json()) as ErrorBody).error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
  });

  it("are on the 400 of a malformed JSON body", async () => {
    const res = await fetch(`${app.url}/v1/chat`, {
      method: "POST",
      headers: json(authHeaders()),
      body: "{bad",
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
  });

  it("are on an SSE stream, which keeps its own content-type and cache-control and runs to done", async () => {
    agent.respondWithTools([answerCall("Masz 14 dni.")]);

    const res = await fetch(`${app.url}/v1/conversations/c-headers/messages`, {
      method: "POST",
      headers: json(authHeaders()),
      body: JSON.stringify({ message: "Jak zwrócić towar?" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(securityHeadersOf(res)).toEqual(securityHeaders("no-cache, no-transform"));
    const events = parseSse(await res.text());
    expect(events.map((event) => event.event)).toEqual(["usage", "final", "done"]);
  });

  it("are on GET /metrics with the scraper token, which keeps the Prometheus content-type", async () => {
    const res = await fetch(`${app.url}${METRICS_ROUTE}`, {
      headers: { authorization: `Bearer ${METRICS_TOKEN}` },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      (await new PrometheusMetrics().render()).contentType,
    );
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
    expect(await res.text()).toContain("http_request_duration_seconds");
  });
});

describe("security headers of a rate-limited response (RATE_LIMIT_PER_MINUTE=1)", () => {
  let app: TestApp;
  let agent: FakeBuiltModel;

  beforeAll(async () => {
    agent = fakeModel();
    app = await startTestApp({
      env: { RATE_LIMIT_PER_MINUTE: "1" },
      // A fixed clock: both requests fall in one minute of the limiter.
      core: { ...coreWith(agent), clock: new FixedClock(new Date("2026-12-09T10:00:30.000Z")) },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("are on the 429 of the second request of the minute", async () => {
    const chat = () =>
      fetch(`${app.url}/v1/chat`, {
        method: "POST",
        headers: json(authHeaders()),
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
    expect(securityHeadersOf(res)).toEqual(securityHeaders());
  });
});
