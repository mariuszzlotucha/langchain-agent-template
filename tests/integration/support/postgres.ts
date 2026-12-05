import { randomUUID } from "node:crypto";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";

/** The image of `docker-compose.yml`: Postgres 17 with pgvector. */
export const POSTGRES_IMAGE = "pgvector/pgvector:pg17";

/** One Postgres container; `stop()` removes it. */
export async function startPostgres(): Promise<{ url: string; stop(): Promise<void> }> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  return {
    url: container.getConnectionUri(),
    async stop() {
      await container.stop();
    },
  };
}

/**
 * A new empty database on the server of `serverUrl`, with its URL. Test files share one
 * container, so each takes its own database and does not depend on the order of files.
 */
export async function createTestDatabase(serverUrl: string): Promise<string> {
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE ${name}`);
  } finally {
    await client.end();
  }
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.toString();
}
