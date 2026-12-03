import { z } from "zod";

/** `provider:model` as accepted by `initChatModel`, e.g. `openai:gpt-4.1-mini`. */
const MODEL_PATTERN = /^[a-z0-9-]+:.+$/;

/** Every variable treats an empty string as "not set", so `FOO=` in `.env` falls back to the default. */
const emptyToUndefined = (value: unknown): unknown => (value === "" ? undefined : value);
const variable = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema);

const int = (min: number, max?: number) => {
  const schema = z.coerce.number().int().min(min);
  return max === undefined ? schema : schema.max(max);
};
const model = () => z.string().regex(MODEL_PATTERN);
const secret = () => z.string().min(32);
// z.coerce.boolean() would turn "false" into true.
const flag = () =>
  z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true");

export const envSchema = z
  .object({
    NODE_ENV: variable(z.enum(["development", "test", "production"]).default("development")),
    PORT: variable(int(1, 65535).default(3000)),
    LOG_LEVEL: variable(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    ),
    MODEL: variable(model().default("openai:gpt-4.1-mini")),
    SUMMARY_MODEL: variable(model().default("openai:gpt-4.1-mini")),
    FALLBACK_MODEL: variable(model().optional()),
    JUDGE_MODEL: variable(model().default("openai:gpt-4.1")),
    MODEL_TIMEOUT_MS: variable(int(1000).default(60000)),
    MODEL_MAX_RETRIES: variable(int(0, 6).default(2)),
    RUN_TIMEOUT_MS: variable(int(5000).default(120000)),
    RECURSION_LIMIT: variable(int(5, 100).default(25)),
    EMBEDDING_MODEL: variable(z.string().default("text-embedding-3-small")),
    EMBEDDING_DIMENSIONS: variable(int(256, 3072).default(1536)),
    OPENAI_API_KEY: variable(z.string().optional()),
    DATABASE_URL: variable(z.url({ protocol: /^postgres(ql)?$/ })),
    API_KEY: variable(secret()),
    REDACTION_HMAC_SECRET: variable(secret()),
    LANGSMITH_TRACING: variable(flag()),
    LANGSMITH_HIDE_INPUTS: variable(flag()),
    LANGSMITH_HIDE_OUTPUTS: variable(flag()),
    LANGSMITH_API_KEY: variable(z.string().optional()),
    LANGSMITH_PROJECT: variable(z.string().default("langchain-agent-template")),
    MAX_INPUT_CHARS: variable(int(100, 20000).default(4000)),
    RETRIEVAL_TOP_K: variable(int(1, 20).default(5)),
    RETRIEVAL_MIN_SCORE: variable(z.coerce.number().min(0).max(1).default(0.3)),
    REFUND_AUTO_APPROVE_LIMIT_MINOR: variable(int(0).default(10000)),
    REFUND_MAX_AMOUNT_MINOR: variable(int(1).default(100000)),
  })
  // Zod skips this refinement while any single field is invalid, so cross-field
  // problems show up only once the field errors are fixed.
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "test" && env.OPENAI_API_KEY === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENAI_API_KEY"],
        message: "is required unless NODE_ENV is test",
      });
    }
    if (env.LANGSMITH_TRACING && env.LANGSMITH_API_KEY === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["LANGSMITH_API_KEY"],
        message: "is required when LANGSMITH_TRACING is true",
      });
    }
    if (env.REFUND_AUTO_APPROVE_LIMIT_MINOR > env.REFUND_MAX_AMOUNT_MINOR) {
      ctx.addIssue({
        code: "custom",
        path: ["REFUND_AUTO_APPROVE_LIMIT_MINOR"],
        message: "must not exceed REFUND_MAX_AMOUNT_MINOR",
      });
    }
  });

export type Env = z.output<typeof envSchema>;

export class ConfigError extends Error {
  override readonly name = "ConfigError";
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment: ${issues.join("; ")}`);
    this.issues = issues;
  }
}

/**
 * Builds the message from the issue code and the schema's limits only. Never use
 * `issue.input` or Zod's message for field issues: the error ends up in logs.
 */
function describeIssue(issue: z.core.$ZodIssue, isMissing: boolean): string {
  if (isMissing) return "is required";
  switch (issue.code) {
    case "invalid_type":
      return issue.expected === "int" ? "must be an integer" : `must be a ${issue.expected}`;
    case "too_small":
      return issue.origin === "string"
        ? `must be at least ${issue.minimum} characters`
        : `must be >= ${issue.minimum}`;
    case "too_big":
      return issue.origin === "string"
        ? `must be at most ${issue.maximum} characters`
        : `must be <= ${issue.maximum}`;
    case "invalid_format":
      if (issue.format === "regex") return "must match provider:model, e.g. openai:gpt-4.1-mini";
      if (issue.format === "url") return "must be a postgres:// or postgresql:// URL";
      return `must be a valid ${issue.format}`;
    case "invalid_value":
      return `must be one of ${issue.values.map(String).join(", ")}`;
    case "custom":
      // Written in envSchema above, never derived from input.
      return issue.message;
    default:
      return "is invalid";
  }
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    const raw = source[path];
    const isMissing = issue.code !== "custom" && (raw === undefined || raw === "");
    return `${path}: ${describeIssue(issue, isMissing)}`;
  });
  throw new ConfigError(issues);
}
