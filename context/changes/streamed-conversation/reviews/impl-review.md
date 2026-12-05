<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Rozmowa ze strumieniem SSE (S-03)

- **Plan**: context/changes/streamed-conversation/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | WARNING |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success Criteria: `npm run typecheck`, `npm run lint` and `npm test` pass (42 files, 428 tests). `npm test -- tests/unit/architecture.test.ts tests/unit/agents/support-stream.test.ts tests/unit/api` passes (14 files, 136 tests). Manual rows 4.3 and 4.4 are still pending; none is falsely checked.

## Findings

### F1 — Timeout during a tool step can end as INTERNAL instead of RUN_TIMEOUT

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/stream.ts:83, src/errors/app-error.ts:145-152
- **Detail**: When `signal.reason` is a `TimeoutError`, `abortError` returns `runTimeoutError(signal, error)` unchanged. `runTimeoutError` maps only errors named `AbortError`. The pregel runner rejects with `new Error("Abort")` (`node_modules/@langchain/langgraph/dist/pregel/runner.js:128,133`; ustalenie 68). If that error wins the race (e.g. timeout while a tool runs), `toAppError` gives `INTERNAL`. The tests cover only the path where the signal reason itself is thrown. Unverified whether this race happens in practice.
- **Fix**: In `abortError`, when `signal.aborted` and the reason is a `TimeoutError`, return `new AppError("RUN_TIMEOUT", "Run timed out", undefined, { cause: error })` whatever was thrown. Add a test where the stub/real agent throws `new Error("Abort")` after a timeout.
  - Strength: Makes the code independent of which error wins the race; mirrors the existing AbortError branch.
  - Tradeoff: Small; one branch and one test.
  - Confidence: HIGH — the mapping gap is visible in code.
  - Blind spot: Not reproduced with the real pregel runner.
- **Decision**: FIXED (abortError: TimeoutError reason → RUN_TIMEOUT; test)

### F2 — Client disconnect before `writer.open()` is not detected

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/common/sse/sse-writer.ts:46-55, src/api/conversations/conversations.service.ts:52-56
- **Detail**: The `close` listener is attached in `open()`, and `onClientClose` only after that. If the response already emitted `close` (client left during guard, pipes or `acquire`), nobody hears it. The run goes on to the end or to `RUN_TIMEOUT_MS`: full model cost and the lease held. Small window, not reproduced.
- **Fix**: In `open()`, check `target.destroyed` (add to `SseTarget`) and mark the writer closed at once; the service skips the run when `writer.closed` after `open()`. Add a service test with an already destroyed target.
  - Strength: Closes the RF3 gap for every timing, not only after `open()`.
  - Tradeoff: `SseTarget` grows by one field; the fake target in tests needs it.
  - Confidence: MEDIUM — Express `Response` exposes `destroyed`; not tested on a real socket.
  - Blind spot: Behaviour of `flushHeaders` on an already destroyed socket.
- **Decision**: FIXED (SseTarget.destroyed; writer closed in open(); service aborts run; tests)

### F3 — Shared `common/sse` imports from the `conversations` feature

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architecture
- **Location**: src/api/common/sse/sse-writer.ts:1
- **Detail**: `sse-writer.ts` imports `formatSseEvent` and `SseEvent` from `src/api/conversations/stream-events.ts`. The dependency goes from `common` to a feature; approvals (5.4, 7.5) will reuse the writer.
- **Fix**: Move `SseEvent` and `formatSseEvent` to `src/api/common/sse/sse-event.ts`; keep `mapStreamChunk` in `conversations/stream-events.ts`.
- **Decision**: FIXED (SseEvent, ApprovalRequired, formatSseEvent → src/api/common/sse/sse-event.ts)

### F4 — Run registered after `abortAll` is not aborted at shutdown

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/core.module.ts (beforeApplicationShutdown), src/api/common/active-runs.ts
- **Detail**: Nest calls `beforeApplicationShutdown` before it closes the HTTP server (`nest-application-context.js:164-167`). A request that registers between `abortAll` and `server.close` is not aborted, and `server.close` waits up to `RUN_TIMEOUT_MS`.
- **Fix**: Add a `shuttingDown` flag to `ActiveRuns`; `register` after `abortAll` aborts the controller at once.
  - Strength: Shutdown time stays bounded with no new dependencies.
  - Tradeoff: Slightly more state in `ActiveRuns`; one more test.
  - Confidence: MEDIUM — order of hooks read from Nest source, window not reproduced.
  - Blind spot: Orchestrator grace period may make it irrelevant.
- **Decision**: FIXED (ActiveRuns.shutdownReason: register after abortAll aborts at once; test)

### F5 — `token` events are sent before answer validation

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/stream-events.ts:66-73
- **Detail**: `token` carries raw `AIMessageChunk` text, also from attempts that `StructuredAnswerRetry` rejects, and is not cut to `SUPPORT_ANSWER_MAX_CHARS`. No output guard exists today (`src/middleware/stack.ts`), so nothing leaks now; a future `afterModel` guardrail would run after the client saw the text.
- **Fix**: Note in the SSE contract (comment at `SseEvent`) that `final` replaces the tokens and that output guardrails must sit before token streaming.
- **Decision**: FIXED (contract comment at SseEvent)

### F6 — `mapToolCalls` uses only the last `AIMessage` of an update

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/api/conversations/stream-events.ts:107-117
- **Detail**: The plan says every tool call in `model_request.messages` gives `tool_call`. The final update under `toolStrategy` repeats the whole turn, so the code takes only the last `AIMessage`. Justified, tested and recorded in ustalenie 67. An update with several new `AIMessage`s would lose the earlier ones; this does not happen with today's agent.
- **Fix**: No code change; keep ustalenie 67 as the record.
- **Decision**: ACCEPTED (no code change; ustalenie 67 is the record)

### F7 — `conversation turn` log: null cost on failure and no log for 400/403/409

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/api/conversations/conversations.service.ts:30,96-111
- **Detail**: On a failed run `usage`, `costUsd` and `modelCalls` are `null`; the cost is in the `chat run failed` log. Requests rejected before `acquire` write no `conversation turn` log, only the filter's `request rejected`. The doc comment at `:30` says every path logs.
- **Fix**: Correct the doc comment at `:30` to "every path after acquiring the lease".
- **Decision**: FIXED (doc comment corrected)

### F8 — Backpressure ignored and expired leases not evicted

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/sse/sse-writer.ts:83-85, src/adapters/in-memory-thread-lease.ts:19-30
- **Detail**: `write()` ignores `false` from `res.write`, so a slow client buffers the whole run in memory (bounded by model output). `InMemoryThreadLease` replaces an expired entry only on the next `acquire` of the same thread; every service path releases in `finally`, so the map is bounded by concurrent runs.
- **Fix**: Leave as is; revisit with the Postgres lease (S-04) and rate limits (S-10).
- **Decision**: ACCEPTED (revisit in S-04 Postgres lease and S-10 rate limits)

### F9 — Static `conversationIdPipe` called in the handler

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/api/conversations/conversations.controller.ts:15,36
- **Detail**: `conversationIdPipe` does not depend on env, so it could be a decorator argument: `@Param("conversationId", new ZodValidationPipe(conversationIdSchema))`. Only `bodyPipe` needs env, as in `chat.controller.ts`.
- **Fix**: Move the id pipe into the `@Param` decorator.
- **Decision**: FIXED (pipe moved into @Param)
