import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import type { Request } from "express";
import { type Identity, ROLES } from "../../domain/identity.js";
import { RequireRole } from "../common/auth/access.decorator.js";
import { CurrentIdentity } from "../common/auth/current-identity.decorator.js";
import { TenantBudgetGuard } from "../common/budget/tenant-budget.guard.js";
import { IdempotencyInterceptor } from "../common/idempotency/idempotency.interceptor.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { RateLimitGuard } from "../common/rate-limit/rate-limit.guard.js";
import { type ResumeBody, resumeBodySchema, type TriageResult, ticketIdSchema } from "./dto.js";
import { TriageService } from "./triage.service.js";

@Controller("tickets")
export class TriageController {
  constructor(@Inject(TriageService) private readonly triageService: TriageService) {}

  /** Triage of one ticket: a draft reply, an escalation waiting for a lead, or `skipped`/`not_found`. */
  @Post(":ticketId/triage")
  @HttpCode(HttpStatus.OK)
  @RequireRole(ROLES.supportAgent)
  @UseGuards(RateLimitGuard, TenantBudgetGuard)
  async triage(
    @Param("ticketId", new ZodValidationPipe(ticketIdSchema)) ticketId: string,
    @Req() req: Request,
    @CurrentIdentity() identity: Identity,
  ): Promise<TriageResult> {
    // pino-http sets `req.id` through `resolveRequestId`, which always returns a string.
    return this.triageService.triage(identity, ticketId, String(req.id));
  }

  /**
   * A lead assigns an escalated ticket; required `idempotency-key`, a repeat gets the same response.
   * No `TenantBudgetGuard`: an escalation that waits can be closed after the daily budget ran out.
   */
  @Post(":ticketId/triage/resume")
  @HttpCode(HttpStatus.OK)
  @RequireRole(ROLES.supportLead)
  @UseGuards(RateLimitGuard)
  @UseInterceptors(IdempotencyInterceptor)
  async resume(
    @Param("ticketId", new ZodValidationPipe(ticketIdSchema)) ticketId: string,
    @Body(new ZodValidationPipe(resumeBodySchema)) body: ResumeBody,
    @Req() req: Request,
    @CurrentIdentity() identity: Identity,
  ): Promise<TriageResult> {
    return this.triageService.resume(identity, ticketId, body, String(req.id));
  }
}
