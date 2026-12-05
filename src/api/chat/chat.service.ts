import { Inject, Injectable } from "@nestjs/common";
import { replyOnce } from "../../agents/chat-reply.js";
import type { Core } from "../../composition.js";
import { CORE } from "../tokens.js";
import type { ChatResponse } from "./dto.js";

@Injectable()
export class ChatService {
  constructor(@Inject(CORE) private readonly core: Core) {}

  /** Errors reach `AppExceptionFilter` unwrapped; `RUN_TIMEOUT_MS` aborts the whole run. */
  async reply(message: string, requestId: string): Promise<ChatResponse> {
    const { env, logger, models, usage } = this.core;
    const started = performance.now();
    const result = await replyOnce({ model: models.utility, spec: env.MODEL, usage }, message, {
      requestId,
      signal: AbortSignal.timeout(env.RUN_TIMEOUT_MS),
    });
    const durationMs = Math.round(performance.now() - started);
    logger.info(
      { requestId, model: env.MODEL, usage: result.usage, costUsd: result.costUsd, durationMs },
      "chat reply",
    );
    return { reply: result.reply };
  }
}
