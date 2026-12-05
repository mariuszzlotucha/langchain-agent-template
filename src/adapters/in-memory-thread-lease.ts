import { randomUUID } from "node:crypto";
import type { LeaseHandle, ThreadLease } from "../ports/thread-lease.js";

interface LeaseEntry {
  owner: string;
  expiresAt: number;
}

/** Lease for one process: two app instances do not see each other's leases. */
export class InMemoryThreadLease implements ThreadLease {
  readonly #entries = new Map<string, LeaseEntry>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** Takes over only an expired entry; an unexpired one gives `null`. */
  async acquire(threadId: string, ttlMs: number): Promise<LeaseHandle | null> {
    const now = this.#now();
    const current = this.#entries.get(threadId);
    if (current !== undefined && current.expiresAt > now) return null;
    const owner = randomUUID();
    this.#entries.set(threadId, { owner, expiresAt: now + ttlMs });
    return {
      // Deletes only its own entry: a stale handle never frees a lease taken over after expiry.
      release: async () => {
        if (this.#entries.get(threadId)?.owner === owner) this.#entries.delete(threadId);
      },
    };
  }
}
