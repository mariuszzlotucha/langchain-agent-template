import { defineConfig } from "vitest/config";

// The reviewer package runs its own tests; the template's root Vitest config never sees `tools/`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
