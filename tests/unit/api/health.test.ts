import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../support/http-app.js";

describe("health endpoints", () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("GET /v1/health answers ok without x-powered-by", async () => {
    const res = await fetch(`${app.url}/v1/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("x-powered-by")).toBeNull();
  });

  it("GET /v1/ready answers ready", async () => {
    const res = await fetch(`${app.url}/v1/ready`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
  });

  it("GET /health without the prefix is 404", async () => {
    const res = await fetch(`${app.url}/health`);
    expect(res.status).toBe(404);
  });
});
