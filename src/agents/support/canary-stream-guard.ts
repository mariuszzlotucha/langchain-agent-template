/** What the conversation stream sends of the model's tokens (task 11.8). */
export interface CanaryStreamGuard {
  /** Text that is safe to send now; `""` when nothing is, and always `""` after a leak. */
  push(text: string): string;
  /** The held tail at the end of the stream, `""` after a leak. Clears the tail. */
  flush(): string;
  /** Drops the held tail without sending it (a failed model attempt); keeps `leaked`. */
  discard(): void;
  /** The streamed text contained the canary. */
  readonly leaked: boolean;
}

/**
 * Holds back streamed text that may be the start of the prompt canary, so no char of the canary
 * after its first reaches the client in `token` events. `push` appends to the held tail; when the
 * result contains the canary the guard goes silent for good, otherwise it holds the longest
 * suffix that is a proper prefix of the canary (at most `canary.length - 1` chars) and returns
 * the rest.
 */
export function createCanaryStreamGuard(canary: string): CanaryStreamGuard {
  let held = "";
  let leaked = false;
  return {
    push(text: string): string {
      if (leaked) return "";
      const buffer = held + text;
      if (buffer.includes(canary)) {
        leaked = true;
        held = "";
        return "";
      }
      let keep = Math.min(buffer.length, canary.length - 1);
      while (keep > 0 && !buffer.endsWith(canary.slice(0, keep))) keep--;
      held = buffer.slice(buffer.length - keep);
      return buffer.slice(0, buffer.length - keep);
    },
    flush(): string {
      const tail = held;
      held = "";
      return tail;
    },
    discard(): void {
      held = "";
    },
    get leaked() {
      return leaked;
    },
  };
}
