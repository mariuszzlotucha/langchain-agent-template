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

/**
 * `structured_output` and `answer` of a support turn that ended with an answer, and one
 * `prompt_leak` when the stream guard held back the prompt canary (`streamLeaked`), finalize
 * replaced an answer with it (`PROMPT_LEAK`), or both.
 */
export function supportAnswerEvents(
  answer: FinalAnswer,
  structuredOutput: StructuredOutputOutcome,
  options: { streamLeaked?: boolean } = {},
): MetricEvent[] {
  const events: MetricEvent[] = [
    { type: "structured_output", agent: "support", outcome: structuredOutput },
    { type: "answer", agent: "support", needsHuman: answer.needsHuman },
  ];
  if (options.streamLeaked === true || answer.warnings.includes("PROMPT_LEAK"))
    events.push({ type: "prompt_leak", agent: "support" });
  return events;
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
