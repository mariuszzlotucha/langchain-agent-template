/** Token counts of one model call. `cacheReadTokens` are part of `inputTokens`. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

/** How an agent turn ended. `aborted` is only `RUN_ABORTED`; a timeout is `error`. */
export type TurnOutcome = "final" | "approval_required" | "error" | "aborted";

/** Whether the structured answer came on the first try, after a retry, or not at all. */
export type StructuredOutputOutcome = "valid_first_try" | "valid_after_retry" | "missing";

/**
 * One measurement of the core. Labels are bounded values only (route pattern, model spec from
 * env, fixed enums): never a tenant, user, conversation, thread or ticket id. Times are in ms.
 */
export type MetricEvent =
  | { type: "http_request"; method: string; route: string; statusCode: number; durationMs: number }
  | {
      type: "agent_turn";
      agent: "support" | "triage";
      outcome: TurnOutcome;
      durationMs: number;
      timeToFirstEventMs: number | null;
    }
  | {
      type: "model_call";
      provider: string;
      model: string;
      outcome: "ok" | "error";
      durationMs: number;
      usage: ModelUsage | null;
      costUsd: number | null;
    }
  | {
      type: "retrieval";
      status: "ok" | "no_relevant_context" | "error";
      mode: "dense";
      durationMs: number;
    }
  | { type: "structured_output"; agent: "support"; outcome: StructuredOutputOutcome }
  | { type: "answer"; agent: "support"; needsHuman: boolean }
  /** A turn that leaked the prompt canary (task 11.8) in the stream or the answer. */
  | { type: "prompt_leak"; agent: "support" }
  /** State change of a model circuit. `label` is a closed set, so the metric label stays bounded. */
  | {
      type: "circuit_transition";
      label: "primary" | "fallback" | "unknown";
      to: "closed" | "open" | "half_open";
    }
  /**
   * A token budget stopped work: `run` is the budget of one agent turn (`RUN_TOKEN_BUDGET`),
   * `tenant_day` the daily budget of a tenant. No tenant label: the log line carries the tenant.
   */
  | { type: "budget_exceeded"; scope: "run" | "tenant_day" };

/**
 * Metrics sink of the core. `render` gives the scrape body of `GET /metrics`; a sink without it
 * (e.g. a test fake) makes the endpoint answer 404. `close` releases what the sink holds; the core
 * calls it only for the sink it created itself, never for an override.
 */
export interface Metrics {
  record(event: MetricEvent): void;
  render?(): Promise<{ contentType: string; body: string }>;
  close?(): Promise<void> | void;
}
