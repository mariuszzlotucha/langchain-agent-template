/**
 * Prepares the database: app migrations, checkpointer and store tables. Run with
 * `npm run db:setup` after `npm run db:up`. Prints `{ "applied": [...] }`; a second run prints
 * `{ "applied": [] }`. Exit code 1 on any error.
 */
import { ConfigError, loadEnv } from "../src/config/env.js";
import { setupDatabase } from "../src/memory/postgres.js";

/**
 * Statement limit of the setup pool. Migrations lift it in their own transaction, so it bounds
 * only the checkpointer and store setup. Becomes `env.DB_STATEMENT_TIMEOUT_MS` once env has it.
 */
const STATEMENT_TIMEOUT_MS = 15_000;

/** Only the error name and message: the full error may carry connection details. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const env = loadEnv(process.env);
    const { applied } = await setupDatabase({
      DATABASE_URL: env.DATABASE_URL,
      EMBEDDING_DIMENSIONS: env.EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: STATEMENT_TIMEOUT_MS,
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
