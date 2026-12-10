import { Counter, collectDefaultMetrics, Histogram, Registry } from "prom-client";
import type { MetricEvent, Metrics } from "../ports/metrics.js";

/** Buckets of every duration histogram, in seconds. */
const DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 40, 80];

const seconds = (ms: number): number => ms / 1000;

/** Names of the metrics this adapter defines; default process metrics come on top. */
export const METRIC_NAMES = [
  "http_request_duration_seconds",
  "agent_turn_duration_seconds",
  "agent_time_to_first_event_seconds",
  "llm_call_duration_seconds",
  "llm_tokens_total",
  "llm_usage_missing_total",
  "llm_cost_usd_total",
  "llm_price_missing_total",
  "retrieval_total",
  "retrieval_duration_seconds",
  "structured_output_total",
  "agent_answers_total",
  "circuit_breaker_transitions_total",
  "budget_exceeded_total",
  "prompt_leak_total",
] as const;

type MetricName = (typeof METRIC_NAMES)[number];

/**
 * Prometheus metrics in a registry of their own, so two cores (e.g. in tests) never share or
 * clash on a metric. Events carry ms; metrics are in seconds.
 */
export class PrometheusMetrics implements Metrics {
  readonly #registry = new Registry();
  readonly #http: Histogram<"method" | "route" | "status_code">;
  readonly #turn: Histogram<"agent" | "outcome">;
  readonly #firstEvent: Histogram<"agent">;
  readonly #llmDuration: Histogram<"provider" | "model" | "outcome">;
  readonly #llmTokens: Counter<"provider" | "model" | "kind">;
  readonly #llmUsageMissing: Counter<"provider" | "model">;
  readonly #llmCost: Counter<"provider" | "model">;
  readonly #llmPriceMissing: Counter<"provider" | "model">;
  readonly #retrieval: Counter<"status" | "mode">;
  readonly #retrievalDuration: Histogram<"mode">;
  readonly #structuredOutput: Counter<"agent" | "outcome">;
  readonly #answers: Counter<"agent" | "needs_human">;
  readonly #circuitTransitions: Counter<"label" | "to">;
  readonly #budgetExceeded: Counter<"scope">;
  readonly #promptLeak: Counter<"agent">;

  constructor() {
    collectDefaultMetrics({ register: this.#registry });
    const registers = [this.#registry];
    const histogram = <T extends string>(name: MetricName, help: string, labelNames: T[]) =>
      new Histogram<T>({ name, help, labelNames, buckets: DURATION_BUCKETS, registers });
    const counter = <T extends string>(name: MetricName, help: string, labelNames: T[]) =>
      new Counter<T>({ name, help, labelNames, registers });

    this.#http = histogram("http_request_duration_seconds", "HTTP request duration", [
      "method",
      "route",
      "status_code",
    ]);
    this.#turn = histogram("agent_turn_duration_seconds", "Agent turn duration", [
      "agent",
      "outcome",
    ]);
    this.#firstEvent = histogram(
      "agent_time_to_first_event_seconds",
      "Time from request start to the first stream event of a turn",
      ["agent"],
    );
    this.#llmDuration = histogram("llm_call_duration_seconds", "Model call duration", [
      "provider",
      "model",
      "outcome",
    ]);
    this.#llmTokens = counter("llm_tokens_total", "Model tokens by kind", [
      "provider",
      "model",
      "kind",
    ]);
    this.#llmUsageMissing = counter(
      "llm_usage_missing_total",
      "Successful model calls without usage metadata",
      ["provider", "model"],
    );
    this.#llmCost = counter("llm_cost_usd_total", "Estimated model cost in USD", [
      "provider",
      "model",
    ]);
    this.#llmPriceMissing = counter(
      "llm_price_missing_total",
      "Model calls with usage but no price in the price table",
      ["provider", "model"],
    );
    this.#retrieval = counter("retrieval_total", "Knowledge base searches by result", [
      "status",
      "mode",
    ]);
    this.#retrievalDuration = histogram(
      "retrieval_duration_seconds",
      "Knowledge base search duration",
      ["mode"],
    );
    this.#structuredOutput = counter(
      "structured_output_total",
      "Structured answers by first-try validity",
      ["agent", "outcome"],
    );
    this.#answers = counter("agent_answers_total", "Agent answers by escalation to a human", [
      "agent",
      "needs_human",
    ]);
    this.#circuitTransitions = counter(
      "circuit_breaker_transitions_total",
      "State changes of the model circuit breaker by model label and target state",
      ["label", "to"],
    );
    this.#budgetExceeded = counter(
      "budget_exceeded_total",
      "Times a token budget stopped work, by scope (one run or a tenant's day)",
      ["scope"],
    );
    this.#promptLeak = counter(
      "prompt_leak_total",
      "Turns that leaked the prompt canary in the stream or the answer, by agent",
      ["agent"],
    );
  }

  record(event: MetricEvent): void {
    switch (event.type) {
      case "http_request":
        this.#http.observe(
          { method: event.method, route: event.route, status_code: String(event.statusCode) },
          seconds(event.durationMs),
        );
        return;
      case "agent_turn":
        this.#turn.observe(
          { agent: event.agent, outcome: event.outcome },
          seconds(event.durationMs),
        );
        if (event.timeToFirstEventMs !== null)
          this.#firstEvent.observe({ agent: event.agent }, seconds(event.timeToFirstEventMs));
        return;
      case "model_call": {
        const labels = { provider: event.provider, model: event.model };
        this.#llmDuration.observe({ ...labels, outcome: event.outcome }, seconds(event.durationMs));
        if (event.usage !== null) {
          this.#llmTokens.inc({ ...labels, kind: "input" }, event.usage.inputTokens);
          this.#llmTokens.inc({ ...labels, kind: "output" }, event.usage.outputTokens);
          this.#llmTokens.inc({ ...labels, kind: "cache_read" }, event.usage.cacheReadTokens);
          if (event.costUsd === null) this.#llmPriceMissing.inc(labels);
        } else if (event.outcome === "ok") {
          this.#llmUsageMissing.inc(labels);
        }
        if (event.costUsd !== null) this.#llmCost.inc(labels, event.costUsd);
        return;
      }
      case "retrieval":
        this.#retrieval.inc({ status: event.status, mode: event.mode });
        this.#retrievalDuration.observe({ mode: event.mode }, seconds(event.durationMs));
        return;
      case "structured_output":
        this.#structuredOutput.inc({ agent: event.agent, outcome: event.outcome });
        return;
      case "answer":
        this.#answers.inc({ agent: event.agent, needs_human: String(event.needsHuman) });
        return;
      case "circuit_transition":
        this.#circuitTransitions.inc({ label: event.label, to: event.to });
        return;
      case "budget_exceeded":
        this.#budgetExceeded.inc({ scope: event.scope });
        return;
      case "prompt_leak":
        this.#promptLeak.inc({ agent: event.agent });
        return;
    }
  }

  async render(): Promise<{ contentType: string; body: string }> {
    return { contentType: this.#registry.contentType, body: await this.#registry.metrics() };
  }

  /**
   * Empties the registry, so `render` gives nothing and the metrics can be collected. prom-client
   * 15.1.3 has no API to stop `collectDefaultMetrics`: its `monitorEventLoopDelay` histogram and
   * GC `PerformanceObserver` are local to the library (`lib/metrics/eventLoopLag.js`, `gc.js`) and
   * keep running until the process ends. Neither keeps the event loop alive.
   */
  close(): void {
    this.#registry.clear();
  }
}
