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
      ].sort(),
    );
  });

  it("renders every metric name and default process metrics", async () => {
    const { body } = await new PrometheusMetrics().render();
    for (const name of METRIC_NAMES) expect(body).toContain(`# TYPE ${name} `);
    expect(body).toContain("process_cpu_user_seconds_total");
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
});
