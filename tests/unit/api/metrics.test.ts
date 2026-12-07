import { afterEach, describe, expect, it, vi } from "vitest";
import { PrometheusMetrics } from "../../../src/adapters/prometheus-metrics.js";
import type { Metrics } from "../../../src/ports/metrics.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";

type ErrorBody = { error: { code: string; message: string } };

const METRICS_TOKEN = "m".repeat(32);

describe("GET /metrics", () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  /** App with its own Prometheus registry, so tests do not see each other's requests. */
  async function start(env: Record<string, string> = { METRICS_TOKEN }): Promise<TestApp> {
    app = await startTestApp({ env, core: { metrics: new PrometheusMetrics() } });
    return app;
  }

  const scrape = (url: string, token = METRICS_TOKEN) =>
    fetch(`${url}/metrics`, { headers: { authorization: `Bearer ${token}` } });

  it("is 404 NOT_FOUND without METRICS_TOKEN", async () => {
    const { url } = await start({});

    const res = await scrape(url);

    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
  });

  it("is 404 NOT_FOUND when the metrics port cannot render", async () => {
    app = await startTestApp({ env: { METRICS_TOKEN }, core: { metrics: new RecordingMetrics() } });

    const res = await scrape(app.url);

    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
  });

  it("is 401 UNAUTHENTICATED with a wrong token", async () => {
    const { url } = await start();

    const res = await scrape(url, "x".repeat(32));

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error.code).toBe("UNAUTHENTICATED");
  });

  it("is 401 UNAUTHENTICATED without the authorization header", async () => {
    const { url } = await start();

    const res = await fetch(`${url}/metrics`);

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error.code).toBe("UNAUTHENTICATED");
  });

  it("is 401 UNAUTHENTICATED with the API key instead of the metrics token", async () => {
    const { url, core } = await start();

    const res = await scrape(url, core.env.API_KEY);

    expect(res.status).toBe(401);
  });

  it("returns Prometheus text with the route of GET /v1/health", async () => {
    const { url } = await start();
    expect((await fetch(`${url}/v1/health`)).status).toBe(200);

    const res = await scrape(url);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const body = await res.text();
    expect(body).toContain(
      'http_request_duration_seconds_count{method="GET",route="/v1/health",status_code="200"} 1',
    );
  });

  it("labels unknown paths and unknown methods as unmatched, never *path or the raw URL", async () => {
    const { url } = await start();
    expect((await fetch(`${url}/v1/nope`)).status).toBe(404);
    expect((await fetch(`${url}/v1/health`, { method: "POST" })).status).toBe(404);

    const body = await (await scrape(url)).text();

    expect(body).toContain(
      'http_request_duration_seconds_count{method="GET",route="unmatched",status_code="404"} 1',
    );
    expect(body).toContain(
      'http_request_duration_seconds_count{method="POST",route="unmatched",status_code="404"} 1',
    );
    expect(body).not.toContain('route="*path"');
    expect(body).not.toContain("/v1/nope");
  });

  it("is not served under the v1 prefix", async () => {
    const { url } = await start();

    const res = await fetch(`${url}/v1/metrics`, {
      headers: { authorization: `Bearer ${METRICS_TOKEN}` },
    });

    expect(res.status).toBe(404);
  });

  it("does not measure its own scrapes", async () => {
    const { url } = await start();
    for (let i = 0; i < 3; i++) expect((await scrape(url)).status).toBe(200);

    const body = await (await scrape(url)).text();

    expect(body).not.toContain('route="/metrics"');
  });
});

describe("HTTP metrics middleware", () => {
  let app: TestApp | undefined;
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown) => void uncaught.push(error);

  afterEach(async () => {
    process.off("uncaughtException", onUncaught);
    await app?.close();
    app = undefined;
  });

  it("serves the request and does not crash the process when the metrics sink throws", async () => {
    process.on("uncaughtException", onUncaught);
    let calls = 0;
    const metrics: Metrics = {
      record: () => {
        calls += 1;
        throw new Error("sink down");
      },
    };
    app = await startTestApp({ core: { metrics } });

    const res = await fetch(`${app.url}/v1/health`);

    expect(res.status).toBe(200);
    // `close` of the response comes after the body: wait for it and for any exception it throws.
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0));
    await new Promise((resolve) => setImmediate(resolve));
    expect(uncaught).toEqual([]);
    expect((await fetch(`${app.url}/v1/health`)).status).toBe(200);
  });
});
