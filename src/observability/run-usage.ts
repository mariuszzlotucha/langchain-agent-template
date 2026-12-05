import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { AIMessage } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import type { Logger } from "pino";
import type { ModelReply, ModelUsage, UsageRecorder } from "./model-usage.js";
import { describeErrorForLog } from "./redact.js";

/** Sum over the model calls of one turn. */
export interface RunTotals {
  /** `null` when none of the calls reported usage. */
  usage: ModelUsage | null;
  /** `null` when any call has no known cost, or when there was no call. */
  costUsd: number | null;
  modelCalls: number;
}

export interface RunUsageCollectorDeps {
  usage: UsageRecorder;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  requestId: string;
  logger: Logger;
}

/**
 * Usage and cost of one agent turn, counted per model call from `handleLLMEnd`, so a run that
 * throws (run limit, time limit) still has the cost of the calls that ended before it. The
 * closing message `toolStrategy` appends is not a model call, so it is not counted (ustalenie 56).
 *
 * `_awaitHandler` makes the callback manager await these hooks inside the model call: without it
 * they run in a background queue and the sum read after `invoke` may miss the last call.
 * After `close()` the totals are fixed: a call that ends later (a provider that ignores the abort
 * signal) still goes through `usage.record` (its `model usage` log and the recorder's counters),
 * is logged as `late model usage` too, and is not added to the closed totals. A call that fails
 * after `close()` is logged as `late model error` (redacted, without the stack).
 *
 * Every chat model run in the callback tree is priced with `spec`, because callbacks are
 * inherited. That is right only while the agent's model is the only model in the run. A second
 * model (one called inside a tool, a fallback middleware) needs its own spec, e.g. from
 * `ls_model_name` in `handleChatModelStart`, keyed by run id.
 */
export class RunUsageCollector extends BaseCallbackHandler {
  name = "run_usage_collector";

  readonly #deps: RunUsageCollectorDeps;
  #usage: ModelUsage | null = null;
  #costUsd: number | null = 0;
  #modelCalls = 0;
  #closed: RunTotals | null = null;

  constructor(deps: RunUsageCollectorDeps) {
    super({ _awaitHandler: true });
    this.#deps = deps;
  }

  override handleLLMEnd(output: LLMResult, _runId: string): void {
    const { usage, spec, requestId, logger } = this.#deps;
    const recorded = usage.record(spec, modelReply(output), requestId);
    if (this.#closed !== null) {
      logger.warn(
        { requestId, model: spec, usage: recorded.usage, costUsd: recorded.costUsd },
        "late model usage",
      );
      return;
    }
    this.#modelCalls += 1;
    if (recorded.usage !== null) {
      this.#usage =
        this.#usage === null ? { ...recorded.usage } : addUsage(this.#usage, recorded.usage);
    }
    this.#costUsd =
      this.#costUsd === null || recorded.costUsd === null ? null : this.#costUsd + recorded.costUsd;
  }

  /** A failed call may still be billed, so its cost is unknown. */
  override handleLLMError(error: unknown, _runId: string): void {
    if (this.#closed !== null) {
      const { requestId, spec, logger } = this.#deps;
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.warn({ requestId, model: spec, ...fields }, "late model error");
      return;
    }
    this.#modelCalls += 1;
    this.#costUsd = null;
  }

  /** Fixes and returns the totals; later calls return the same totals. */
  close(): RunTotals {
    this.#closed ??= {
      usage: this.#usage,
      costUsd: this.#modelCalls === 0 ? null : this.#costUsd,
      modelCalls: this.#modelCalls,
    };
    return this.#closed;
  }
}

/**
 * The reply of one chat model call. A generation without an AI message (not expected from a chat
 * model) is recorded as a reply without `usage_metadata`.
 */
function modelReply(output: LLMResult): ModelReply {
  const generation = output.generations[0]?.[0];
  const message = generation !== undefined && "message" in generation ? generation.message : null;
  return AIMessage.isInstance(message) ? message : new AIMessage("");
}

function addUsage(a: ModelUsage, b: ModelUsage): ModelUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  };
}
