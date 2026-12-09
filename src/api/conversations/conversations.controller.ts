import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import type { Request, Response } from "express";
import type { Core } from "../../composition.js";
import { type Identity, ROLES } from "../../domain/identity.js";
import { RequireRole } from "../common/auth/access.decorator.js";
import { CurrentIdentity } from "../common/auth/current-identity.decorator.js";
import { TenantBudgetGuard } from "../common/budget/tenant-budget.guard.js";
import { IdempotencyInterceptor } from "../common/idempotency/idempotency.interceptor.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { RateLimitGuard } from "../common/rate-limit/rate-limit.guard.js";
import { CORE } from "../tokens.js";
import { ApprovalsService } from "./approvals.service.js";
import { ConversationsService } from "./conversations.service.js";
import {
  type ApprovalDecisionBody,
  ApprovalDecisionBodySchema,
  type ApprovalResult,
  type ConversationView,
  conversationIdSchema,
  InterruptIdSchema,
  type SendMessageBody,
  sendMessageBodySchema,
} from "./dto.js";

@Controller("conversations")
export class ConversationsController {
  /** Built per app from `MAX_INPUT_CHARS`, so it cannot be a decorator argument of `@Body`. */
  private readonly bodyPipe: ZodValidationPipe<SendMessageBody>;

  constructor(
    @Inject(ConversationsService) private readonly conversations: ConversationsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(CORE) core: Core,
  ) {
    this.bodyPipe = new ZodValidationPipe(sendMessageBodySchema(core.env.MAX_INPUT_CHARS));
  }

  /**
   * SSE stream of one agent turn. With `@Res()` Nest sends nothing itself: the service writes the
   * stream. Errors thrown before the stream opens (400, 403, 409) reach `AppExceptionFilter` as JSON.
   */
  @Post(":conversationId/messages")
  @RequireRole(ROLES.supportAgent)
  @UseGuards(RateLimitGuard, TenantBudgetGuard)
  async sendMessage(
    @Param("conversationId", new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
    @CurrentIdentity() identity: Identity,
  ): Promise<void> {
    const { message } = this.bodyPipe.transform(body);
    // pino-http sets `req.id` through `resolveRequestId`, which always returns a string.
    await this.conversations.streamMessage(identity, conversationId, message, res, String(req.id));
  }

  /** Transcript and pending approvals with `ticketNow`; `404` for a conversation without state. */
  @Get(":conversationId")
  @RequireRole(ROLES.supportAgent)
  async get(
    @Param("conversationId", new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @CurrentIdentity() identity: Identity,
  ): Promise<ConversationView> {
    return this.conversations.getConversation(identity, conversationId);
  }

  /**
   * A decision on a waiting tool call; required `idempotency-key`, a repeat gets the same response.
   * No `TenantBudgetGuard`: a refund proposed before the daily budget ran out can still be decided.
   */
  @Post(":conversationId/approvals/:interruptId")
  @HttpCode(HttpStatus.OK)
  @RequireRole(ROLES.supportAgent)
  @UseGuards(RateLimitGuard)
  @UseInterceptors(IdempotencyInterceptor)
  async decide(
    @Param("conversationId", new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Param("interruptId", new ZodValidationPipe(InterruptIdSchema)) interruptId: string,
    @Body(new ZodValidationPipe(ApprovalDecisionBodySchema)) body: ApprovalDecisionBody,
    @Req() req: Request,
    @CurrentIdentity() identity: Identity,
  ): Promise<ApprovalResult> {
    return this.approvals.decide(identity, conversationId, interruptId, body, String(req.id));
  }
}
