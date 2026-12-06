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
import {
  getPendingApprovals,
  type PendingApproval,
  redactApprovalForView,
  toPendingApprovals,
} from "../../agents/support/approvals.js";
import { finalizeSupportAnswer } from "../../agents/support/finalize.js";
import { buildSupportRunConfig } from "../../agents/support/run-config.js";
import type { Core } from "../../composition.js";
import { type Identity, ROLES } from "../../domain/identity.js";
import { AppError, runTimeoutError, toAppError } from "../../errors/app-error.js";
import { threadIds } from "../../memory/thread-id.js";
import { describeErrorForLog, redactText } from "../../observability/redact.js";
import { RunUsageCollector } from "../../observability/run-usage.js";
import type { AuditDetails, JsonValue } from "../../ports/audit-log.js";
import { toolContextFor } from "../../tools/tool-context.js";
import { ActiveRuns } from "../common/active-runs.js";
import { assertRole } from "../common/auth/assert-role.js";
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
 * decision (`invalid`), or the resume ended with another error, e.g. `RUN_TIMEOUT` (`failed`,
 * with `errorCode`).
 */
type DecisionOutcome = "applied" | "invalid" | "failed";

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
   * A decision on a tool call the conversation waits on (task 7.5). Order: role `support:agent`;
   * the interrupt among the pending approvals (`NO_PENDING_APPROVAL`); `canDecide` (`FORBIDDEN`);
   * an edit of an argument outside `editableArgs` (`INVALID_DECISION`); the thread lease
   * (`THREAD_BUSY`); the interrupt again under the lease, because two decisions with different
   * keys may both pass the first check and a resume with nothing waiting does nothing (RF2); then
   * the resume with the run limit and `ActiveRuns`. Edited arguments the tool's schema refuses
   * are `INVALID_DECISION` and the approval keeps waiting.
   *
   * Every decision that reached the resume, and an edit refused by `editableArgs`, gets one
   * `approval.decided` entry: `applied`, `invalid` (only the names of the refused arguments, never
   * the edited values) or `failed` with `errorCode`. `NO_PENDING_APPROVAL`, `FORBIDDEN`,
   * `THREAD_BUSY` and a body the DTO refuses (400) get none.
   */
  async decide(
    identity: Identity,
    conversationId: string,
    interruptId: string,
    body: ApprovalDecisionBody,
    requestId: string,
  ): Promise<ApprovalResult> {
    assertRole(identity, ROLES.supportAgent);
    const { env, logger, conversationAgent, tracing, usage, ports } = this.core;
    const threadId = threadIds.conversation(identity, conversationId);
    const stateConfig = { configurable: { thread_id: threadId } };

    const approval = findApproval(
      await getPendingApprovals(conversationAgent, stateConfig),
      interruptId,
    );
    if (approval === undefined) {
      throw new AppError("NO_PENDING_APPROVAL", "No pending approval with this interruptId");
    }
    if (!canDecide(identity, approval.toolName, body.type)) {
      throw new AppError("FORBIDDEN", "Forbidden");
    }
    const editedArgs = body.type === "edit" ? { ...approval.args, ...body.args } : undefined;
    const audit = (outcome: DecisionOutcome, pending: PendingApproval, extra: DecisionAuditExtra) =>
      this.auditDecision(identity, conversationId, pending, body, outcome, extra);
    if (body.type === "edit") {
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
    const collector = new RunUsageCollector({ usage, spec: env.MODEL, requestId, logger });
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
    let auditOutcome: DecisionOutcome = "applied";
    let auditExtra: DecisionAuditExtra = editedArgs === undefined ? {} : { editedArgs };
    let outcome = "unknown";
    try {
      resumed = findApproval(
        await getPendingApprovals(conversationAgent, stateConfig),
        interruptId,
      );
      if (resumed === undefined) {
        throw new AppError("NO_PENDING_APPROVAL", "No pending approval with this interruptId");
      }
      const decision: HitlDecision =
        body.type === "edit"
          ? { type: "edit", edited_action: { name: resumed.toolName, args: editedArgs ?? {} } }
          : body.type === "reject"
            ? { type: "reject", message: body.message ?? defaultRejectMessage(resumed.toolName) }
            : { type: "approve" };
      let result: Awaited<ReturnType<typeof conversationAgent.invoke>>;
      try {
        result = await conversationAgent.invoke(
          new Command({ resume: { [interruptId]: decision } }),
          buildSupportRunConfig({
            context: toolContextFor(identity, requestId),
            signal,
            recursionLimit: env.RECURSION_LIMIT,
            callbacks: [...tracing.callbacks, collector],
            threadId,
          }),
        );
      } catch (error: unknown) {
        if (isInvalidDecision(error)) {
          auditOutcome = "invalid";
          // Names only: the refused values are not kept in the audit.
          auditExtra = { rejectedArgs: refusedArgNames(error) };
          const message = "Edited arguments fail the tool's input schema";
          throw new AppError("INVALID_DECISION", message, undefined, { cause: error });
        }
        throw runTimeoutError(signal, error);
      }
      const waiting = toPendingApprovals(result.__interrupt__ ?? []);
      const response: ApprovalResult =
        waiting.length > 0
          ? { status: "awaiting_approval", approvals: waiting.map(redactApprovalForView) }
          : { status: "completed", final: finalizeSupportAnswer(result) };
      outcome = response.status;
      return response;
    } catch (error: unknown) {
      const { code } = toAppError(error);
      outcome = code;
      if (code !== "INVALID_DECISION") {
        auditOutcome = "failed";
        auditExtra = { ...auditExtra, errorCode: code };
      }
      throw error;
    } finally {
      clearTimeout(runTimer);
      unregister();
      // Only a decision that reached the resume: a check under the lease that found nothing is
      // `NO_PENDING_APPROVAL` without an entry.
      if (resumed !== undefined) await audit(auditOutcome, resumed, auditExtra);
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
