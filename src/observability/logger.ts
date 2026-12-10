import { type DestinationStream, type Logger, pino } from "pino";
import type { Env } from "../config/env.js";
import { maskCanary, promptCanary } from "./prompt-canary.js";

/**
 * The only place that builds a pino logger: core, Nest and scripts share this configuration.
 * With `REDACTION_HMAC_SECRET` every written line, child loggers too, has the prompt canary
 * masked (`maskCanary`); without it lines are written unchanged. Every production caller must
 * pass `REDACTION_HMAC_SECRET`: the optional form exists only for tests and scripts.
 */
export function createLogger(
  env: Pick<Env, "LOG_LEVEL"> & Partial<Pick<Env, "REDACTION_HMAC_SECRET">>,
  destination?: DestinationStream,
): Logger {
  const secret = env.REDACTION_HMAC_SECRET;
  const canary = secret === undefined ? undefined : promptCanary(secret);
  return pino(
    {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          // Raw user id from the API key guard: logs carry only `userIdHash`.
          'req.headers["x-user-id"]',
          "*.apiKey",
          "*.password",
          "*.secret",
        ],
        censor: "[REDACTED]",
      },
      base: { service: "langchain-agent-template" },
      ...(canary === undefined
        ? {}
        : { hooks: { streamWrite: (line: string) => maskCanary(line, canary) } }),
    },
    destination,
  );
}
