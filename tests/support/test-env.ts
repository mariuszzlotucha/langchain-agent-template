import { type Env, loadEnv } from "../../src/config/env.js";

/** Minimal valid environment source for tests. Every other variable takes its schema default. */
export function testEnvSource(): Record<string, string> {
  return {
    NODE_ENV: "test",
    // No pool in unit tests; integration tests set postgres and the container's URL.
    PERSISTENCE: "memory",
    MODEL: "openai:gpt-4.1-mini",
    EMBEDDING_MODEL: "openai:text-embedding-3-small",
    EMBEDDING_DIMENSIONS: "1536",
    INDEX_VERSION: "v1",
    DATABASE_URL: "postgresql://agent:agent@localhost:5432/agent",
    API_KEY: "k".repeat(32),
    REDACTION_HMAC_SECRET: "s".repeat(32),
    OPENAI_API_KEY: "sk-test-000",
    // Test apps share one core per `describe`: with the default 3, failed model calls of earlier
    // tests would open the model circuit for later ones. Circuit tests set the threshold themselves.
    CIRCUIT_FAILURE_THRESHOLD: "20",
  };
}

/** Parsed test environment. Overrides are applied after validation and are not re-validated. */
export function testEnv(overrides?: Partial<Env>): Env {
  return { ...loadEnv(testEnvSource()), ...overrides };
}
