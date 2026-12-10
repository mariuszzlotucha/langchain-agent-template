import { defineConfig } from "vitest/config";

/** Settings shared with vitest.stryker.config.ts, so both keep LangSmith tracing off. */
export const sharedTestSettings = {
  environment: "node",
  passWithNoTests: true,
  testTimeout: 10_000,
  // Any of these set to "true" in the shell or CI makes @langchain/core add its default tracer,
  // which sends raw test data to LangSmith without the anonymizer. Projects inherit this.
  env: {
    LANGSMITH_TRACING: "false",
    LANGSMITH_TRACING_V2: "false",
    LANGCHAIN_TRACING: "false",
    LANGCHAIN_TRACING_V2: "false",
  },
};

export default defineConfig({
  test: {
    ...sharedTestSettings,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/integration/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // One pgvector container per run, passed to tests as inject("databaseUrl").
          globalSetup: ["tests/integration/support/global-setup.ts"],
          testTimeout: 120_000,
          hookTimeout: 180_000,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
    },
  },
});
