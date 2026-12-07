import type { MetricEvent, Metrics } from "../../src/ports/metrics.js";

/** Keeps every recorded event for assertions; has no `render`, so `/metrics` answers 404. */
export class RecordingMetrics implements Metrics {
  readonly events: MetricEvent[] = [];

  record(event: MetricEvent): void {
    this.events.push(event);
  }
}
