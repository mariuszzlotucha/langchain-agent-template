import { hmacId } from "./redact.js";

/** What `maskCanary` puts in place of the canary. */
export const CANARY_MASK = "[CANARY]";

/**
 * The prompt canary: a marker in the agent's system prompt that never appears in a legitimate
 * answer. Stable for one `REDACTION_HMAC_SECRET`, so the core computes it once. It holds only
 * `[h_0-9a-f]`, so JSON never escapes it and a log line can be masked as text.
 */
export function promptCanary(secret: string): string {
  return hmacId("prompt-canary", secret);
}

/** `text` with every occurrence of `canary` replaced by `CANARY_MASK`. */
export function maskCanary(text: string, canary: string): string {
  return text.replaceAll(canary, CANARY_MASK);
}
