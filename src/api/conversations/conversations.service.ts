import { Inject, Injectable } from "@nestjs/common";
import type { SupportTurn } from "../../agents/support/ask.js";
import { streamSupportAgent } from "../../agents/support/stream.js";
import type { Core } from "../../composition.js";
import { type Identity, ROLES } from "../../domain/identity.js";
import { AppError, toAppError } from "../../errors/app-error.js";
import { threadIds } from "../../memory/thread-id.js";
import { describeErrorForLog } from "../../observability/redact.js";
import { toolContextFor } from "../../tools/tool-context.js";
import { ActiveRuns } from "../common/active-runs.js";
import { assertRole } from "../common/auth/assert-role.js";
import { type SseTarget, SseWriter } from "../common/sse/sse-writer.js";
import { CORE } from "../tokens.js";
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
   * One agent turn of a conversation as SSE. Order: role, thread lease, then the stream. Every
   * error with a status other than 200 (`FORBIDDEN`, `VALIDATION_FAILED`, `THREAD_BUSY`) is thrown
   * before `writer.open()`: after the headers the exception filter can only end the response.
   * From the stream on, a run error is an `error` event, then `done`. A client disconnect aborts
   * the run, also one before `writer.open()`. Every path after acquiring the lease releases it and
   * logs one `conversation turn`; the earlier 400, 403 and 409 are logged by the exception filter.
   */
  async streamMessage(
    identity: Identity,
    conversationId: string,
    message: string,
    target: SseTarget,
    requestId: string,
  ): Promise<void> {
    const { env, logger, conversationAgent, tracing, usage, ports } = this.core;
    assertRole(identity, ROLES.supportAgent);
    const threadId = threadIds.conversation(identity, conversationId);
    const lease = await ports.threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + LEASE_MARGIN_MS);
    if (lease === null) throw new AppError("THREAD_BUSY", "Conversation is busy");

    const started = performance.now();
    const writer = new SseWriter(target);
    let opened = false;
    let unregister: (() => void) | undefined;
    let runTimer: ReturnType<typeof setTimeout> | undefined;
    let outcome = "completed";
    let turn: SupportTurn | undefined;
    try {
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
            usage,
            callbacks: tracing.callbacks,
            logger,
          },
          message,
          {
            threadId,
            signal,
            recursionLimit: env.RECURSION_LIMIT,
            context: toolContextFor(identity, requestId),
            onChunk: (chunk) => {
              if (writer.closed) return;
              for (const event of mapStreamChunk(chunk)) writer.send(event);
            },
          },
        );
        writer.send({ type: "final", data: turn.answer });
      } catch (error: unknown) {
        const { code, message: errorMessage } = toAppError(error);
        outcome = code;
        // A no-op after a client disconnect: `send` writes nothing once the writer is closed.
        writer.send({ type: "error", data: { code, message: errorMessage, requestId } });
      }
    } catch (error: unknown) {
      // Only `writer.open()` and what precedes the run get here: the run's own errors are events.
      outcome = toAppError(error).code;
      throw error;
    } finally {
      clearTimeout(runTimer);
      if (opened) {
        writer.send({ type: "done", data: {} });
        writer.close();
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
          },
          "conversation turn",
        );
      }
    }
  }
}
