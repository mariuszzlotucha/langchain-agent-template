import { fakeModel } from "@langchain/core/testing";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { PgIndexVersions } from "../../src/adapters/pg-index-versions.js";
import type { Env } from "../../src/config/env.js";
import { CHUNKER_ID } from "../../src/ingestion/split.js";
import { createPgPool, setupDatabase } from "../../src/memory/postgres.js";
import { startTestApp, type TestApp } from "../support/http-app.js";
import { testEnv } from "../support/test-env.js";
import { createTestDatabase } from "./support/postgres.js";

/** RF15 of task 11.4: an instance whose index does not match the env takes no traffic. */
describe("GET /v1/ready on Postgres with index version manifests", () => {
  let env: Env;
  let app: TestApp;
  let pool: pg.Pool;

  beforeAll(async () => {
    const databaseUrl = await createTestDatabase(inject("databaseUrl"));
    env = testEnv({ DATABASE_URL: databaseUrl });
    await setupDatabase({
      DATABASE_URL: databaseUrl,
      EMBEDDING_DIMENSIONS: env.EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    });
    pool = createPgPool(databaseUrl, { statementTimeoutMs: 15_000 });
    const model = fakeModel();
    app = await startTestApp({
      env: { PERSISTENCE: "postgres", DATABASE_URL: databaseUrl },
      core: { models: { agent: model, utility: model, summary: model, fallback: null } },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const ready = async (): Promise<{ status: number; code: string | undefined }> => {
    const res = await fetch(`${app.url}/v1/ready`);
    const body = (await res.json()) as { error?: { code: string } };
    return { status: res.status, code: body.error?.code };
  };

  it("gives 503 INDEX_NOT_READY without a manifest, stays 503 for another version, then 200", async () => {
    expect(app.core.indexVersions).toBeInstanceOf(PgIndexVersions);
    // Records go through a pool of their own, like `npm run index-versions -- record`.
    const versions = new PgIndexVersions(pool);
    const settings = {
      embeddingModel: env.EMBEDDING_MODEL,
      embeddingDimensions: env.EMBEDDING_DIMENSIONS,
      chunkerId: CHUNKER_ID,
    };

    expect(await ready()).toEqual({ status: 503, code: "INDEX_NOT_READY" });

    await versions.record({ indexVersion: "v2", ...settings });
    expect(await ready()).toEqual({ status: 503, code: "INDEX_NOT_READY" });

    await versions.record({ indexVersion: env.INDEX_VERSION, ...settings });
    expect(await ready()).toEqual({ status: 200, code: undefined });
  });
});
