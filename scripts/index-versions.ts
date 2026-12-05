/**
 * Manages knowledge base index versions. Run with `npm run index-versions -- <command>`:
 * - `list`: manifests with their chunk counts, as JSON;
 * - `record --version <v>`: manifest from EMBEDDING_MODEL, EMBEDDING_DIMENSIONS and the chunker,
 *   plus the version's HNSW index;
 * - `delete --version <v>`: chunks, manifest and index of the version; refused for INDEX_VERSION.
 * Exit code 1 on any error.
 */
import { parseArgs } from "node:util";
import { PgIndexVersions } from "../src/adapters/pg-index-versions.js";
import { ConfigError, loadEnv } from "../src/config/env.js";
import { CHUNKER_ID } from "../src/ingestion/split.js";
import { createPgPool } from "../src/memory/postgres.js";
import { assertIndexVersion } from "../src/retrieval/index-version.js";

/** Only the error name and message: the full error may carry connection details. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const { values, positionals } = parseArgs({
      options: { version: { type: "string" } },
      allowPositionals: true,
    });
    const [command] = positionals;
    if (command !== "list" && command !== "record" && command !== "delete") {
      throw new Error("Usage: index-versions list | record --version <v> | delete --version <v>");
    }
    const env = loadEnv(process.env);
    if (env.DATABASE_URL === undefined) throw new ConfigError(["DATABASE_URL: is required"]);
    const version = command === "list" ? undefined : assertIndexVersion(values.version ?? "");
    if (command === "delete" && version === env.INDEX_VERSION) {
      throw new Error(`Refusing to delete the active INDEX_VERSION ${version}`);
    }

    const pool = createPgPool(env.DATABASE_URL, {
      statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    });
    try {
      const versions = new PgIndexVersions(pool);
      if (command === "list") {
        process.stdout.write(`${JSON.stringify(await versions.list())}\n`);
      } else if (command === "record" && version !== undefined) {
        await versions.record({
          indexVersion: version,
          embeddingModel: env.EMBEDDING_MODEL,
          embeddingDimensions: env.EMBEDDING_DIMENSIONS,
          chunkerId: CHUNKER_ID,
        });
        process.stdout.write(`${JSON.stringify(await versions.get(version))}\n`);
      } else if (version !== undefined) {
        process.stdout.write(`${JSON.stringify(await versions.remove(version))}\n`);
      }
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
