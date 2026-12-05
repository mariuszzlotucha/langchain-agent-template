import type { TestProject } from "vitest/node";
import { startPostgres } from "./postgres.js";

declare module "vitest" {
  export interface ProvidedContext {
    /** Server of the run's Postgres container; tests take their own database on it. */
    databaseUrl: string;
  }
}

/** One container per `integration` run; teardown removes it. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const postgres = await startPostgres();
  project.provide("databaseUrl", postgres.url);
  return async () => {
    await postgres.stop();
  };
}
