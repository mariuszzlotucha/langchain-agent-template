import { Inject, Injectable } from "@nestjs/common";
import { askSupportAgent, type SupportTurn } from "../../agents/support/ask.js";
import { toTurnUsage } from "../../agents/support/turn-usage.js";
import type { Core } from "../../composition.js";
import type { Identity } from "../../domain/identity.js";
import { toAppError } from "../../errors/app-error.js";
import type { MetricEvent, TurnOutcome } from "../../ports/metrics.js";
import { supportRunVersions } from "../../prompts/registry.js";
import { toolContextFor } from "../../tools/tool-context.js";
import {
  failedTurnOutcome,
  recordTurnMetrics,
  supportAnswerEvents,
} from "../common/metrics/turn-metrics.js";
import { CORE } from "../tokens.js";
import type { ChatResponse } from "./dto.js";

@Injectable()
export class ChatService {
  constructor(@Inject(CORE) private readonly core: Core) {}

  /**
   * Errors reach `AppExceptionFilter` unwrapped; `RUN_TIMEOUT_MS` aborts the whole run. Every run
   * records `agent_turn` (`final`, or `aborted`/`error` from the error code) with
   * `timeToFirstEventMs: null`; an answer also records `structured_output` and `answer`.
   */
  async reply(message: string, identity: Identity, requestId: string): Promise<ChatResponse> {
    const { env, logger, supportAgent, tracing, usage, ports, promptCanary } = this.core;
    const started = performance.now();
    let result: SupportTurn | undefined;
    let turnOutcome: TurnOutcome = "error";
    try {
      result = await askSupportAgent(
        {
          agent: supportAgent,
          spec: env.MODEL,
          fallbackSpec: env.FALLBACK_MODEL ?? null,
          versions: supportRunVersions(env),
          usage,
          callbacks: tracing.callbacks,
          logger,
          metrics: ports.metrics,
          usageLedger: ports.usageLedger,
          clock: ports.clock,
          canary: promptCanary,
        },
        message,
        {
          signal: AbortSignal.timeout(env.RUN_TIMEOUT_MS),
          recursionLimit: env.RECURSION_LIMIT,
          context: toolContextFor(identity, requestId),
        },
      );
      turnOutcome = "final";
    } catch (error: unknown) {
      turnOutcome = failedTurnOutcome(toAppError(error).code);
      throw error;
    } finally {
      const events: MetricEvent[] = [
        {
          type: "agent_turn",
          agent: "support",
          outcome: turnOutcome,
          durationMs: performance.now() - started,
          timeToFirstEventMs: null,
        },
      ];
      if (result !== undefined) {
        events.push(...supportAnswerEvents(result.answer, result.structuredOutput));
      }
      recordTurnMetrics(ports.metrics, events, logger, requestId);
    }
    const durationMs = Math.round(performance.now() - started);
    // No message or answer text: only ids, model, cost and counts.
    logger.info(
      {
        requestId,
        tenantId: identity.tenantId,
        userIdHash: identity.userIdHash,
        model: env.MODEL,
        usage: result.usage,
        costUsd: result.costUsd,
        durationMs,
        modelCalls: result.modelCalls,
        failedModelCalls: result.failedModelCalls,
        warnings: result.answer.warnings,
      },
      "chat reply",
    );
    const { answer, needsHuman, citations, warnings } = result.answer;
    const turnUsage = toTurnUsage(result, env.CONTEXT_BUDGET_TOKENS);
    return { reply: answer, needsHuman, citations, warnings, usage: turnUsage };
  }
}
