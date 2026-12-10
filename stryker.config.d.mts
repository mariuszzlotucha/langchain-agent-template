/** Types of `stryker.config.mjs` for TypeScript callers (tests). */
declare const config: {
  testRunner: string;
  vitest: { configFile: string };
  mutate: string[];
  checkers: string[];
  tsconfigFile: string;
  ignoreStatic: boolean;
  disableBail: boolean;
  reporters: string[];
  jsonReporter: { fileName: string };
  thresholds: { high: number; low: number; break: number };
};
export default config;
