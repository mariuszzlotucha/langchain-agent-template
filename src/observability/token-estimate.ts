/**
 * Rough token count: one token per four characters, rounded up. Only where precision is not
 * needed (context budget of retrieval, estimated composition of the model input); the model's
 * own `usage_metadata` stays the source of the real counts.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
