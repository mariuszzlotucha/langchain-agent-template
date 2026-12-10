import type { BaseMessage } from "@langchain/core/messages";
import { Inject, Injectable } from "@nestjs/common";
import { approvalExpiresAt, isApprovalExpired } from "../../agents/support/approval-ttl.js";
import {
  getPendingApprovals,
  proposedAtOf,
  redactApprovalForView,
  toPendingApprovals,
} from "../../agents/support/approvals.js";
import type { SupportTurn } from "../../agents/support/ask.js";
import { createCanaryStreamGuard } from "../../agents/support/canary-stream-guard.js";
import { streamSupportAgent } from "../../agents/support/stream.js";
import { toTranscript } from "../../agents/support/transcript.js";
import { toTurnUsage } from "../../agents/support/turn-usage.js";
import type { Core } from "../../composition.js";
import type { Identity } from "../../domain/identity.js";
import { remainingRefundableMinor } from "../../domain/ticket.js";
import { AppError, toAppError } from "../../errors/app-error.js";
import { threadIds } from "../../memory/thread-id.js";
import { describeErrorForLog } from "../../observability/redact.js";
import type { MetricEvent, TurnOutcome } from "../../ports/metrics.js";
import { supportRunVersions } from "../../prompts/registry.js";
import { toolContextFor } from "../../tools/tool-context.js";
import { ActiveRuns } from "../common/active-runs.js";
import {
  failedTurnOutcome,
  recordTurnMetrics,
  supportAnswerEvents,
} from "../common/metrics/turn-metrics.js";
import { type SseTarget, SseWriter } from "../common/sse/sse-writer.js";
import { CORE } from "../tokens.js";
import type { ConversationView, TicketNow } from "./dto.js";
import { mapStreamChunk } from "./stream-events.js";

/** The lease outlives the run limit, so it cannot expire under a run that is still in time. */
const LEASE_MARGIN_MS = 30_000;

@Injectable()
export class ConversationsService {
  constructor(
    @Inject(CORE) private readonly core: Core,
    @Inject(ActiveRuns) private readonly activeRuns: ActiveRuns,
  ) {}

  /**
   * One agent turn of a conversation as SSE. The route declares the role `support:agent` and
   * `RolesGuard` enforces it before the rate limit, the budget and validation (401 → 403 → 429 →
   * 400), so this service checks no role. Order here: thread lease, pending approvals, then the
   * stream. Every error with a status other than 200 (the refusals before the service, then
   * `THREAD_BUSY` and `APPROVAL_PENDING` here) is thrown before `writer.open()`: after the headers
   * the exception filter can only end the response. A thread that waits on a decision takes no new
   * message: the check runs under the lease, so a decision cannot resume the thread meanwhile.
   * A run that ends on an interrupt sends `approval_required`, `usage` and `done`, without `final`;
   * an answer ends with `usage`, `final` and `done`. `token` events pass a canary guard (task
   * 11.8): text that may start the prompt canary is held and sent as a `token` before the next
   * event other than `token` (before `usage` at the end of the stream); `retry` drops it instead.
   * After a leak no `token` goes out for the rest of the turn, also after `retry`.
   * From the stream on, a run error is an `error` event, then `done`. A client disconnect aborts
   * the run, also one before `writer.open()`. Every path after acquiring the lease releases it and
   * logs one `conversation turn`; the earlier 401, 403, 429, 400 and 409 are logged by the
   * exception filter.
   *
   * A turn whose stream opened records `agent_turn` (`final`, `approval_required`, `aborted` for
   * `RUN_ABORTED`, `error` for any other code) with its duration and the time to the first event
   * other than `error` and `done` (`null` when none was written), both from the start of the
   * request, before the thread lease; the `conversation turn` log counts from the lease. A `final`
   * turn also records `structured_output` and `answer`. An error before `writer.open()` is no turn.
   */
  async streamMessage(
    identity: Identity,
    conversationId: string,
    message: string,
    target: SseTarget,
    requestId: string,
  ): Promise<void> {
    const { env, logger, conversationAgent, tracing, usage, ports, promptCanary } = this.core;
    const threadId = threadIds.conversation(identity, conversationId);
    // The metrics count from the request, the lease included; the log keeps its own `started`.
    const requestStarted = performance.now();
    const lease = await ports.threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + LEASE_MARGIN_MS);
    if (lease === null) throw new AppError("THREAD_BUSY", "Conversation is busy");

    const started = performance.now();
    const writer = new SseWriter(target);
    let opened = false;
    let unregister: (() => void) | undefined;
    let runTimer: ReturnType<typeof setTimeout> | undefined;
    let outcome = "completed";
    let interrupted = false;
    let turn: SupportTurn | undefined;
    let turnOutcome: TurnOutcome = "error";
    let firstEventMs: number | null = null;
    // One guard for the whole turn: a retry does not reset it, so after a leak tokens stay silent.
    const guard = createCanaryStreamGuard(promptCanary);
    const sendEvent = (event: Parameters<SseWriter["send"]>[0]) => {
      if (writer.closed) return;
      firstEventMs ??= performance.now() - requestStarted;
      writer.send(event);
    };
    try {
      const pending = await getPendingApprovals(conversationAgent, {
        configurable: { thread_id: threadId },
      });
      if (pending.length > 0) {
        throw new AppError("APPROVAL_PENDING", "Conversation waits on an approval decision");
      }
      writer.open();
      opened = true;
      const controller = new AbortController();
      writer.onClientClose(() => controller.abort(new DOMException("Client closed", "AbortError")));
      unregister = this.activeRuns.register(controller);
      // A client gone before `open()` emits no `close` event: abort the run here instead.
      if (writer.closed) controller.abort(new DOMException("Client closed", "AbortError"));
      // Own timer instead of `AbortSignal.timeout`, so `finally` can clear it when the run ends early.
      // The `TimeoutError` reason keeps the `RUN_TIMEOUT` mapping in `streamSupportAgent`.
      const timeout = new AbortController();
      runTimer = setTimeout(
        () => timeout.abort(new DOMException("Run timed out", "TimeoutError")),
        env.RUN_TIMEOUT_MS,
      );
      const signal = AbortSignal.any([controller.signal, timeout.signal]);
      try {
        // The same `threadId` as the lease: the lease guards the thread the checkpointer writes.
        turn = await streamSupportAgent(
          {
            agent: conversationAgent,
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
            threadId,
            signal,
            recursionLimit: env.RECURSION_LIMIT,
            context: toolContextFor(identity, requestId),
            onChunk: (chunk) => {
              const events = mapStreamChunk(chunk);
              if (events.some((event) => event.type === "approval_required")) interrupted = true;
              if (writer.closed) return;
              for (const event of events) {
                if (event.type === "retry") {
                  // The client drops the failed attempt's text; its held tail goes with it.
                  guard.discard();
                  sendEvent(event);
                  continue;
                }
                if (event.type !== "token") {
                  // The held tail belongs before this event; after a leak `flush` gives "".
                  const tail = guard.flush();
                  if (tail !== "") sendEvent({ type: "token", data: { text: tail } });
                  sendEvent(event);
                  continue;
                }
                const text = guard.push(event.data.text);
                if (text !== "") sendEvent({ type: "token", data: { text } });
              }
            },
          },
        );
        // The held tail could have been the start of the canary; the stream has ended without it.
        const tail = guard.flush();
        if (tail !== "") sendEvent({ type: "token", data: { text: tail } });
        // After the stream: the totals are known only when the run has ended.
        sendEvent({ type: "usage", data: toTurnUsage(turn, env.CONTEXT_BUDGET_TOKENS) });
        // The run waits on a decision: its text is no answer yet (the decision route gives it).
        if (interrupted) {
          outcome = "awaiting_approval";
          turnOutcome = "approval_required";
        } else {
          sendEvent({ type: "final", data: turn.answer });
          turnOutcome = "final";
        }
      } catch (error: unknown) {
        const { code, message: errorMessage } = toAppError(error);
        outcome = code;
        turnOutcome = failedTurnOutcome(code);
        // A no-op after a client disconnect: `send` writes nothing once the writer is closed.
        writer.send({ type: "error", data: { code, message: errorMessage, requestId } });
      }
    } catch (error: unknown) {
      // Only `writer.open()` and what precedes the run (`APPROVAL_PENDING`) get here: the run's own
      // errors are events.
      outcome = toAppError(error).code;
      throw error;
    } finally {
      clearTimeout(runTimer);
      if (opened) {
        writer.send({ type: "done", data: {} });
        writer.close();
        const events: MetricEvent[] = [
          {
            type: "agent_turn",
            agent: "support",
            outcome: turnOutcome,
            durationMs: performance.now() - requestStarted,
            timeToFirstEventMs: firstEventMs,
          },
        ];
        if (turnOutcome === "final" && turn !== undefined) {
          events.push(
            ...supportAnswerEvents(turn.answer, turn.structuredOutput, {
              streamLeaked: guard.leaked,
            }),
          );
        } else if (guard.leaked) {
          // A turn without an answer (interrupt, error) whose stream held back the canary.
          events.push({ type: "prompt_leak", agent: "support" });
        }
        recordTurnMetrics(ports.metrics, events, logger, requestId);
      }
      unregister?.();
      try {
        // An aborted stream throws about 100 ms after the abort, but a tool may keep running in the
        // background with an aborted `runtime.signal`: the lease is released before it ends.
        // Today the only tool (`get_ticket`) only reads. Tools with side effects (task 5.4, refunds)
        // must check `runtime.signal` before they act.
        await lease.release();
      } catch (error: unknown) {
        // The stream is already sent: a failed release (database gone) is logged, not thrown.
        // The lease expires after RUN_TIMEOUT_MS plus the margin.
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, conversationId, ...fields }, "lease release failed");
      } finally {
        // No `thread_id`, message or answer text: only ids, model, outcome, cost and counts.
        // A failed run's cost is in its `chat run failed` log, so here it is `null`.
        logger.info(
          {
            requestId,
            conversationId,
            tenantId: identity.tenantId,
            userIdHash: identity.userIdHash,
            model: env.MODEL,
            durationMs: Math.round(performance.now() - started),
            outcome,
            usage: turn?.usage ?? null,
            costUsd: turn?.costUsd ?? null,
            modelCalls: turn?.modelCalls ?? null,
            failedModelCalls: turn?.failedModelCalls ?? null,
          },
          "conversation turn",
        );
      }
    }
  }

  /**
   * The conversation of the caller (task 7.5): its transcript and the approvals it waits on, each
   * with the ticket's state now next to the description written at the proposal (task 11.26),
   * and its deadline: `expiresAt` is `snapshot.createdAt` plus `APPROVAL_TTL_HOURS` (`null` without
   * a valid `createdAt`), `expired` as `decide` sees it now. Read from the checkpoint without the
   * lease. A thread without a checkpoint is `NOT_FOUND`.
   */
  async getConversation(identity: Identity, conversationId: string): Promise<ConversationView> {
    const { conversationAgent, tickets, env, ports, promptCanary } = this.core;
    const threadId = threadIds.conversation(identity, conversationId);
    const snapshot = await conversationAgent.graph.getState({
      configurable: { thread_id: threadId },
    });
    if (snapshot.createdAt === undefined) {
      throw new AppError("NOT_FOUND", "Conversation not found");
    }
    const messages = (snapshot.values as { messages?: BaseMessage[] }).messages ?? [];
    const approvals = toPendingApprovals(snapshot.tasks.flatMap((task) => task.interrupts));
    const proposedAt = proposedAtOf(snapshot.createdAt);
    const expiresAt =
      proposedAt === null
        ? null
        : approvalExpiresAt(proposedAt, env.APPROVAL_TTL_HOURS).toISOString();
    const expired = isApprovalExpired(proposedAt, ports.clock.now(), env.APPROVAL_TTL_HOURS);
    const pendingApprovals = await Promise.all(
      approvals.map(async (approval) => {
        const ticketId = approval.args.ticketId;
        let ticketNow: TicketNow | null = null;
        if (typeof ticketId === "string") {
          const ticket = await tickets.findById(identity.tenantId, ticketId);
          if (ticket !== null) {
            ticketNow = { status: ticket.status, remainingMinor: remainingRefundableMinor(ticket) };
          }
        }
        const view = redactApprovalForView(approval, { canary: promptCanary });
        return { ...view, ticketNow, expiresAt, expired };
      }),
    );
    return {
      conversationId,
      messages: toTranscript(messages, { canary: promptCanary }),
      pendingApprovals,
    };
  }
}
