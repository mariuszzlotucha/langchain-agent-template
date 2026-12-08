import { createMiddleware } from "langchain";
import { toAppError } from "../errors/app-error.js";
import type { Clock } from "../ports/clock.js";

export type CircuitState = "closed" | "open" | "half_open";

/**
 * Name of a circuit in `onTransition`. A closed set, because it is a metric label: the agent's
 * main model, its fallback model, and any other model instance.
 */
export type CircuitLabel = "primary" | "fallback" | "unknown";

/**
 * Thrown instead of calling the model while its circuit is open, and for every call but the probe
 * in `half_open`. `toAppError` matches it by `name` and gives `UPSTREAM_UNAVAILABLE`.
 */
export class CircuitOpenError extends Error {
  override readonly name = "CircuitOpenError";
}

export interface CircuitOptions {
  /** Failures in a row that open the circuit. */
  failureThreshold: number;
  /** How long an open circuit rejects calls before it lets one probe through. */
  openMs: number;
  clock: Clock;
  /** Default: `isModelFailure`. An exception it throws makes the result neutral. */
  isFailure?: (error: unknown) => boolean;
  /** Gets every state change. An exception it throws is swallowed. */
  onTransition?: (event: { label: CircuitLabel; to: CircuitState }) => void;
}

export interface Circuit {
  /**
   * Runs `call` under the circuit of `key`, or throws `CircuitOpenError` without calling it.
   * `label` names the circuit in `onTransition`. An error caught after `options.signal` was
   * aborted is neutral: the run ended, the provider did not fail.
   */
  run<T>(
    key: object,
    label: CircuitLabel,
    call: () => Promise<T>,
    options?: { signal?: AbortSignal | undefined },
  ): Promise<T>;
  /** The stored state (`closed` for an unknown key). It does not look at the clock. */
  state(key: object): CircuitState;
}

/**
 * A failure of the provider: `toAppError` gives `UPSTREAM_UNAVAILABLE` (429, 5xx, connection
 * error) or `RUN_TIMEOUT` (timeout of a model attempt). A timeout of the whole run has the same
 * code; `run` tells them apart by the run's signal before it asks this predicate.
 */
export function isModelFailure(error: unknown): boolean {
  const code = toAppError(error).code;
  return code === "UPSTREAM_UNAVAILABLE" || code === "RUN_TIMEOUT";
}

interface CircuitEntry {
  state: CircuitState;
  /** Grows by one on every state change; a call acts on the state only in the period it began in. */
  period: number;
  /** Failures in a row in the current `closed` period. */
  failures: number;
  /** Clock time (ms) of the last change to `open`. */
  openedAt: number;
  /** A probe is in flight in the current `half_open` period. */
  probing: boolean;
}

/**
 * Circuit breaker with one state per key, kept in a `WeakMap`, so the state goes away with the key
 * (a model instance).
 *
 * - `closed`: a success resets the failure count, a failure raises it, and `failureThreshold`
 *   failures in a row open the circuit.
 * - `open`: calls end with `CircuitOpenError` until `openMs` passed since the opening. The first
 *   call after that moves the circuit to `half_open` and is the probe. So is a call at a clock
 *   time before the opening: the wall clock went back, and one probe costs less than a circuit
 *   that stays open for as long as the clock was moved.
 * - `half_open`: one probe at a time, other calls end with `CircuitOpenError`. A successful probe
 *   closes the circuit, a failed one opens it for another `openMs`.
 *
 * An error that is not a failure (the run's signal is aborted, `isFailure` says no or throws) is
 * neutral: it leaves the count as it is, and in `half_open` it frees the probe slot without a
 * state change, so the next call is the probe. Otherwise a probe the client aborted would block
 * the circuit in `half_open` for good. The error of `call` is always rethrown unchanged.
 *
 * Every state change starts a new period. A call changes the state only when the period is still
 * the one it began in; the name of the state is not enough, because a slow call that began in
 * `closed` may end after a full cycle back to `closed`. So a late result neither closes an open
 * circuit, nor moves its opening time, nor counts in a later `closed` period, nor frees the slot
 * of a probe: only the probe can close the circuit.
 */
export function createCircuit(options: CircuitOptions): Circuit {
  const { failureThreshold, openMs, clock } = options;
  const isFailure = options.isFailure ?? isModelFailure;
  const entries = new WeakMap<object, CircuitEntry>();

  const entryFor = (key: object): CircuitEntry => {
    let entry = entries.get(key);
    if (entry === undefined) {
      entry = { state: "closed", period: 0, failures: 0, openedAt: 0, probing: false };
      entries.set(key, entry);
    }
    return entry;
  };

  /** The run was aborted, or the predicate says no. A predicate that throws must not hold a probe. */
  const isNeutral = (error: unknown, signal: AbortSignal | undefined): boolean => {
    if (signal?.aborted === true) return true;
    try {
      return !isFailure(error);
    } catch {
      return true;
    }
  };

  const transition = (entry: CircuitEntry, label: CircuitLabel, to: CircuitState): void => {
    entry.state = to;
    entry.period += 1;
    entry.failures = 0;
    entry.probing = false;
    if (to === "open") entry.openedAt = clock.now().getTime();
    try {
      options.onTransition?.({ label, to });
    } catch {
      // Metrics and logs must not fail a model call.
    }
  };

  return {
    async run(key, label, call, runOptions) {
      const entry = entryFor(key);
      if (entry.state === "open") {
        const sinceOpening = clock.now().getTime() - entry.openedAt;
        if (sinceOpening >= 0 && sinceOpening < openMs) {
          throw new CircuitOpenError(`Circuit open: ${label}`);
        }
        transition(entry, label, "half_open");
      }
      const probe = entry.state === "half_open";
      if (probe) {
        if (entry.probing) throw new CircuitOpenError(`Circuit half-open: ${label}`);
        entry.probing = true;
      }
      const period = entry.period;
      try {
        const result = await call();
        if (entry.period === period) {
          if (probe) transition(entry, label, "closed");
          else entry.failures = 0;
        }
        return result;
      } catch (error) {
        if (entry.period !== period) throw error;
        if (isNeutral(error, runOptions?.signal)) {
          if (probe) entry.probing = false;
          throw error;
        }
        if (probe) {
          transition(entry, label, "open");
        } else {
          entry.failures += 1;
          if (entry.failures >= failureThreshold) transition(entry, label, "open");
        }
        throw error;
      }
    },
    state: (key) => entries.get(key)?.state ?? "closed",
  };
}

/**
 * Runs every model call under `circuit`, keyed by the model instance of the request, so the main
 * model and the fallback model have separate circuits. `labels` names the models for
 * `onTransition`; a model that is not there is `"unknown"`. The run's signal goes to the circuit:
 * a call that failed because the run was aborted is not a failure of the provider.
 */
export function circuitBreakerMiddleware(options: {
  circuit: Circuit;
  labels: ReadonlyMap<object, CircuitLabel>;
}) {
  return createMiddleware({
    name: "CircuitBreaker",
    wrapModelCall: (request, handler) =>
      options.circuit.run(
        request.model,
        options.labels.get(request.model) ?? "unknown",
        async () => handler(request),
        { signal: request.runtime.signal },
      ),
  });
}
