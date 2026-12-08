import { Command } from "@langchain/langgraph";
import { Inject, Injectable } from "@nestjs/common";
import type { Core } from "../../composition.js";
import { type Identity, ROLES } from "../../domain/identity.js";
import { AppError, runTimeoutError, toAppError } from "../../errors/app-error.js";
import type { TriageGraph } from "../../graphs/ticket-triage/graph.js";
import { buildTriageRunConfig } from "../../graphs/ticket-triage/run-config.js";
import type { EscalationRequest, EscalationResume } from "../../graphs/ticket-triage/schemas.js";
import type { TriageStateValue } from "../../graphs/ticket-triage/state.js";
import { threadIds } from "../../memory/thread-id.js";
import { describeErrorForLog } from "../../observability/redact.js";
import { RunUsageCollector } from "../../observability/run-usage.js";
import type { TurnOutcome } from "../../ports/metrics.js";
import { triageRunVersions } from "../../prompts/registry.js";
import type { SourceRef } from "../../tools/search-knowledge-base.tool.js";
import { ActiveRuns } from "../common/active-runs.js";
import { assertRole } from "../common/auth/assert-role.js";
import { failedTurnOutcome, recordTurnMetrics } from "../common/metrics/turn-metrics.js";
import { CORE } from "../tokens.js";
import type { ResumeBody, TriageResult } from "./dto.js";

/** The lease outlives the run limit, so it cannot expire under a run that is still in time. */
const LEASE_MARGIN_MS = 30_000;

type TriageRunConfig = ReturnType<typeof buildTriageRunConfig>;

/** An escalation interrupt that waits for a lead. */
interface PendingEscalation {
  id: string;
  request: EscalationRequest;
}

type Interrupts = ReadonlyArray<{ id?: string; value?: unknown }>;

/** The first interrupt with an id whose value is an escalation request. */
function findEscalation(interrupts: Interrupts): PendingEscalation | null {
  for (const { id, value } of interrupts) {
    if (id === undefined || typeof value !== "object" || value === null) continue;
    if ((value as { type?: unknown }).type === "escalation") {
      return { id, request: value as EscalationRequest };
    }
  }
  return null;
}

/** The escalation interrupt the triage thread waits on, from the checkpoint; `null` if none. */
async function pendingEscalation(
  graph: TriageGraph,
  config: TriageRunConfig,
): Promise<PendingEscalation | null> {
  const snapshot = await graph.getState({ configurable: config.configurable });
  return findEscalation(snapshot.tasks.flatMap((task) => task.interrupts));
}

/** State sources type `url` as `string | undefined`; the response leaves an absent `url` out. */
function toSourceRef({
  url,
  ...rest
}: NonNullable<TriageStateValue["sources"]>[number]): SourceRef {
  return url === undefined ? rest : { ...rest, url };
}

function awaitingInput(pending: PendingEscalation): TriageResult {
  return { status: "awaiting_input", interruptId: pending.id, request: pending.request };
}

/**
 * Result of a run: `awaiting_input` while `escalate` waits (`invoke` returns the interrupts in
 * `__interrupt__`, ustalenie 75), `completed` otherwise. Every completed run sets `outcome`.
 */
function toTriageResult(result: TriageStateValue & { __interrupt__?: Interrupts }): TriageResult {
  const pending = findEscalation(result.__interrupt__ ?? []);
  if (pending !== null) return awaitingInput(pending);
  if (result.outcome === undefined) throw new Error("triage run ended without an outcome");
  return {
    status: "completed",
    outcome: result.outcome,
    category: result.category,
    priority: result.priority,
    ...(result.draftReply === undefined ? {} : { draftReply: result.draftReply }),
    ...(result.sources === undefined ? {} : { sources: result.sources.map(toSourceRef) }),
    ...(result.assignee === undefined ? {} : { assignee: result.assignee }),
  };
}

@Injectable()
export class TriageService {
  constructor(
    @Inject(CORE) private readonly core: Core,
    @Inject(ActiveRuns) private readonly activeRuns: ActiveRuns,
  ) {}

  /**
   * Triage of one ticket (task 7.6). A ticket whose escalation still waits gets the same
   * `awaiting_input` again, without a new run and without the model.
   */
  async triage(identity: Identity, ticketId: string, requestId: string): Promise<TriageResult> {
    assertRole(identity, ROLES.supportAgent);
    const { triageGraph } = this.core;
    return this.runLeased(identity, ticketId, requestId, async (config) => {
      const pending = await pendingEscalation(triageGraph, config);
      if (pending !== null) return awaitingInput(pending);
      const result = await triageGraph.invoke({ tenantId: identity.tenantId, ticketId }, config);
      return toTriageResult(result);
    });
  }

  /**
   * A lead's assignment of an escalated ticket. Only the interrupt that waits now can be resumed:
   * none, or another id, is `NO_PENDING_APPROVAL` (409), because a `Command` resume with nothing
   * waiting returns the state without an error (ustalenie 4). `decidedBy` is the lead's hash.
   */
  async resume(
    identity: Identity,
    ticketId: string,
    body: ResumeBody,
    requestId: string,
  ): Promise<TriageResult> {
    assertRole(identity, ROLES.supportLead);
    const { triageGraph } = this.core;
    return this.runLeased(identity, ticketId, requestId, async (config) => {
      const pending = await pendingEscalation(triageGraph, config);
      if (pending === null || pending.id !== body.interruptId) {
        throw new AppError("NO_PENDING_APPROVAL", "No pending escalation with this interruptId");
      }
      const value: EscalationResume = {
        interruptId: body.interruptId,
        assignee: body.assignee,
        decidedBy: identity.userIdHash,
      };
      const result = await triageGraph.invoke(
        new Command({ resume: { [body.interruptId]: value } }),
        config,
      );
      return toTriageResult(result);
    });
  }

  /**
   * The pattern of `ConversationsService`: a lease on the triage thread (`THREAD_BUSY` when it is
   * taken), a run registered in `ActiveRuns`, the `RUN_TIMEOUT_MS` limit, and in `finally` the
   * lease released and one `ticket triage` log. Cost comes from `RunUsageCollector`
   * (`handleLLMEnd` of every model call through `usage.record`), which also adds the tokens to
   * the tenant's usage ledger. Every run under the lease records
   * `agent_turn` with `agent: "triage"`: `completed` is `final`, `awaiting_input`
   * `approval_required`, `RUN_ABORTED` `aborted`, any other error `error`.
   */
  private async runLeased(
    identity: Identity,
    ticketId: string,
    requestId: string,
    run: (config: TriageRunConfig) => Promise<TriageResult>,
  ): Promise<TriageResult> {
    const { env, logger, tracing, usage, ports } = this.core;
    const { tenantId } = identity;
    const threadId = threadIds.triage(tenantId, ticketId);
    const lease = await ports.threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + LEASE_MARGIN_MS);
    if (lease === null) throw new AppError("THREAD_BUSY", "Ticket triage is busy");

    const started = performance.now();
    const collector = new RunUsageCollector({
      usage,
      spec: env.MODEL,
      requestId,
      logger,
      metrics: ports.metrics,
      ledger: ports.usageLedger,
      tenantId,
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
    let outcome = "unknown";
    let turnOutcome: TurnOutcome = "error";
    try {
      const config = buildTriageRunConfig({
        tenantId,
        ticketId,
        requestId,
        signal,
        callbacks: [...tracing.callbacks, collector],
        recursionLimit: env.RECURSION_LIMIT,
        versions: triageRunVersions(env),
      });
      const result = await run(config);
      outcome = result.status === "completed" ? result.outcome : result.status;
      turnOutcome = result.status === "completed" ? "final" : "approval_required";
      return result;
    } catch (error: unknown) {
      const thrown = runTimeoutError(signal, error);
      outcome = toAppError(thrown).code;
      turnOutcome = failedTurnOutcome(outcome);
      throw thrown;
    } finally {
      clearTimeout(runTimer);
      unregister();
      recordTurnMetrics(
        ports.metrics,
        [
          {
            type: "agent_turn",
            agent: "triage",
            outcome: turnOutcome,
            durationMs: performance.now() - started,
            timeToFirstEventMs: null,
          },
        ],
        logger,
        requestId,
      );
      try {
        await lease.release();
      } catch (error: unknown) {
        // The response is already decided: a failed release is logged, not thrown. The lease
        // expires after RUN_TIMEOUT_MS plus the margin.
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, ticketId, ...fields }, "lease release failed");
      } finally {
        // Only ids, outcome, time and cost: no ticket subject and no draft text.
        logger.info(
          {
            requestId,
            tenantId,
            ticketId,
            outcome,
            durationMs: Math.round(performance.now() - started),
            costUsd: collector.close().costUsd,
          },
          "ticket triage",
        );
      }
    }
  }
}
