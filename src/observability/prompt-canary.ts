import { hmacId } from "./redact.js";

/**
 * The `hmacId` input of the canary. The `:` keeps it outside `ID_SEGMENT`, so no `x-user-id`
 * gives a `userIdHash` equal to the canary; `v1` allows a new canary without a new secret.
 */
export const PROMPT_CANARY_LABEL = "prompt-canary:v1";

/** What `maskCanary` puts in place of the canary. */
export const CANARY_MASK = "[CANARY]";

/**
 * The prompt canary: a marker in the agent's system prompt that never appears in a legitimate
 * answer. Stable for one `REDACTION_HMAC_SECRET`, so the core computes it once. It holds only
 * `[h_0-9a-f]`, so JSON never escapes it and a log line can be masked as text.
 */
export function promptCanary(secret: string): string {
  return hmacId(PROMPT_CANARY_LABEL, secret);
}

/** `text` with every occurrence of `canary` replaced by `CANARY_MASK`. */
export function maskCanary(text: string, canary: string): string {
  return text.replaceAll(canary, CANARY_MASK);
}
