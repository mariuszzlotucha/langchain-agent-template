import type pg from "pg";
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

  it("GET /v1/ready answers ready in memory mode, without a pool", async () => {
    expect(app.core.persistence.pool).toBeNull();
    const res = await fetch(`${app.url}/v1/ready`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
  });

  it("GET /v1/ready gives 503 UPSTREAM_UNAVAILABLE when the pool's query throws", async () => {
    const queries: string[] = [];
    const pool = {
      query: async (sql: string) => {
        queries.push(sql);
        throw new Error("connect ECONNREFUSED 127.0.0.1:5432");
      },
    } as unknown as pg.Pool;
    // The core's persistence is read-only by type only; swap the pool for this request.
    const persistence = app.core.persistence as { pool: pg.Pool | null };
    persistence.pool = pool;
    try {
      const res = await fetch(`${app.url}/v1/ready`);
      expect(res.status).toBe(503);
      const body = (await res.json()) as { error: { code: string; requestId: string } };
      expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
      expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
      expect(queries).toEqual(["SELECT 1"]);
    } finally {
      persistence.pool = null;
    }
  });

  it("GET /health without the prefix is 404", async () => {
    const res = await fetch(`${app.url}/health`);
    expect(res.status).toBe(404);
  });
});
