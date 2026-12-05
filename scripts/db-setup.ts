/**
 * Prepares the database: app migrations, checkpointer and store tables. Run with
 * `npm run db:setup` after `npm run db:up`. Prints `{ "applied": [...] }`; a second run prints
 * `{ "applied": [] }`. Exit code 1 on any error.
 */
import { ConfigError, loadEnv } from "../src/config/env.js";
import { setupDatabase } from "../src/memory/postgres.js";

/** Only the error name and message: the full error may carry connection details. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const env = loadEnv(process.env);
    // loadEnv requires it only with PERSISTENCE=postgres; setup always needs a database.
    if (env.DATABASE_URL === undefined) throw new ConfigError(["DATABASE_URL: is required"]);
    // Migrations lift the statement limit in their own transaction, so it bounds only the
    // checkpointer and store setup.
    const { applied } = await setupDatabase({
      DATABASE_URL: env.DATABASE_URL,
      EMBEDDING_DIMENSIONS: env.EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: env.DB_STATEMENT_TIMEOUT_MS,
    });
    process.stdout.write(`${JSON.stringify({ applied })}\n`);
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
