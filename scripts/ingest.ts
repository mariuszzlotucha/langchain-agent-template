/**
 * Indexes the Markdown knowledge base of one tenant into pgvector. Run with
 * `npm run ingest -- --dir <dir> --tenant <tenantId> [--index-version <v>]` after
 * `npm run db:setup`. Records the version's manifest from EMBEDDING_MODEL, EMBEDDING_DIMENSIONS
 * and the chunker first, then embeds only new chunks. Prints the `IngestReport` as JSON.
 * Exit code 1 on any error.
 */
import { parseArgs } from "node:util";
import { PgIndexVersions } from "../src/adapters/pg-index-versions.js";
import { PgVectorIndex } from "../src/adapters/pg-vector-index.js";
import { buildEmbeddings } from "../src/composition.js";
import { ConfigError, loadEnv } from "../src/config/env.js";
import { ingestDocuments } from "../src/ingestion/ingest.js";
import { loadMarkdownDir } from "../src/ingestion/load-markdown.js";
import { CHUNKER_ID } from "../src/ingestion/split.js";
import { createPgPool } from "../src/memory/postgres.js";
import { assertIdSegment } from "../src/memory/thread-id.js";
import { assertIndexVersion } from "../src/retrieval/index-version.js";
import { redactKeys } from "./redact-keys.js";

const API_KEY_VARS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"] as const;

/** Only the error name and message, with provider keys masked: embeddings call a provider. */
function describeError(error: unknown): string {
  const keys = Object.fromEntries(API_KEY_VARS.map((name) => [name, process.env[name]]));
  if (error instanceof Error) return redactKeys(`${error.name}: ${error.message}`, keys);
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const { values } = parseArgs({
      options: {
        dir: { type: "string" },
        tenant: { type: "string" },
        "index-version": { type: "string" },
      },
    });
    if (values.dir === undefined) throw new Error("--dir is required");
    if (values.tenant === undefined) throw new Error("--tenant is required");
    const tenantId = assertIdSegment("tenant", values.tenant);
    const env = loadEnv(process.env);
    const indexVersion = assertIndexVersion(values["index-version"] ?? env.INDEX_VERSION);

    if (env.DATABASE_URL === undefined) throw new ConfigError(["DATABASE_URL: is required"]);
    // Only the pool and the embeddings: the full core would also build chat models and agents.
    const embeddings = buildEmbeddings(env);

    const pool = createPgPool(env.DATABASE_URL, {
      statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    });
    try {
      await new PgIndexVersions(pool).record({
        indexVersion,
        embeddingModel: env.EMBEDDING_MODEL,
        embeddingDimensions: env.EMBEDDING_DIMENSIONS,
        chunkerId: CHUNKER_ID,
      });
      const report = await ingestDocuments(
        {
          vectorIndex: new PgVectorIndex(pool, {
            indexVersion,
            dimensions: env.EMBEDDING_DIMENSIONS,
          }),
          embeddings,
        },
        { tenantId, documents: await loadMarkdownDir(values.dir) },
      );
      process.stdout.write(`${JSON.stringify(report)}\n`);
    } finally {
      await pool.end();
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      for (const issue of error.issues) process.stderr.write(`${issue}\n`);
    } else {
      process.stderr.write(`${describeError(error)}\n`);
    }
    process.exitCode = 1;
  }
}

await main();
