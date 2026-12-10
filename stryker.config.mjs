// StrykerJS config: `npm run test:mutation` mutates the key modules from mutation-modules.txt.
// `npm run test:mutation -- --mutate <file>[,<file>]` mutates only the given files (the PR check).
// Stryker rejects a config function, so the default export is a plain object.
import { fileURLToPath } from "node:url";
import { mutateGlobs, readModules } from "./scripts/mutation-modules.mjs";

export default {
  testRunner: "vitest",
  // Unit tests only, without Vitest projects: no Docker, and no false Survived from #6213.
  vitest: { configFile: "vitest.stryker.config.ts" },
  mutate: mutateGlobs(readModules(fileURLToPath(new URL("mutation-modules.txt", import.meta.url)))),
  // @stryker-mutator/typescript-checker does not work with TypeScript 7.
  checkers: [],
  // Stryker rewrites `extends` and `references` of this tsconfig in the sandbox through the classic
  // TypeScript API, which TypeScript 7 does not export (ts.parseConfigFileTextToJson is not a
  // function). tsconfig.json has neither, so point Stryker at a file that does not exist: the
  // sandbox gets tsconfig.json unchanged.
  tsconfigFile: "stryker-no-tsconfig-rewrite.json",
  // Static mutants run only when a module loads; they cost a full test run each.
  ignoreStatic: true,
  // Workaround for the bail race on Vitest 5 (#6335) that can report a killed mutant as Survived.
  disableBail: true,
  reporters: ["clear-text", "progress", "json"],
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // The real gate is the per-file threshold in mutation-baseline.json (scripts/mutation-modules.mjs
  // --check). `break` is only a safety net for the whole run: the lowest per-file threshold
  // (baseline minus MARGIN, over files with valid mutants), rounded down to 5 points, so it is
  // never stricter than the per-file check (model-prices.ts: 63.15 - 5 = 58.15, so 55).
  // Tylko w górę, źródło: context/changes/mutation-testing/reviews/mutation-baseline.md
  thresholds: { high: 80, low: 60, break: 55 },
};
