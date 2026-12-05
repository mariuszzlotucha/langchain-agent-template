import type pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHUNKER_ID } from "../../../src/ingestion/split.js";
import { createLogger } from "../../../src/observability/logger.js";
import { FixedIndexVersions } from "../../fakes/fixed-index-versions.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { testEnv } from "../../support/test-env.js";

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

describe("GET /v1/ready with index versions", () => {
  const env = testEnv();
  const manifest = {
    indexVersion: env.INDEX_VERSION,
    embeddingModel: env.EMBEDDING_MODEL,
    embeddingDimensions: env.EMBEDDING_DIMENSIONS,
    chunkerId: CHUNKER_ID,
  };
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  /** App whose core checks `versions`; log lines at warn and above go to `lines`. */
  async function start(versions: FixedIndexVersions, lines: string[] = []): Promise<TestApp> {
    const logger = createLogger(
      { LOG_LEVEL: "warn" },
      { write: (line: string) => void lines.push(line) },
    );
    app = await startTestApp({ core: { indexVersions: versions, logger } });
    return app;
  }

  it("answers ready when the manifest of INDEX_VERSION matches the env", async () => {
    const versions = new FixedIndexVersions([manifest]);
    const { url, core } = await start(versions);
    expect(core.indexVersions).toBe(versions);

    const res = await fetch(`${url}/v1/ready`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
    expect(versions.gets).toEqual(["v1"]);
  });

  it("gives 503 INDEX_NOT_READY without a manifest, the reason only in the warn log", async () => {
    const lines: string[] = [];
    const { url } = await start(new FixedIndexVersions(), lines);

    const res = await fetch(`${url}/v1/ready`);

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("INDEX_NOT_READY");
    expect(body.error.message).toBe("Index not ready");
    expect(JSON.stringify(body)).not.toContain("missing");
    const warn = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((entry) => entry.msg === "index not ready");
    expect(warn).toMatchObject({ level: 40, reason: "missing", indexVersion: "v1" });
  });

  it("gives 503 UPSTREAM_UNAVAILABLE when reading the manifest throws", async () => {
    const versions = new FixedIndexVersions();
    versions.get = async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:5432");
    };
    const { url } = await start(versions);

    const res = await fetch(`${url}/v1/ready`);

    expect(res.status).toBe(503);
    const text = await res.text();
    expect((JSON.parse(text) as { error: { code: string } }).error.code).toBe(
      "UPSTREAM_UNAVAILABLE",
    );
    expect(text).not.toContain("ECONNREFUSED");
  });

  it("gives 503 INDEX_NOT_READY when the manifest has other settings, without the reason in the body", async () => {
    const { url } = await start(
      new FixedIndexVersions([{ ...manifest, embeddingModel: "openai:text-embedding-3-large" }]),
    );

    const res = await fetch(`${url}/v1/ready`);

    expect(res.status).toBe(503);
    const text = await res.text();
    expect((JSON.parse(text) as { error: { code: string } }).error.code).toBe("INDEX_NOT_READY");
    expect(text).not.toContain("settings_mismatch");
    expect(text).not.toContain("text-embedding");
  });
});
