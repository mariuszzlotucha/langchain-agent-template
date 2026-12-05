import { createHmac } from "node:crypto";
import { DEFAULT_SECRET_RULES, SECRET_PLACEHOLDER } from "langsmith/anonymizer";

/** Secret rules from `langsmith/anonymizer`, compiled once and forced global. */
const SECRET_RULES: ReadonlyArray<readonly [RegExp, string]> = DEFAULT_SECRET_RULES.map(
  ({ pattern, replace }) => {
    const regex =
      typeof pattern === "string"
        ? new RegExp(pattern, "g")
        : pattern.flags.includes("g")
          ? pattern
          : new RegExp(pattern.source, `${pattern.flags}g`);
    return [regex, replace ?? SECRET_PLACEHOLDER] as const;
  },
);

/** PII rules in this order: IBAN runs before the card rule, which would match its digits. */
const PII_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]"],
  [/\bPL\d{2}(?:\s?\d{4}){6}\b/g, "[IBAN]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[CARD]"],
  [/(?:\+48[\s-]?)?\b\d{3}[\s-]?\d{3}[\s-]?\d{3}\b/g, "[PHONE]"],
];

/**
 * The one place that masks text for traces and logs: secrets first (`[SECRET_DETECTED]`),
 * then e-mail, PL IBAN, card and phone numbers.
 */
export function redactText(text: string): string {
  let result = text;
  for (const [regex, replacement] of SECRET_RULES) result = result.replace(regex, replacement);
  for (const [regex, replacement] of PII_RULES) result = result.replace(regex, replacement);
  return result;
}

/** Stable pseudonymous id: `"h_"` plus the first 32 hex chars of HMAC-SHA256. */
export function hmacId(value: string, secret: string): string {
  return `h_${createHmac("sha256", secret).update(value).digest("hex").slice(0, 32)}`;
}

const MAX_LOG_MESSAGE_CHARS = 500;

export interface ErrorLogFields {
  name: string;
  code?: string;
  status?: number;
  message: string;
  /** Redacted; log it only at `debug`. */
  stack?: string;
}

/** Error fields safe to log: the message and stack pass through `redactText`. */
export function describeErrorForLog(error: unknown): ErrorLogFields {
  if (!(error instanceof Error)) {
    return {
      name: "NonError",
      message: redactText(String(error)).slice(0, MAX_LOG_MESSAGE_CHARS),
    };
  }
  const { code, status } = error as { code?: unknown; status?: unknown };
  return {
    name: error.name,
    ...(typeof code === "string" || typeof code === "number" ? { code: String(code) } : {}),
    ...(typeof status === "number" ? { status } : {}),
    message: redactText(error.message).slice(0, MAX_LOG_MESSAGE_CHARS),
    ...(error.stack === undefined ? {} : { stack: redactText(error.stack) }),
  };
}
