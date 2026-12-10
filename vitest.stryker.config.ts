import { defineConfig } from "vitest/config";
import { sharedTestSettings } from "./vitest.config.js";

// Config for StrykerJS only (stryker.config.mjs): the unit tests without Vitest projects. The
// Stryker runner loads every project and cannot pick one, so `integration` would need Docker, and
// projects can report killed mutants as Survived (stryker-js #6213).
export default defineConfig({
  test: {
    ...sharedTestSettings,
    include: ["tests/**/*.test.ts"],
    exclude: [
      // Needs Docker (testcontainers); the unit set of vitest.config.ts excludes it too.
      "tests/integration/**",
      // Reads src/ from disk and would check the instrumented code; it runs no src code.
      "tests/unit/architecture.test.ts",
      // Copies .claude/ and spawns git and bash; covers no key module.
      "tests/unit/hooks/**",
      // Evals tooling outside the key modules; it only adds time to the dry run.
      "tests/unit/evals/**",
    ],
  },
});
