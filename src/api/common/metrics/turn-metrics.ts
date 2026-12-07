import type { Logger } from "pino";
import type { FinalAnswer } from "../../../agents/support/finalize.js";
import { describeErrorForLog } from "../../../observability/redact.js";
import type {
  MetricEvent,
  Metrics,
  StructuredOutputOutcome,
  TurnOutcome,
} from "../../../ports/metrics.js";

/** Outcome of a turn that ended with an error code: only `RUN_ABORTED` is `aborted`. */
export function failedTurnOutcome(code: string): TurnOutcome {
  return code === "RUN_ABORTED" ? "aborted" : "error";
}

/** `structured_output` and `answer` of a support turn that ended with an answer. */
export function supportAnswerEvents(
  answer: FinalAnswer,
  structuredOutput: StructuredOutputOutcome,
): MetricEvent[] {
  return [
    { type: "structured_output", agent: "support", outcome: structuredOutput },
    { type: "answer", agent: "support", needsHuman: answer.needsHuman },
  ];
}

/**
 * Records the events of a turn. Called from `finally`, so it never throws: a failing sink is
 * logged on `warn` as `turn metric failed` (no ids but the request id), a failing logger is
 * ignored.
 */
export function recordTurnMetrics(
  metrics: Metrics,
  events: readonly MetricEvent[],
  logger: Logger,
  requestId: string,
): void {
  for (const event of events) {
    try {
      metrics.record(event);
    } catch (error: unknown) {
      try {
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, metric: event.type, ...fields }, "turn metric failed");
      } catch {
        // A failing logger must not replace the turn's own result either.
      }
    }
  }
}
