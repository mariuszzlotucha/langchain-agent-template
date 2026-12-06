/**
 * Inserts the demo tickets of `SEED_TENANT_ID` into the `tickets` and `ticket_refunds` tables.
 * Run with `npm run db:seed` after `npm run db:setup`. Prints `{ "inserted": n }`, the number of
 * new tickets; a second run inserts nothing. Exit code 1 on any error.
 */
import { insertTickets } from "../src/adapters/pg-ticket-repository.js";
import { seedTickets } from "../src/adapters/seed-tickets.js";
import { ConfigError, loadEnv } from "../src/config/env.js";
import { createPgPool } from "../src/memory/postgres.js";

/** Only the error name and message: the full error may carry connection details. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const env = loadEnv(process.env);
    // loadEnv requires it only with PERSISTENCE=postgres; seeding always needs a database.
    if (env.DATABASE_URL === undefined) throw new ConfigError(["DATABASE_URL: is required"]);
    const pool = createPgPool(env.DATABASE_URL, {
      statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    });
    try {
      const inserted = await insertTickets(pool, seedTickets(env.SEED_TENANT_ID));
      process.stdout.write(`${JSON.stringify({ inserted })}\n`);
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
