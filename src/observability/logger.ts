import { type DestinationStream, type Logger, pino } from "pino";
import type { Env } from "../config/env.js";

/** The only place that builds a pino logger: core, Nest and scripts share this configuration. */
export function createLogger(env: Pick<Env, "LOG_LEVEL">, destination?: DestinationStream): Logger {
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
    },
    destination,
  );
}
