import { isDeepStrictEqual } from "node:util";
import { Command } from "@langchain/langgraph";
import { Inject, Injectable } from "@nestjs/common";
import { MiddlewareError } from "langchain";
import { z } from "zod";
import {
  approvalPolicyFor,
  canDecide,
  defaultRejectMessage,
} from "../../agents/support/approval-policy.js";
import { EXPIRED_REJECT_MESSAGE, isApprovalExpired } from "../../agents/support/approval-ttl.js";
import {
  getPendingApprovalState,
  getPendingApprovals,
  type PendingApproval,
  redactApprovalForView,
  toPendingApprovals,
} from "../../agents/support/approvals.js";
import { type FinalAnswer, finalizeSupportAnswer } from "../../agents/support/finalize.js";
import { buildSupportRunConfig } from "../../agents/support/run-config.js";
import { SUPPORT_ANSWER_TOOL } from "../../agents/support/support.schema.js";
import { structuredOutputOutcome } from "../../agents/support/turn-stats.js";
import { toTurnUsage } from "../../agents/support/turn-usage.js";
import type { Core } from "../../composition.js";
import type { Identity } from "../../domain/identity.js";
import { AppError, runTimeoutError, toAppError } from "../../errors/app-error.js";
import { threadIds } from "../../memory/thread-id.js";
import { describeErrorForLog, redactText } from "../../observability/redact.js";
import { RunUsageCollector } from "../../observability/run-usage.js";
import type { AuditDetails, JsonValue } from "../../ports/audit-log.js";
import type { MetricEvent, StructuredOutputOutcome, TurnOutcome } from "../../ports/metrics.js";
import { supportRunVersions } from "../../prompts/registry.js";
import { refundIdFor } from "../../tools/request-refund.tool.js";
import { toolContextFor } from "../../tools/tool-context.js";
import { TOOL_NAMES } from "../../tools/tool-names.js";
import { ActiveRuns } from "../common/active-runs.js";
import {
  failedTurnOutcome,
  recordTurnMetrics,
  supportAnswerEvents,
} from "../common/metrics/turn-metrics.js";
import { CORE } from "../tokens.js";
import type { ApprovalDecisionBody, ApprovalResult } from "./dto.js";

/** The lease outlives the run limit, so it cannot expire under a run that is still in time. */
const LEASE_MARGIN_MS = 30_000;

/** What the `per_call` HITL interrupt takes as its resume value (`hitl.js`, `edited_action`). */
type HitlDecision =
  | { type: "approve" }
  | { type: "edit"; edited_action: { name: string; args: Record<string, unknown> } }
  | { type: "reject"; message: string };

/**
 * `outcome` of `approval.decided`: the resume ran (`applied`), HITL or the policy refused the
 * decision (`invalid`), the resume ended with another error, e.g. `RUN_TIMEOUT` (`failed`, with
 * `errorCode`), or the approval was older than `APPROVAL_TTL_HOURS` and the resume rejected the
 * call whatever the decision (`expired`, with `errorCode` when that resume failed). A `request_refund`
 * resume that ended with an error after its refund was recorded is `applied` with `errorCode`.
 */
type DecisionOutcome = "applied" | "invalid" | "failed" | "expired";

/** What `approval.decided` carries next to the decision, depending on its outcome. */
interface DecisionAuditExtra {
  /** Edited arguments of an applied or failed edit (`reason` redacted). */
  editedArgs?: Record<string, unknown>;
  /** Names of the arguments an invalid edit was refused for: never their values. */
  rejectedArgs?: string[];
  errorCode?: string;
}

function findApproval(
  approvals: readonly PendingApproval[],
  interruptId: string,
): PendingApproval | undefined {
  return approvals.find((approval) => approval.interruptId === interruptId);
}

/** Arguments an edit changes although the tool's policy does not list them in `editableArgs`. */
function lockedArgsChanged(approval: PendingApproval, edited: Record<string, unknown>): string[] {
  const editable = approvalPolicyFor(approval.toolName)?.editableArgs ?? [];
  return Object.keys(edited).filter(
    (key) => !editable.includes(key) && !isDeepStrictEqual(edited[key], approval.args[key]),
  );
}

/**
 * HITL refused the resume value: the edited arguments failed the tool's input schema. The
 * interrupt is not resumed, so the approval keeps waiting (ustalenie 3).
 */
function isInvalidDecision(error: unknown): boolean {
  return MiddlewareError.isInstance(error) && error.cause instanceof z.core.$ZodError;
}

/**
 * Names of the tool arguments the tool's schema refused. HITL checks the whole decision, so an
 * argument's issue path is `edited_action.args.<name>`.
 */
function refusedArgNames(error: unknown): string[] {
  if (!MiddlewareError.isInstance(error) || !(error.cause instanceof z.core.$ZodError)) return [];
  const names = error.cause.issues.flatMap((issue) => {
    const [first, second, name] = issue.path;
    return first === "edited_action" && second === "args" && typeof name === "string" ? [name] : [];
  });
  return [...new Set(names)];
}

/** Tool arguments for the audit: JSON values only, with `reason` (model text) redacted. */
function auditArgs(args: Record<string, unknown>): Record<string, JsonValue> {
  const copy = JSON.parse(JSON.stringify(args)) as Record<string, JsonValue>;
  if (typeof copy.reason === "string") copy.reason = redactText(copy.reason);
  return copy;
}

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(CORE) private readonly core: Core,
    @Inject(ActiveRuns) private readonly activeRuns: ActiveRuns,
  ) {}

  /**
   * A decision on a tool call the conversation waits on (task 7.5). The route declares the role
   * `support:agent` and `RolesGuard` enforces it before the rate limit, the idempotency key and
   * validation (401 → 403 → 429 → 400), so this service checks only what depends on the decision.
   * Order here: the interrupt among the pending approvals (`NO_PENDING_APPROVAL`); `canDecide`,
   * which needs `refund:approve` for some decisions (`FORBIDDEN`);
   * an edit of an argument outside `editableArgs` (`INVALID_DECISION`); the thread lease
   * (`THREAD_BUSY`); the interrupt again under the lease, because two decisions with different
   * keys may both pass the first check and a resume with nothing waiting does nothing (RF2); then
   * the resume with the run limit and `ActiveRuns`. Edited arguments the tool's schema refuses
   * are `INVALID_DECISION` and the approval keeps waiting.
   *
   * An approval whose checkpoint is older than `APPROVAL_TTL_HOURS` (`isApprovalExpired`, checked
   * right after `NO_PENDING_APPROVAL`) is checked by `canDecide` as a `reject`, whatever the
   * decision, and skips `editableArgs`: the forced rejection bypasses no permission. It goes through the
   * same lease, check under the lease and resume, with `EXPIRED_REJECT_MESSAGE` as a rejection
   * whatever the decision, then answers `APPROVAL_EXPIRED` (409). When that resume fails, the
   * response is the run error.
   *
   * Every decision that reached the resume, and an edit refused by `editableArgs`, gets one
   * `approval.decided` entry: `applied`, `invalid` (only the names of the refused arguments, never
   * the edited values), `expired` (with `errorCode` when the resume failed), or after another
   * resume error `applied` with `errorCode` when the `request_refund` call's refund
   * (`refundIdFor`) is on the ticket and `failed` with `errorCode` otherwise. `NO_PENDING_APPROVAL`,
   * `FORBIDDEN` (from `RolesGuard` or from `canDecide`), `THREAD_BUSY` and a body the DTO refuses
   * (400) get none.
   *
   * A decision that reached the resume records `agent_turn` with `timeToFirstEventMs: null` (the
   * response is JSON): `final` for `completed`, `approval_required` for `awaiting_approval`,
   * `aborted` for `RUN_ABORTED`, `error` for any other code. `completed` also records
   * `structured_output` and `answer`. Two exceptions (ustalenie 102): edited arguments HITL
   * refuses on resume (`INVALID_DECISION`) record no turn, and `APPROVAL_EXPIRED` after a resume
   * that ran records the outcome of that resume, `final` with `structured_output` and `answer` or
   * `approval_required`. Both responses carry `usage`, the token use of the resume.
   */
  async decide(
    identity: Identity,
    conversationId: string,
    interruptId: string,
    body: ApprovalDecisionBody,
    requestId: string,
  ): Promise<ApprovalResult> {
    const { env, logger, conversationAgent, tracing, usage, ports, promptCanary } = this.core;
    const threadId = threadIds.conversation(identity, conversationId);
    const stateConfig = { configurable: { thread_id: threadId } };

    const pendingState = await getPendingApprovalState(conversationAgent, stateConfig);
    const approval = findApproval(pendingState.approvals, interruptId);
    if (approval === undefined) {
      throw new AppError("NO_PENDING_APPROVAL", "No pending approval with this interruptId");
    }
    const expired = isApprovalExpired(
      pendingState.proposedAt,
      ports.clock.now(),
      env.APPROVAL_TTL_HOURS,
    );
    if (!canDecide(identity, approval.toolName, expired ? "reject" : body.type)) {
      throw new AppError("FORBIDDEN", "Forbidden");
    }
    const editedArgs =
      !expired && body.type === "edit" ? { ...approval.args, ...body.args } : undefined;
    const audit = (outcome: DecisionOutcome, pending: PendingApproval, extra: DecisionAuditExtra) =>
      this.auditDecision(identity, conversationId, pending, body, outcome, extra);
    if (!expired && body.type === "edit") {
      const locked = lockedArgsChanged(approval, body.args);
      if (locked.length > 0) {
        await audit("invalid", approval, { rejectedArgs: locked });
        throw new AppError("INVALID_DECISION", "Edit changes arguments that are not editable", {
          args: locked,
        });
      }
    }

    const lease = await ports.threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + LEASE_MARGIN_MS);
    if (lease === null) throw new AppError("THREAD_BUSY", "Conversation is busy");

    const started = performance.now();
    const collector = new RunUsageCollector({
      usage,
      spec: env.MODEL,
      fallbackSpec: env.FALLBACK_MODEL ?? null,
      requestId,
      logger,
      metrics: ports.metrics,
      ledger: ports.usageLedger,
      tenantId: identity.tenantId,
      clock: ports.clock,
    });
    const controller = new AbortController();
    const unregister = this.activeRuns.register(controller);
    // Own timer instead of `AbortSignal.timeout`, so `finally` can clear it when the run ends early.
    const timeout = new AbortController();
    const runTimer = setTimeout(
      () => timeout.abort(new DOMException("Run timed out", "TimeoutError")),
      env.RUN_TIMEOUT_MS,
    );
    const signal = AbortSignal.any([controller.signal, timeout.signal]);
    let resumed: PendingApproval | undefined;
    let auditOutcome: DecisionOutcome = expired ? "expired" : "applied";
    let auditExtra: DecisionAuditExtra = editedArgs === undefined ? {} : { editedArgs };
    let outcome = "unknown";
    let resumeStarted = false;
    // HITL refused the edited arguments on resume: a client error, not a turn of the agent.
    let refusedOnResume = false;
    let turnOutcome: TurnOutcome = "error";
    let answered: { final: FinalAnswer; structuredOutput: StructuredOutputOutcome } | undefined;
    try {
      resumed = findApproval(
        await getPendingApprovals(conversationAgent, stateConfig),
        interruptId,
      );
      if (resumed === undefined) {
        throw new AppError("NO_PENDING_APPROVAL", "No pending approval with this interruptId");
      }
      const decision: HitlDecision = expired
        ? { type: "reject", message: EXPIRED_REJECT_MESSAGE }
        : body.type === "edit"
          ? { type: "edit", edited_action: { name: resumed.toolName, args: editedArgs ?? {} } }
          : body.type === "reject"
            ? { type: "reject", message: body.message ?? defaultRejectMessage(resumed.toolName) }
            : { type: "approve" };
      let result: Awaited<ReturnType<typeof conversationAgent.invoke>>;
      try {
        resumeStarted = true;
        result = await conversationAgent.invoke(
          new Command({ resume: { [interruptId]: decision } }),
          buildSupportRunConfig({
            context: toolContextFor(identity, requestId),
            signal,
            recursionLimit: env.RECURSION_LIMIT,
            callbacks: [...tracing.callbacks, collector],
            threadId,
            versions: supportRunVersions(env),
          }),
        );
      } catch (error: unknown) {
        if (isInvalidDecision(error)) {
          refusedOnResume = true;
          auditOutcome = "invalid";
          // Names only: the refused values are not kept in the audit.
          auditExtra = { rejectedArgs: refusedArgNames(error) };
          const message = "Edited arguments fail the tool's input schema";
          throw new AppError("INVALID_DECISION", message, undefined, { cause: error });
        }
        throw runTimeoutError(signal, error);
      }
      const waiting = toPendingApprovals(result.__interrupt__ ?? []);
      if (expired) {
        // The forced rejection ran: the turn gets the outcome of that resume (ustalenie 102).
        if (waiting.length > 0) {
          turnOutcome = "approval_required";
        } else {
          turnOutcome = "final";
          answered = {
            final: finalizeSupportAnswer(result, { canary: promptCanary }),
            structuredOutput: structuredOutputOutcome(result.messages, SUPPORT_ANSWER_TOOL),
          };
        }
        throw new AppError("APPROVAL_EXPIRED", "Approval expired; the call was rejected");
      }
      const turnUsage = toTurnUsage(collector.close(), env.CONTEXT_BUDGET_TOKENS);
      const response: ApprovalResult =
        waiting.length > 0
          ? {
              status: "awaiting_approval",
              approvals: waiting.map((approval) =>
                redactApprovalForView(approval, { canary: promptCanary }),
              ),
              usage: turnUsage,
            }
          : {
              status: "completed",
              final: finalizeSupportAnswer(result, { canary: promptCanary }),
              usage: turnUsage,
            };
      outcome = response.status;
      if (response.status === "completed") {
        turnOutcome = "final";
        answered = {
          final: response.final,
          structuredOutput: structuredOutputOutcome(result.messages, SUPPORT_ANSWER_TOOL),
        };
      } else {
        turnOutcome = "approval_required";
      }
      return response;
    } catch (error: unknown) {
      const { code } = toAppError(error);
      outcome = code;
      // `APPROVAL_EXPIRED` keeps the outcome of its resume, set above.
      if (code !== "APPROVAL_EXPIRED") {
        turnOutcome = failedTurnOutcome(code);
        answered = undefined;
      }
      // `APPROVAL_EXPIRED` comes after a resume that ran: the entry stays `expired` without a code.
      if (code !== "INVALID_DECISION" && code !== "APPROVAL_EXPIRED") {
        auditExtra = { ...auditExtra, errorCode: code };
        if (!expired && resumed !== undefined) {
          auditOutcome = (await this.refundRecorded(identity, threadId, resumed, requestId))
            ? "applied"
            : "failed";
        }
      }
      throw error;
    } finally {
      clearTimeout(runTimer);
      unregister();
      // Only a decision that reached the resume: a check under the lease that found nothing is
      // `NO_PENDING_APPROVAL` without an entry.
      if (resumed !== undefined) await audit(auditOutcome, resumed, auditExtra);
      if (resumeStarted && !refusedOnResume) {
        const events: MetricEvent[] = [
          {
            type: "agent_turn",
            agent: "support",
            outcome: turnOutcome,
            durationMs: performance.now() - started,
            timeToFirstEventMs: null,
          },
        ];
        if (answered !== undefined) {
          events.push(...supportAnswerEvents(answered.final, answered.structuredOutput));
        }
        recordTurnMetrics(ports.metrics, events, logger, requestId);
      }
      try {
        await lease.release();
      } catch (error: unknown) {
        // The response is already decided: a failed release is logged, not thrown. The lease
        // expires after RUN_TIMEOUT_MS plus the margin.
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, conversationId, ...fields }, "lease release failed");
      } finally {
        // Only ids, the decision, outcome, time and cost: no arguments and no answer text.
        logger.info(
          {
            requestId,
            conversationId,
            tenantId: identity.tenantId,
            userIdHash: identity.userIdHash,
            interruptId,
            toolName: approval.toolName,
            decision: body.type,
            outcome,
            durationMs: Math.round(performance.now() - started),
            costUsd: collector.close().costUsd,
          },
          "approval decision",
        );
      }
    }
  }

  /**
   * Whether the `request_refund` call of `approval` recorded its refund before the resume failed:
   * the ticket holds a refund with `refundIdFor(threadId, toolCallId)`. Any other tool, a missing
   * `ticketId`, `toolCallId` or ticket, and a failed read give `false`; the read error is logged,
   * so the response keeps the resume's own error. Known limits: when the read fails, a refund
   * recorded before the error is still audited `failed` (its `refund.executed` entry stays the
   * proof), and the read has no timeout of its own while the lease is held.
   */
  private async refundRecorded(
    identity: Identity,
    threadId: string,
    approval: PendingApproval,
    requestId: string,
  ): Promise<boolean> {
    const ticketId = approval.args.ticketId;
    if (approval.toolName !== TOOL_NAMES.requestRefund) return false;
    if (typeof ticketId !== "string" || approval.toolCallId === "") return false;
    try {
      const ticket = await this.core.tickets.findById(identity.tenantId, ticketId);
      const refundId = refundIdFor(threadId, approval.toolCallId);
      return ticket?.refunds.some((refund) => refund.id === refundId) ?? false;
    } catch (error: unknown) {
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      this.core.logger.warn(
        { requestId, interruptId: approval.interruptId, ...fields },
        "refund check after a failed resume failed",
      );
      return false;
    }
  }

  /**
   * One `approval.decided` entry. The subject is the call's `ticketId` when it has one, so the
   * entry sits next to `refund.executed` of the same ticket; otherwise the conversation id.
   * A failed append is logged, not thrown: the decision has already taken effect.
   */
  private async auditDecision(
    identity: Identity,
    conversationId: string,
    approval: PendingApproval,
    body: ApprovalDecisionBody,
    outcome: DecisionOutcome,
    extra: DecisionAuditExtra,
  ): Promise<void> {
    const { editedArgs, rejectedArgs, errorCode } = extra;
    const { ports, logger } = this.core;
    const ticketId = approval.args.ticketId;
    const details: AuditDetails = {
      interruptId: approval.interruptId,
      conversationId,
      toolName: approval.toolName,
      decision: body.type,
      outcome,
      originalArgs: auditArgs(approval.args),
      ...(editedArgs === undefined ? {} : { editedArgs: auditArgs(editedArgs) }),
      ...(rejectedArgs === undefined ? {} : { rejectedArgs }),
      ...(errorCode === undefined ? {} : { errorCode }),
    };
    try {
      await ports.audit.append({
        type: "approval.decided",
        tenantId: identity.tenantId,
        actorUserIdHash: identity.userIdHash,
        subjectId: typeof ticketId === "string" ? ticketId : conversationId,
        details,
        at: ports.clock.now(),
      });
    } catch (error: unknown) {
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.error(
        { conversationId, interruptId: approval.interruptId, ...fields },
        "audit append failed",
      );
    }
  }
}
