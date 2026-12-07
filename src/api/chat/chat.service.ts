import { Inject, Injectable } from "@nestjs/common";
import { askSupportAgent } from "../../agents/support/ask.js";
import type { Core } from "../../composition.js";
import type { Identity } from "../../domain/identity.js";
import { toolContextFor } from "../../tools/tool-context.js";
import { CORE } from "../tokens.js";
import type { ChatResponse } from "./dto.js";

@Injectable()
export class ChatService {
  constructor(@Inject(CORE) private readonly core: Core) {}

  /** Errors reach `AppExceptionFilter` unwrapped; `RUN_TIMEOUT_MS` aborts the whole run. */
  async reply(message: string, identity: Identity, requestId: string): Promise<ChatResponse> {
    const { env, logger, supportAgent, tracing, usage, ports } = this.core;
    const started = performance.now();
    const result = await askSupportAgent(
      {
        agent: supportAgent,
        spec: env.MODEL,
        fallbackSpec: env.FALLBACK_MODEL ?? null,
        usage,
        callbacks: tracing.callbacks,
        logger,
        metrics: ports.metrics,
      },
      message,
      {
        signal: AbortSignal.timeout(env.RUN_TIMEOUT_MS),
        recursionLimit: env.RECURSION_LIMIT,
        context: toolContextFor(identity, requestId),
      },
    );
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
    return { reply: answer, needsHuman, citations, warnings };
  }
}
