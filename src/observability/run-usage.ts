import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { Serialized } from "@langchain/core/load/serializable";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import type { Logger } from "pino";
import type { ModelReply, ModelUsage, UsageRecorder } from "./model-usage.js";
import { describeErrorForLog } from "./redact.js";

/** Sum over the model calls of one turn. */
export interface RunTotals {
  /** `null` when none of the calls reported usage. */
  usage: ModelUsage | null;
  /**
   * `null` when any call that ended has no known cost, when a failed call carried usage (it may be
   * billed), or when no call ended. A failed call without usage adds nothing.
   */
  costUsd: number | null;
  /** Every model call, failed ones included. */
  modelCalls: number;
  /** Calls that ended with an error (retried attempts, the main model before the fallback). */
  failedModelCalls: number;
}

export interface RunUsageCollectorDeps {
  usage: UsageRecorder;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  /** `FALLBACK_MODEL` spec: prices the calls of the fallback model. `null` or unset: none. */
  fallbackSpec?: string | null | undefined;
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
 * inherited, except a run of the fallback model: `handleChatModelStart` keeps, per run id, the
 * spec whose model part equals the run's `ls_model_name`. When the main and the fallback model
 * have the same model name (e.g. one model from two providers), `spec` wins: the cost is then
 * wrong only if the two providers price it differently. A model called inside a tool still gets
 * `spec`.
 */
export class RunUsageCollector extends BaseCallbackHandler {
  name = "run_usage_collector";

  readonly #deps: RunUsageCollectorDeps;
  #usage: ModelUsage | null = null;
  #costUsd: number | null = 0;
  #modelCalls = 0;
  #failedModelCalls = 0;
  #closed: RunTotals | null = null;
  /** Spec of each chat model run between its start and its end or error. */
  readonly #runSpecs = new Map<string, string>();

  constructor(deps: RunUsageCollectorDeps) {
    super({ _awaitHandler: true });
    this.#deps = deps;
  }

  override handleChatModelStart(
    _llm: Serialized,
    _messages: BaseMessage[][],
    runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    const { spec, fallbackSpec } = this.#deps;
    if (fallbackSpec === null || fallbackSpec === undefined) return;
    const modelName = metadata?.ls_model_name;
    if (modelName === undefined || modelName === modelPart(spec)) return;
    if (modelName === modelPart(fallbackSpec)) this.#runSpecs.set(runId, fallbackSpec);
  }

  override handleLLMEnd(output: LLMResult, runId: string): void {
    const { usage, requestId, logger } = this.#deps;
    const spec = this.#takeSpec(runId);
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

  /**
   * A failed call is counted in `failedModelCalls`. Its cost is unknown only when the error
   * carries usage (the provider got that far and may bill it); a transient error without usage
   * (503, timeout) is usually not billed and leaves the cost of the other calls as it is.
   */
  override handleLLMError(error: unknown, runId: string): void {
    const spec = this.#takeSpec(runId);
    if (this.#closed !== null) {
      const { requestId, logger } = this.#deps;
      const { stack: _stack, ...fields } = describeErrorForLog(error);
      logger.warn({ requestId, model: spec, ...fields }, "late model error");
      return;
    }
    this.#modelCalls += 1;
    this.#failedModelCalls += 1;
    if (carriesUsage(error)) this.#costUsd = null;
  }

  /** Spec of the run (the fallback's or `spec`); forgets the run. */
  #takeSpec(runId: string): string {
    const spec = this.#runSpecs.get(runId) ?? this.#deps.spec;
    this.#runSpecs.delete(runId);
    return spec;
  }

  /** Fixes and returns the totals; later calls return the same totals. */
  close(): RunTotals {
    this.#closed ??= {
      usage: this.#usage,
      costUsd: this.#modelCalls === this.#failedModelCalls ? null : this.#costUsd,
      modelCalls: this.#modelCalls,
      failedModelCalls: this.#failedModelCalls,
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

/** Whether a model error has a `usage` or `usage_metadata` object (tokens the provider counted). */
function carriesUsage(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { usage, usage_metadata } = error as { usage?: unknown; usage_metadata?: unknown };
  return (
    (typeof usage === "object" && usage !== null) ||
    (typeof usage_metadata === "object" && usage_metadata !== null)
  );
}

/** `<model>` of `<provider>:<model>`; the model part may itself contain `:`. */
function modelPart(spec: string): string {
  return spec.slice(spec.indexOf(":") + 1);
}

function addUsage(a: ModelUsage, b: ModelUsage): ModelUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  };
}
