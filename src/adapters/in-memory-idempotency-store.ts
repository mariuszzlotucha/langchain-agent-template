import {
  IDEMPOTENCY_TTL_MS,
  type IdempotencyBegin,
  type IdempotencyStore,
} from "../ports/idempotency-store.js";

type IdempotencyEntry = { requestHash: string; createdAt: number } & (
  | { state: "in_progress" }
  | { state: "completed"; statusCode: number; response: unknown }
);

/** Idempotency for one process: two app instances do not see each other's keys. */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  readonly #entries = new Map<string, IdempotencyEntry>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  async begin(tenantId: string, key: string, requestHash: string): Promise<IdempotencyBegin> {
    const id = entryId(tenantId, key);
    const now = this.#now();
    const current = this.#entries.get(id);
    if (current === undefined || now - current.createdAt > IDEMPOTENCY_TTL_MS) {
      this.#entries.set(id, { requestHash, createdAt: now, state: "in_progress" });
      return { kind: "new" };
    }
    if (current.requestHash !== requestHash) return { kind: "mismatch" };
    if (current.state === "in_progress") return { kind: "in_progress" };
    return { kind: "completed", statusCode: current.statusCode, response: current.response };
  }

  async complete(
    tenantId: string,
    key: string,
    statusCode: number,
    response: unknown,
  ): Promise<void> {
    const id = entryId(tenantId, key);
    const current = this.#entries.get(id);
    // Only an entry in progress takes the result; a late complete leaves a stored one alone.
    if (current?.state !== "in_progress") return;
    this.#entries.set(id, {
      requestHash: current.requestHash,
      createdAt: current.createdAt,
      state: "completed",
      statusCode,
      response,
    });
  }

  async abandon(tenantId: string, key: string): Promise<void> {
    const id = entryId(tenantId, key);
    if (this.#entries.get(id)?.state === "in_progress") this.#entries.delete(id);
  }

  /** Same age test as `begin`: an entry exactly `IDEMPOTENCY_TTL_MS` old still counts. */
  async purgeExpired(): Promise<number> {
    const now = this.#now();
    let deleted = 0;
    for (const [id, entry] of this.#entries) {
      if (now - entry.createdAt > IDEMPOTENCY_TTL_MS) {
        this.#entries.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }
}

/** One map key per pair; JSON keeps `("a:b", "c")` apart from `("a", "b:c")`. */
const entryId = (tenantId: string, key: string): string => JSON.stringify([tenantId, key]);
