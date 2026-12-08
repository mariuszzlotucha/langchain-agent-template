const DAY_MS = 24 * 60 * 60 * 1000;

/** Key of the UTC day of `date` (`YYYY-MM-DD`): one `usage_daily` row per tenant and key. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Whole seconds from `date` to the next midnight UTC, rounded up: 1 to 86400, so a client that
 * waits this long is in the next UTC day.
 */
export function secondsUntilNextUtcDay(date: Date): number {
  const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.ceil((dayStart + DAY_MS - date.getTime()) / 1000);
}
