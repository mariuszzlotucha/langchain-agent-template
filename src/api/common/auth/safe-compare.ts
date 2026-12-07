import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * Compares two secrets in constant time. Digests of both values have equal lengths, so neither a
 * throw nor timing reveals the length of the expected value.
 */
export function timingSafeEqualText(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}
