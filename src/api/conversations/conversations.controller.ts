import { Body, Controller, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import type { Core } from "../../composition.js";
import type { Identity } from "../../domain/identity.js";
import { CurrentIdentity } from "../common/auth/current-identity.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { CORE } from "../tokens.js";
import { ConversationsService } from "./conversations.service.js";
import { conversationIdSchema, type SendMessageBody, sendMessageBodySchema } from "./dto.js";

@Controller("conversations")
export class ConversationsController {
  /** Built per app from `MAX_INPUT_CHARS`, so it cannot be a decorator argument of `@Body`. */
  private readonly bodyPipe: ZodValidationPipe<SendMessageBody>;
  private readonly conversationIdPipe = new ZodValidationPipe(conversationIdSchema);

  constructor(
    @Inject(ConversationsService) private readonly conversations: ConversationsService,
    @Inject(CORE) core: Core,
  ) {
    this.bodyPipe = new ZodValidationPipe(sendMessageBodySchema(core.env.MAX_INPUT_CHARS));
  }

  /**
   * SSE stream of one agent turn. With `@Res()` Nest sends nothing itself: the service writes the
   * stream. Errors thrown before the stream opens (400, 403, 409) reach `AppExceptionFilter` as JSON.
   */
  @Post(":conversationId/messages")
  async sendMessage(
    @Param("conversationId") rawConversationId: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
    @CurrentIdentity() identity: Identity,
  ): Promise<void> {
    const conversationId = this.conversationIdPipe.transform(rawConversationId);
    const { message } = this.bodyPipe.transform(body);
    // pino-http sets `req.id` through `resolveRequestId`, which always returns a string.
    await this.conversations.streamMessage(identity, conversationId, message, res, String(req.id));
  }
}
