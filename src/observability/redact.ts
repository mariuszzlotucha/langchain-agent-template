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

/**
 * Regex sources (no flags) of the PII types the built-in rules lack: one source for `redactText`
 * and for the detectors of `PiiRedaction` (`src/middleware/pii-redaction.ts`), which compiles
 * them with `g` only, so letter case is spelled out (`[Pp][Ll]`). `nrbPl` is the 26-digit account
 * number without the `PL` prefix; it runs before the card rule, which would match its digits.
 * The phone rule takes `+48`, `0048` or `48` before 9 digits, with or without a separator, and
 * also matches any 9-digit number, e.g. the amount in `100 000 000 zł`. Digits right after a
 * letter, digit, `_` or `-` do not start a number, so ticket ids such as `T-123456789` pass
 * unchanged (`\b` alone would match after `-`). Landline numbers (`22 123 45 67`) are not matched.
 */
export const PII_PATTERNS: {
  readonly ibanPl: string;
  readonly nrbPl: string;
  readonly phonePl: string;
} = {
  ibanPl: String.raw`\b[Pp][Ll]\d{2}(?:[\s-]?\d{4}){6}\b`,
  nrbPl: String.raw`\b\d{2}(?:[\s-]?\d{4}){6}\b`,
  phonePl: String.raw`(?:\+48[\s-]?|(?<![\w-])(?:00)?48[\s-]?|(?<![\w-]))\d{3}[\s-]?\d{3}[\s-]?\d{3}\b`,
};

/**
 * PII rules in this order: IBAN and NRB run before the card rule, which would match their digits,
 * and the phone rule runs before it too, because `0048 600 700 800` has 13 digits.
 * The e-mail local part is bounded to 64 characters (RFC 5321): with `+` the rule scans to the
 * end of every word-character run from every start, which is quadratic. A longer local part
 * keeps its first characters; the last 64 and the domain are masked.
 */
const PII_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]"],
  [new RegExp(PII_PATTERNS.ibanPl, "g"), "[IBAN]"],
  [new RegExp(PII_PATTERNS.nrbPl, "g"), "[IBAN]"],
  [new RegExp(PII_PATTERNS.phonePl, "g"), "[PHONE]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[CARD]"],
];

/**
 * Longer text is cut before masking: the e-mail rule and some `langsmith` secret rules are
 * quadratic, so a long run of word characters would block the event loop for seconds.
 */
export const MAX_REDACT_CHARS = 20_000;

/**
 * The one place that masks text for traces and logs: secrets first (`[SECRET_DETECTED]`),
 * then e-mail, PL IBAN and NRB, phone and card numbers. Text longer than `MAX_REDACT_CHARS` is cut to
 * that length and ends with `[TRUNCATED]`.
 */
export function redactText(text: string): string {
  let result =
    text.length > MAX_REDACT_CHARS ? `${text.slice(0, MAX_REDACT_CHARS)}[TRUNCATED]` : text;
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

/**
 * Name of an invalid-arguments error and the paths of its Zod issues, without messages or values.
 * Looks for `issues` on the error, its `toolError` (`ToolInvocationError`) and their `cause`. In
 * `@langchain/core` 1.x the parsing error carries no issues (only a message), so usually only the
 * name is logged.
 */
export function describeInvalidArgumentsForLog(error: unknown): {
  name: string;
  issuePaths?: string[];
} {
  const name = error instanceof Error ? error.name : "NonError";
  const seen = new Set<unknown>();
  const queue: unknown[] = [error];
  while (queue.length > 0) {
    const current = queue.shift();
    if (typeof current !== "object" || current === null || seen.has(current)) continue;
    seen.add(current);
    const { issues, toolError, cause } = current as {
      issues?: unknown;
      toolError?: unknown;
      cause?: unknown;
    };
    if (Array.isArray(issues)) {
      const issuePaths = issues.flatMap((issue: unknown) => {
        const path = (issue as { path?: unknown } | null)?.path;
        return Array.isArray(path) ? [path.map(String).join(".")] : [];
      });
      return { name, issuePaths };
    }
    queue.push(toolError, cause);
  }
  return { name };
}
