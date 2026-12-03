import { MODEL_PROVIDERS } from "../models/providers.js";
import { type Env, envSchema } from "./env.js";

// Provider keys come from the registry, so a new provider's key is never printed in plain text.
const SECRET_KEYS: ReadonlySet<keyof Env> = new Set<keyof Env>([
  ...Object.values(MODEL_PROVIDERS).map((provider) => provider.apiKeyVar),
  "LANGSMITH_API_KEY",
  "API_KEY",
  "REDACTION_HMAC_SECRET",
]);

/** Drops credentials; keeps the query unless a key mentions a password (password, sslpassword). */
function redactDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  const credentials = url.username !== "" || url.password !== "" ? "***@" : "";
  const hasPassword = [...url.searchParams.keys()].some((key) => /pass/i.test(key));
  const query = hasPassword ? "" : url.search;
  return `${url.protocol}//${credentials}${url.host}${url.pathname}${query}`;
}

/** Configuration for the startup log: secrets become "set" or "missing", unset options "none". */
export function buildStartupSummary(env: Env): Record<string, string | number | boolean> {
  const summary: Record<string, string | number | boolean> = {};
  // Schema keys, not Object.keys(env): an unset optional variable is absent from env.
  for (const key of Object.keys(envSchema.shape) as (keyof Env)[]) {
    const value = env[key];
    if (SECRET_KEYS.has(key)) {
      summary[key] = value === undefined ? "missing" : "set";
    } else if (key === "DATABASE_URL") {
      summary[key] = redactDatabaseUrl(env.DATABASE_URL);
    } else {
      summary[key] = value ?? "none";
    }
  }
  return summary;
}
