/** Proof of an exclusive lease on one thread. A second `release` does nothing. */
export interface LeaseHandle {
  release(): Promise<void>;
}

/**
 * Exclusive lease on a thread with a TTL: one run per thread at a time. In memory for one
 * process (`InMemoryThreadLease`); `PgThreadLease` shares leases between app instances.
 */
export interface ThreadLease {
  /** A handle, or `null` when another owner holds an unexpired lease on `threadId`. */
  acquire(threadId: string, ttlMs: number): Promise<LeaseHandle | null>;
}
