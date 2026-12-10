import { describe, expect, it } from "vitest";
import { METRIC_NAMES, PrometheusMetrics } from "../../../src/adapters/prometheus-metrics.js";

describe("PrometheusMetrics", () => {
  it("renders an http_request as a histogram with method, route and status code", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({
      type: "http_request",
      method: "GET",
      route: "/v1/health",
      statusCode: 200,
      durationMs: 30,
    });

    const { contentType, body } = await metrics.render();

    expect(contentType).toContain("text/plain");
    expect(body).toContain(
      'http_request_duration_seconds_bucket{le="0.05",method="GET",route="/v1/health",status_code="200"} 1',
    );
    expect(body).toContain(
      'http_request_duration_seconds_count{method="GET",route="/v1/health",status_code="200"} 1',
    );
  });

  it("names every metric of the plan", () => {
    expect([...METRIC_NAMES].sort()).toEqual(
      [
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
      ].sort(),
    );
  });

  it("renders every metric name and default process metrics", async () => {
    const { body } = await new PrometheusMetrics().render();
    for (const name of METRIC_NAMES) expect(body).toContain(`# TYPE ${name} `);
    expect(body).toContain("process_cpu_user_seconds_total");
  });

  it("renders nothing after close", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({ type: "answer", agent: "support", needsHuman: false });

    metrics.close();

    expect((await metrics.render()).body.trim()).toBe("");
  });

  it("keeps a separate registry per instance", async () => {
    const first = new PrometheusMetrics();
    const second = new PrometheusMetrics();
    first.record({ type: "answer", agent: "support", needsHuman: false });

    expect((await first.render()).body).toContain(
      'agent_answers_total{agent="support",needs_human="false"} 1',
    );
    expect((await second.render()).body).not.toContain('needs_human="false"');
  });

  it("counts the tokens and the cost of a model call per provider, model and kind", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({
      type: "model_call",
      provider: "openai",
      model: "m",
      outcome: "ok",
      durationMs: 250,
      usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 50 },
      costUsd: 0.5,
    });

    const { body } = await metrics.render();

    expect(body).toContain('llm_tokens_total{provider="openai",model="m",kind="input"} 100');
    expect(body).toContain('llm_tokens_total{provider="openai",model="m",kind="output"} 20');
    expect(body).toContain('llm_tokens_total{provider="openai",model="m",kind="cache_read"} 50');
    expect(body).toContain('llm_cost_usd_total{provider="openai",model="m"} 0.5');
    expect(body).toContain(
      'llm_call_duration_seconds_count{provider="openai",model="m",outcome="ok"} 1',
    );
    expect(body).not.toContain("llm_price_missing_total{");
    expect(body).not.toContain("llm_usage_missing_total{");
  });

  it("counts a model call with usage but without a price in llm_price_missing_total", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({
      type: "model_call",
      provider: "openai",
      model: "unknown",
      outcome: "ok",
      durationMs: 10,
      usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0 },
      costUsd: null,
    });

    const { body } = await metrics.render();

    expect(body).toContain('llm_price_missing_total{provider="openai",model="unknown"} 1');
    expect(body).not.toContain("llm_cost_usd_total{");
  });

  it("counts a successful call without usage_metadata in llm_usage_missing_total", async () => {
    const metrics = new PrometheusMetrics();
    const call = {
      type: "model_call",
      provider: "openai",
      model: "m",
      durationMs: 10,
      usage: null,
      costUsd: null,
    } as const;
    metrics.record({ ...call, outcome: "ok" });
    metrics.record({ ...call, outcome: "error" });

    const { body } = await metrics.render();

    expect(body).toContain('llm_usage_missing_total{provider="openai",model="m"} 1');
    expect(body).toContain(
      'llm_call_duration_seconds_count{provider="openai",model="m",outcome="error"} 1',
    );
  });

  it("counts an answer that needs a human with needs_human true", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({ type: "answer", agent: "support", needsHuman: true });

    const { body } = await metrics.render();

    expect(body).toContain('agent_answers_total{agent="support",needs_human="true"} 1');
  });

  it("counts a circuit transition per label and target state", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({ type: "circuit_transition", label: "primary", to: "open" });

    const { body } = await metrics.render();

    expect(body).toContain('circuit_breaker_transitions_total{label="primary",to="open"} 1');
  });

  it("counts an exceeded budget per scope, without a tenant label", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({ type: "budget_exceeded", scope: "run" });

    const { body } = await metrics.render();

    expect(body).toContain('budget_exceeded_total{scope="run"} 1');
    expect(body).not.toContain('scope="tenant_day"');
  });

  it("counts a prompt leak per agent", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({ type: "prompt_leak", agent: "support" });

    const { body } = await metrics.render();

    expect(body).toContain('prompt_leak_total{agent="support"} 1');
  });

  it("renders agent_turn per agent and outcome and time to first event only when known", async () => {
    const metrics = new PrometheusMetrics();
    metrics.record({
      type: "agent_turn",
      agent: "support",
      outcome: "final",
      durationMs: 1200,
      timeToFirstEventMs: 300,
    });
    metrics.record({
      type: "agent_turn",
      agent: "triage",
      outcome: "approval_required",
      durationMs: 800,
      timeToFirstEventMs: null,
    });

    const { body } = await metrics.render();

    expect(body).toContain('agent_turn_duration_seconds_count{agent="support",outcome="final"} 1');
    expect(body).toContain(
      'agent_turn_duration_seconds_count{agent="triage",outcome="approval_required"} 1',
    );
    expect(body).toContain('agent_time_to_first_event_seconds_count{agent="support"} 1');
    expect(body).not.toContain('agent_time_to_first_event_seconds_count{agent="triage"}');
  });
});
