import type { RefundPolicy } from "../domain/refund.js";
import type { Env } from "./env.js";

/** Refund limits from env; `loadEnv` already checks that the auto limit does not exceed the max. */
export function refundPolicyFrom(
  env: Pick<Env, "REFUND_AUTO_APPROVE_LIMIT_MINOR" | "REFUND_MAX_AMOUNT_MINOR">,
): RefundPolicy {
  return {
    autoApproveLimitMinor: env.REFUND_AUTO_APPROVE_LIMIT_MINOR,
    maxAmountMinor: env.REFUND_MAX_AMOUNT_MINOR,
  };
}
