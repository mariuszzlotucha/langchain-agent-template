import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import type { Core } from "../../composition.js";
import { type Identity, ROLES } from "../../domain/identity.js";
import { RequireRole } from "../common/auth/access.decorator.js";
import { CurrentIdentity } from "../common/auth/current-identity.decorator.js";
import { TenantBudgetGuard } from "../common/budget/tenant-budget.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { RateLimitGuard } from "../common/rate-limit/rate-limit.guard.js";
import { CORE } from "../tokens.js";
import { ChatService } from "./chat.service.js";
import { type ChatBody, type ChatResponse, chatBodySchema } from "./dto.js";

@Controller("chat")
export class ChatController {
  /** Built per app from `MAX_INPUT_CHARS`, so it cannot be a decorator argument of `@Body`. */
  private readonly bodyPipe: ZodValidationPipe<ChatBody>;

  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(CORE) core: Core,
  ) {
    this.bodyPipe = new ZodValidationPipe(chatBodySchema(core.env.MAX_INPUT_CHARS));
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequireRole(ROLES.supportAgent)
  @UseGuards(RateLimitGuard, TenantBudgetGuard)
  async reply(
    @Body() body: unknown,
    @Req() req: Request,
    @CurrentIdentity() identity: Identity,
  ): Promise<ChatResponse> {
    const { message } = this.bodyPipe.transform(body);
    // pino-http sets `req.id` through `resolveRequestId`, which always returns a string.
    return this.chat.reply(message, identity, String(req.id));
  }
}
