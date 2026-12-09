import { z } from "zod";
import { TRIAGE_CATEGORIES, TRIAGE_PRIORITIES } from "../domain/triage.js";
import { ID_SEGMENT } from "../memory/thread-id.js";
import { isModelProvider, MODEL_PROVIDERS, type ModelProvider } from "../models/providers.js";
import { INDEX_VERSION_PATTERN } from "../retrieval/index-version.js";
import { DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS } from "../tools/context-budget.js";
import { worstCaseModelCallMs } from "./model-retry.js";

/**
 * `<provider>:<model>`, e.g. `openai:gpt-4.1-mini` or `openrouter:anthropic/claude-sonnet-4.5`.
 * The provider must be in `MODEL_PROVIDERS`; `superRefine` below checks it.
 */
const MODEL_PATTERN = /^[a-z0-9-]+:.+$/;

/** Every variable treats an empty string as "not set", so `FOO=` in `.env` falls back to the default. */
const emptyToUndefined = (value: unknown): unknown => (value === "" ? undefined : value);
const variable = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema);

/** Largest Postgres `integer`: the type of the amount columns of `ticket_refunds`. */
const PG_INT_MAX = 2_147_483_647;
const int = (min: number, max?: number) => {
  const schema = z.coerce.number().int().min(min);
  return max === undefined ? schema : schema.max(max);
};
/**
 * Comma-separated list of `values`, e.g. `"refund, billing"`: each item trimmed and checked,
 * repeats dropped. `none` gives an empty list: an empty string means "not set" (`variable`), so
 * it cannot turn the list off. The issue message lists the allowed values, never the input.
 */
const csvEnum = <const T extends readonly [string, ...string[]]>(values: T, fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((raw, ctx) => {
      if (raw.trim() === "none") return [];
      const items = z.array(z.enum(values)).safeParse(raw.split(",").map((item) => item.trim()));
      if (!items.success) {
        ctx.addIssue({
          code: "custom",
          message: `must be none or a comma-separated list of ${values.join(", ")}`,
        });
        return z.NEVER;
      }
      return [...new Set(items.data)];
    });
/** An origin as a browser sends it in `Origin`: `scheme://host[:port]`, scheme http or https. */
function isHttpOrigin(item: string): boolean {
  if (!URL.canParse(item)) return false;
  const url = new URL(item);
  // Equal to its own `origin`: no path, trailing slash, query, fragment or credentials, a
  // lower-case host and no default port. `*` and `null` do not parse as a URL. A `*` in the host
  // does: refused, because origins are compared exactly and a pattern would never match.
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.origin === item &&
    !url.hostname.includes("*")
  );
}
/**
 * Comma-separated list of origins, e.g. `"https://app.example.com, http://localhost:5173"`: each
 * item trimmed and checked, repeats dropped. Not set gives an empty list. The issue message
 * describes the format, never the input.
 */
const csvOrigins = () =>
  z
    .string()
    .default("")
    .transform((raw, ctx) => {
      if (raw === "") return [];
      const items = raw.split(",").map((item) => item.trim());
      if (!items.every(isHttpOrigin)) {
        ctx.addIssue({
          code: "custom",
          message:
            "must be a comma-separated list of origins such as https://app.example.com or http://localhost:5173: scheme http or https, host and optional port, without a path, trailing slash, query or credentials; * and null are not allowed",
        });
        return z.NEVER;
      }
      return [...new Set(items)];
    });
const model = () => z.string().regex(MODEL_PATTERN);
const secret = () => z.string().min(32);
// z.coerce.boolean() would turn "false" into true.
const flag = () =>
  z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true");

/**
 * Older names `@langchain/core` also reads: any of them set to "true" adds its default tracer,
 * which has no anonymizer. They are accepted only together with `LANGSMITH_TRACING=true`, when
 * every run gets the core tracer through `callbacks`.
 */
export const TRACING_ALIASES = [
  "LANGSMITH_TRACING_V2",
  "LANGCHAIN_TRACING_V2",
  "LANGCHAIN_TRACING",
] as const;

const PROVIDER_NAMES = Object.keys(MODEL_PROVIDERS) as ModelProvider[];
const EMBEDDING_PROVIDER_NAMES = PROVIDER_NAMES.filter(
  (provider) => MODEL_PROVIDERS[provider].embeddings,
);
/** Variables holding a `<provider>:<model>` spec. */
const MODEL_KEYS = [
  "MODEL",
  "SUMMARY_MODEL",
  "FALLBACK_MODEL",
  "JUDGE_MODEL",
  "EMBEDDING_MODEL",
] as const;

export const envSchema = z
  .object({
    NODE_ENV: variable(z.enum(["development", "test", "production"]).default("development")),
    PORT: variable(int(1, 65535).default(3000)),
    LOG_LEVEL: variable(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    ),
    MODEL: variable(model()),
    // Unset SUMMARY_MODEL and JUDGE_MODEL take MODEL in loadEnv.
    SUMMARY_MODEL: variable(model().optional()),
    FALLBACK_MODEL: variable(model().optional()),
    JUDGE_MODEL: variable(model().optional()),
    // MODEL_TIMEOUT_MS is the main role's timeout. Unset role timeouts take it in loadEnv.
    // 30000: three attempts of the agent's model fit in the default RUN_TIMEOUT_MS (superRefine).
    MODEL_TIMEOUT_MS: variable(int(1000).default(30000)),
    SUMMARY_TIMEOUT_MS: variable(int(1000).optional()),
    FALLBACK_TIMEOUT_MS: variable(int(1000).optional()),
    JUDGE_TIMEOUT_MS: variable(int(1000).optional()),
    MODEL_MAX_TOKENS: variable(int(1, 64000).default(1024)),
    SUMMARY_MAX_TOKENS: variable(int(1, 64000).default(512)),
    FALLBACK_MAX_TOKENS: variable(int(1, 64000).default(1024)),
    JUDGE_MAX_TOKENS: variable(int(1, 64000).default(1024)),
    MODEL_MAX_RETRIES: variable(int(0, 6).default(2)),
    RUN_TIMEOUT_MS: variable(int(5000).default(120000)),
    // Failed model calls in a row (after every retry) that open the model's circuit, and how long
    // it stays open before one probe call. 20 is the least sensitive setting; there is no off switch.
    CIRCUIT_FAILURE_THRESHOLD: variable(int(1, 20).default(3)),
    CIRCUIT_OPEN_MS: variable(int(1000).default(30000)),
    // 80: a support run with refund and fallback takes 13 steps to answer and 8 more per
    // model-tool loop, one of them for PiiRedaction. Three get_ticket calls and an answer need 37;
    // 80 also fits the 8 model calls of modelRunLimit (69), so that limit ends a loop first.
    RECURSION_LIMIT: variable(int(5, 100).default(80)),
    EMBEDDING_MODEL: variable(model()),
    // pgvector's HNSW index takes vectors up to 2000 dimensions.
    EMBEDDING_DIMENSIONS: variable(int(256, 2000)),
    // Active knowledge base index version; a new embeddings model means a new version.
    INDEX_VERSION: variable(z.string().regex(INDEX_VERSION_PATTERN).default("v1")),
    OPENAI_API_KEY: variable(z.string().optional()),
    ANTHROPIC_API_KEY: variable(z.string().optional()),
    OPENROUTER_API_KEY: variable(z.string().optional()),
    // memory: checkpointer, store, lease and idempotency in the process, lost on restart.
    // Not allowed in production; postgres needs DATABASE_URL (superRefine).
    PERSISTENCE: variable(z.enum(["memory", "postgres"]).default("postgres")),
    // Required with PERSISTENCE=postgres (superRefine).
    DATABASE_URL: variable(z.url({ protocol: /^postgres(ql)?$/ }).optional()),
    // statement_timeout of every pool; migrations lift it in their own transaction.
    DB_STATEMENT_TIMEOUT_MS: variable(int(100).default(15000)),
    API_KEY: variable(secret()),
    REDACTION_HMAC_SECRET: variable(secret()),
    // Bearer token of the `GET /metrics` scraper; unset, the endpoint answers 404.
    METRICS_TOKEN: variable(secret().optional()),
    LANGSMITH_TRACING: variable(flag()),
    // Checked in superRefine and left out of Env; @langchain/core compares them with "true".
    LANGSMITH_TRACING_V2: variable(z.string().optional()),
    LANGCHAIN_TRACING_V2: variable(z.string().optional()),
    LANGCHAIN_TRACING: variable(z.string().optional()),
    LANGSMITH_HIDE_INPUTS: variable(flag()),
    LANGSMITH_HIDE_OUTPUTS: variable(flag()),
    LANGSMITH_API_KEY: variable(z.string().optional()),
    LANGSMITH_PROJECT: variable(z.string().default("langchain-agent-template")),
    MAX_INPUT_CHARS: variable(int(100, 20000).default(4000)),
    RETRIEVAL_TOP_K: variable(int(1, 20).default(5)),
    RETRIEVAL_MIN_SCORE: variable(z.coerce.number().min(0).max(1).default(0.3)),
    // Estimated tokens of fragments one knowledge base search gives the model; the rest is cut.
    RETRIEVAL_MAX_CONTEXT_TOKENS: variable(
      int(200, 8000).default(DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS),
    ),
    // Denominator of `contextUsedPercent` in the turn usage; nothing enforces it.
    CONTEXT_BUDGET_TOKENS: variable(int(1000, 1000000).default(12000)),
    // Input and output tokens the agent's model replies of one turn may use. At or over it the
    // agent calls the model no more and the turn ends with a fixed text and needsHuman.
    RUN_TOKEN_BUDGET: variable(int(1000, 1000000).default(60000)),
    // Input and output tokens of model calls a tenant may use in one UTC day; 0 turns the check
    // off. At or over it, requests that start new work get 429 BUDGET_EXCEEDED. A soft limit: it
    // is checked when a request comes in, so a run in progress may pass it.
    TENANT_DAILY_TOKEN_BUDGET: variable(int(0).default(0)),
    // Refund amounts go to `integer` columns (migration 004): above PG_INT_MAX the INSERT overflows.
    REFUND_AUTO_APPROVE_LIMIT_MINOR: variable(int(0, PG_INT_MAX).default(10000)),
    REFUND_MAX_AMOUNT_MINOR: variable(int(1, PG_INT_MAX).default(100000)),
    // A pending approval older than this many hours expires: a decision on it rejects the call.
    APPROVAL_TTL_HOURS: variable(int(1, 8760).default(168)),
    // Requests per user and minute to endpoints that run the model or a graph; more get 429.
    RATE_LIMIT_PER_MINUTE: variable(int(1, 10000).default(20)),
    // Triage of a ticket in one of these categories or priorities ends with escalation.
    TRIAGE_ESCALATE_CATEGORIES: variable(csvEnum(TRIAGE_CATEGORIES, "refund")),
    TRIAGE_ESCALATE_PRIORITIES: variable(csvEnum(TRIAGE_PRIORITIES, "high,urgent")),
    // Tenant of the seed tickets in the in-memory ticket repository.
    // A request with another x-tenant-id does not see them.
    SEED_TENANT_ID: variable(z.string().regex(ID_SEGMENT).default("t1")),
    // Origins a browser may let read the API's responses (CORS). Empty: no CORS headers at all,
    // the API is for servers only.
    CORS_ALLOWED_ORIGINS: variable(csvOrigins()),
  })
  // Zod skips this refinement while any single field is invalid, so cross-field
  // problems show up only once the field errors are fixed.
  .superRefine((env, ctx) => {
    // Unset SUMMARY_MODEL and JUDGE_MODEL mean MODEL, so checking the set ones is enough.
    const usedProviders = new Set<ModelProvider>();
    for (const key of MODEL_KEYS) {
      const spec = env[key];
      if (spec === undefined) continue;
      const provider = spec.slice(0, spec.indexOf(":"));
      if (!isModelProvider(provider)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `has unknown provider; use one of ${PROVIDER_NAMES.join(", ")}`,
        });
        continue;
      }
      usedProviders.add(provider);
      if (key === "EMBEDDING_MODEL" && !MODEL_PROVIDERS[provider].embeddings) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `provider has no embeddings; use one of ${EMBEDDING_PROVIDER_NAMES.join(", ")}`,
        });
      }
    }
    if (env.NODE_ENV !== "test") {
      // Provider names come from the registry, never from input.
      for (const provider of usedProviders) {
        const { apiKeyVar } = MODEL_PROVIDERS[provider];
        if (env[apiKeyVar] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [apiKeyVar],
            message: `is required for provider ${provider}`,
          });
        }
      }
    }
    if (env.LANGSMITH_TRACING && env.LANGSMITH_API_KEY === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["LANGSMITH_API_KEY"],
        message: "is required when LANGSMITH_TRACING is true",
      });
    }
    if (!env.LANGSMITH_TRACING) {
      for (const alias of TRACING_ALIASES) {
        if (env[alias] === "true") {
          ctx.addIssue({
            code: "custom",
            path: [alias],
            message:
              "is true while LANGSMITH_TRACING is not: LangChain would trace without the anonymizer; set LANGSMITH_TRACING=true or remove it",
          });
        }
      }
    }
    if (env.PERSISTENCE === "postgres" && env.DATABASE_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "is required when PERSISTENCE is postgres",
      });
    }
    if (env.PERSISTENCE === "memory" && env.NODE_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        path: ["PERSISTENCE"],
        message: "must be postgres in production: memory loses conversations on restart",
      });
    }
    // The agent's model call with every retry and the fallback model must end before the run's
    // time limit, or RUN_TIMEOUT cuts it and the fallback never answers. Numbers only: no input.
    const worstCaseMs = worstCaseModelCallMs({
      modelTimeoutMs: env.MODEL_TIMEOUT_MS,
      fallbackTimeoutMs:
        env.FALLBACK_MODEL === undefined ? null : (env.FALLBACK_TIMEOUT_MS ?? env.MODEL_TIMEOUT_MS),
    });
    if (worstCaseMs > env.RUN_TIMEOUT_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["MODEL_TIMEOUT_MS"],
        message: `worst-case model call with retries and fallback takes ${Math.ceil(worstCaseMs)} ms, more than RUN_TIMEOUT_MS ${env.RUN_TIMEOUT_MS} ms; lower MODEL_TIMEOUT_MS or FALLBACK_TIMEOUT_MS, or raise RUN_TIMEOUT_MS`,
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

/**
 * Parsed env with SUMMARY_MODEL and JUDGE_MODEL resolved to MODEL, and role timeouts resolved
 * to MODEL_TIMEOUT_MS, when unset.
 */
export type Env = Omit<
  z.output<typeof envSchema>,
  | (typeof TRACING_ALIASES)[number]
  | "SUMMARY_MODEL"
  | "JUDGE_MODEL"
  | "SUMMARY_TIMEOUT_MS"
  | "FALLBACK_TIMEOUT_MS"
  | "JUDGE_TIMEOUT_MS"
> & {
  SUMMARY_MODEL: string;
  JUDGE_MODEL: string;
  SUMMARY_TIMEOUT_MS: number;
  FALLBACK_TIMEOUT_MS: number;
  JUDGE_TIMEOUT_MS: number;
};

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
  const key = issue.path[0];
  switch (issue.code) {
    case "invalid_type":
      return issue.expected === "int" ? "must be an integer" : `must be a ${issue.expected}`;
    case "too_small":
      return issue.origin === "string"
        ? `must be at least ${issue.minimum} characters`
        : `must be >= ${issue.minimum}`;
    case "too_big":
      if (issue.origin === "string") return `must be at most ${issue.maximum} characters`;
      if (key === "EMBEDDING_DIMENSIONS") {
        return `must be <= ${issue.maximum} (pgvector HNSW index limit)`;
      }
      if (key === "REFUND_AUTO_APPROVE_LIMIT_MINOR" || key === "REFUND_MAX_AMOUNT_MINOR") {
        return `must be <= ${issue.maximum} (Postgres integer column)`;
      }
      return `must be <= ${issue.maximum}`;
    case "invalid_format":
      if (issue.format === "regex" && key === "INDEX_VERSION") {
        return `must match ${INDEX_VERSION_PATTERN.source}`;
      }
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
  if (result.success) {
    const { LANGSMITH_TRACING_V2, LANGCHAIN_TRACING_V2, LANGCHAIN_TRACING, ...data } = result.data;
    return {
      ...data,
      SUMMARY_MODEL: data.SUMMARY_MODEL ?? data.MODEL,
      JUDGE_MODEL: data.JUDGE_MODEL ?? data.MODEL,
      SUMMARY_TIMEOUT_MS: data.SUMMARY_TIMEOUT_MS ?? data.MODEL_TIMEOUT_MS,
      FALLBACK_TIMEOUT_MS: data.FALLBACK_TIMEOUT_MS ?? data.MODEL_TIMEOUT_MS,
      JUDGE_TIMEOUT_MS: data.JUDGE_TIMEOUT_MS ?? data.MODEL_TIMEOUT_MS,
    };
  }
  const issues = result.error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    const raw = source[path];
    const isMissing = issue.code !== "custom" && (raw === undefined || raw === "");
    return `${path}: ${describeIssue(issue, isMissing)}`;
  });
  throw new ConfigError(issues);
}
