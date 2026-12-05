import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { PostgresStore } from "@langchain/langgraph-checkpoint-postgres/store";
import pg from "pg";
import { runMigrations } from "./migrations.js";

export interface PgPoolOptions {
  /** Server-side limit per statement; a longer query fails with code `57014`. */
  statementTimeoutMs: number;
}

/**
 * Pool settings shared by the core pool and the `PostgresStore` pool. `statement_timeout` goes
 * out as a startup parameter, so the server cancels a long query and the connection stays usable.
 */
export function pgPoolConfig(databaseUrl: string, options: PgPoolOptions): pg.PoolConfig {
  return {
    connectionString: databaseUrl,
    max: 10,
    application_name: "langchain-agent-template",
    idleTimeoutMillis: 30_000,
    statement_timeout: options.statementTimeoutMs,
  };
}

export function createPgPool(databaseUrl: string, options: PgPoolOptions): pg.Pool {
  return new pg.Pool(pgPoolConfig(databaseUrl, options));
}

/**
 * Checkpointer on a shared pool. Never call its `end()`: it ends that pool (ustalenie 17).
 * Whoever created the pool closes it.
 */
export function createPostgresCheckpointer(pool: pg.Pool): PostgresSaver {
  return new PostgresSaver(pool);
}

/**
 * Store with its own pool built from `pgPoolConfig`; `stop()` closes that pool. Tables come
 * from `setupDatabase`, not from the first call.
 */
export function createPostgresStore(databaseUrl: string, options: PgPoolOptions): PostgresStore {
  return new PostgresStore({
    connectionOptions: pgPoolConfig(databaseUrl, options),
    ensureTables: false,
  });
}

/**
 * Prepares the database: app migrations, then checkpointer and store tables. Safe to run
 * again. Closes the store and the pool it opened, also after an error.
 */
export async function setupDatabase(env: {
  DATABASE_URL: string;
  EMBEDDING_DIMENSIONS: number;
  DB_STATEMENT_TIMEOUT_MS: number;
}): Promise<{ applied: string[] }> {
  const options = { statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS };
  const pool = createPgPool(env.DATABASE_URL, options);
  const store = createPostgresStore(env.DATABASE_URL, options);
  try {
    const applied = await runMigrations(pool, { embeddingDimensions: env.EMBEDDING_DIMENSIONS });
    await createPostgresCheckpointer(pool).setup();
    await store.setup();
    return { applied };
  } finally {
    try {
      await store.stop();
    } finally {
      await pool.end();
    }
  }
}
