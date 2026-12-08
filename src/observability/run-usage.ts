import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { Serialized } from "@langchain/core/load/serializable";
import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import type { Logger } from "pino";
import { utcDay } from "../domain/usage-day.js";
import type { Clock } from "../ports/clock.js";
import type { MetricEvent, Metrics } from "../ports/metrics.js";
import type { UsageLedger } from "../ports/usage-ledger.js";
import type { ModelReply, ModelUsage, UsageRecorder } from "./model-usage.js";
import { describeErrorForLog } from "./redact.js";
import { estimateTokens } from "./token-estimate.js";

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
  /** `inputTokens` of the last successful call with usage; 0 without one. */
  lastInputTokens: number;
  /** Estimated composition of `lastInputTokens`; zeros without a successful call with usage. */
  estimatedInput: EstimatedInput;
}

/**
 * Estimated composition of the input of one model call (`estimateTokens`, not the provider's
 * count). `otherTokens` is the rest of the reported input: system prompt, tool schemas and the
 * error of the estimate; never below 0.
 */
export interface EstimatedInput {
  /** Text of the user and assistant messages of the call's input. */
  historyTokens: number;
  /** Text of the tool results of the call's input. */
  toolResultTokens: number;
  otherTokens: number;
}

/** What `handleChatModelStart` estimates from the input messages of a call. */
interface InputEstimate {
  historyTokens: number;
  toolResultTokens: number;
}

export interface RunUsageCollectorDeps {
  usage: UsageRecorder;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  /** `FALLBACK_MODEL` spec: prices the calls of the fallback model. `null` or unset: none. */
  fallbackSpec?: string | null | undefined;
  requestId: string;
  logger: Logger;
  /** Gets one `model_call` per model call, also for a call that ends after `close()`. */
  metrics: Metrics;
  /** Gets the input and output tokens of every call with usage, also one after `close()`. */
  ledger: UsageLedger;
  /** Tenant of the run: `handleLLMEnd` gets no run metadata, so it comes in here. */
  tenantId: string;
  /** Gives the UTC day (`utcDay`) a call's tokens are added to. */
  clock: Clock;
  /** Clock of the call durations, in ms. Default: `performance.now`. */
  nowMs?: () => number;
}

/** What `handleChatModelStart` keeps per run id until the run's end or error. */
interface RunStart {
  spec: string;
  startedMs: number;
  estimate: InputEstimate;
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
 *
 * Every call, also one after `close()` (it is a real cost), goes to `metrics` as one `model_call`
 * labelled with the provider and model of the same spec. A failing metrics sink is logged as
 * `model call metric failed` and never fails the model call.
 *
 * Every call that ended with usage above 0, also one after `close()`, adds its input and output
 * tokens to `ledger` for `tenantId` and the UTC day of `clock`. `handleLLMEnd` awaits that write
 * as its last step, after the totals: the ledger is complete when the run returns, and a
 * `close()` during a slow write still counts the call. A failed write is logged as
 * `usage ledger write failed` and changes neither the totals nor the model call. A failed model
 * call writes nothing.
 */
export class RunUsageCollector extends BaseCallbackHandler {
  name = "run_usage_collector";

  readonly #deps: RunUsageCollectorDeps;
  #usage: ModelUsage | null = null;
  #costUsd: number | null = 0;
  #modelCalls = 0;
  #failedModelCalls = 0;
  #closed: RunTotals | null = null;
  /** Input of the last successful call with usage: reported tokens and their estimate. */
  #lastInput: { inputTokens: number; estimate: InputEstimate } | null = null;
  /** Spec and start time of each chat model run between its start and its end or error. */
  readonly #runs = new Map<string, RunStart>();
  readonly #nowMs: () => number;

  constructor(deps: RunUsageCollectorDeps) {
    super({ _awaitHandler: true });
    this.#deps = deps;
    this.#nowMs = deps.nowMs ?? (() => performance.now());
  }

  override handleChatModelStart(
    _llm: Serialized,
    messages: BaseMessage[][],
    runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    this.#runs.set(runId, {
      spec: this.#specOf(metadata?.ls_model_name),
      startedMs: this.#nowMs(),
      estimate: estimateInput(messages[0] ?? []),
    });
  }

  /** The fallback spec when `modelName` is the fallback's model only; otherwise `spec`. */
  #specOf(modelName: unknown): string {
    const { spec, fallbackSpec } = this.#deps;
    if (fallbackSpec === null || fallbackSpec === undefined) return spec;
    if (modelName === undefined || modelName === modelPart(spec)) return spec;
    return modelName === modelPart(fallbackSpec) ? fallbackSpec : spec;
  }

  /**
   * Everything before the ledger write runs synchronously, so the totals are set when this
   * method returns its promise; only the write is awaited.
   */
  override async handleLLMEnd(output: LLMResult, runId: string): Promise<void> {
    const { usage, requestId } = this.#deps;
    const { spec, durationMs, estimate } = this.#takeRun(runId);
    const recorded = usage.record(spec, modelReply(output), requestId);
    this.#recordMetric(spec, {
      outcome: "ok",
      durationMs,
      usage: recorded.usage,
      costUsd: recorded.costUsd,
    });
    this.#addToTotals(spec, recorded, estimate);
    await this.#addToLedger(recorded.usage);
  }

  /** Adds an ended call to the totals; after `close()` logs it as `late model usage` instead. */
  #addToTotals(
    spec: string,
    recorded: { usage: ModelUsage | null; costUsd: number | null },
    estimate: InputEstimate,
  ): void {
    if (this.#closed !== null) {
      const { requestId, logger } = this.#deps;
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
      this.#lastInput = { inputTokens: recorded.usage.inputTokens, estimate };
    }
    this.#costUsd =
      this.#costUsd === null || recorded.costUsd === null ? null : this.#costUsd + recorded.costUsd;
  }

  /**
   * Adds the input and output tokens of one call to the tenant's UTC day and waits for the write.
   * No usage, 0 tokens or a count that is not a finite, non-negative number: no write. A failing
   * ledger is logged on `warn` without the stack and never fails the model call.
   */
  async #addToLedger(usage: ModelUsage | null): Promise<void> {
    if (usage === null) return;
    // A count that is NaN, infinite or negative would poison the day's counter: the in-memory
    // ledger would hold NaN and the tenant budget guard would refuse the tenant until midnight.
    if (!isTokenCount(usage.inputTokens) || !isTokenCount(usage.outputTokens)) return;
    const tokens = usage.inputTokens + usage.outputTokens;
    if (tokens <= 0) return;
    const { ledger, tenantId, clock } = this.#deps;
    try {
      await ledger.add(tenantId, utcDay(clock.now()), tokens);
    } catch (error: unknown) {
      try {
        const { requestId, logger } = this.#deps;
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, tenantId, ...fields }, "usage ledger write failed");
      } catch {
        // A failing logger must not fail the model call either.
      }
    }
  }

  /**
   * A failed call is counted in `failedModelCalls`. Its cost is unknown only when the error
   * carries usage (the provider got that far and may bill it); a transient error without usage
   * (503, timeout) is usually not billed and leaves the cost of the other calls as it is.
   */
  override handleLLMError(error: unknown, runId: string): void {
    const { spec, durationMs } = this.#takeRun(runId);
    this.#recordMetric(spec, { outcome: "error", durationMs, usage: null, costUsd: null });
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

  /**
   * Spec of the run (the fallback's or `spec`), its duration and its input estimate (0 and zeros
   * without a known start); forgets the run.
   */
  #takeRun(runId: string): { spec: string; durationMs: number; estimate: InputEstimate } {
    const run = this.#runs.get(runId);
    this.#runs.delete(runId);
    if (run === undefined) {
      return {
        spec: this.#deps.spec,
        durationMs: 0,
        estimate: { historyTokens: 0, toolResultTokens: 0 },
      };
    }
    return {
      spec: run.spec,
      durationMs: this.#nowMs() - run.startedMs,
      estimate: run.estimate,
    };
  }

  /** One `model_call`; a throwing sink is logged on `warn` and never fails the model call. */
  #recordMetric(
    spec: string,
    call: Pick<
      Extract<MetricEvent, { type: "model_call" }>,
      "outcome" | "durationMs" | "usage" | "costUsd"
    >,
  ): void {
    try {
      this.#deps.metrics.record({
        type: "model_call",
        provider: providerPart(spec),
        model: modelPart(spec),
        ...call,
      });
    } catch (error: unknown) {
      try {
        const { requestId, logger } = this.#deps;
        const { stack: _stack, ...fields } = describeErrorForLog(error);
        logger.warn({ requestId, model: spec, ...fields }, "model call metric failed");
      } catch {
        // A failing logger must not fail the model call either.
      }
    }
  }

  /** Fixes and returns the totals; later calls return the same totals. */
  close(): RunTotals {
    this.#closed ??= {
      usage: this.#usage,
      costUsd: this.#modelCalls === this.#failedModelCalls ? null : this.#costUsd,
      modelCalls: this.#modelCalls,
      failedModelCalls: this.#failedModelCalls,
      ...lastInputTotals(this.#lastInput),
    };
    return this.#closed;
  }
}

/**
 * Estimated tokens of the user and assistant messages (`historyTokens`) and of the tool results
 * (`toolResultTokens`) of one call's input. Tool call arguments and other messages (the system
 * prompt) fall into `otherTokens`.
 */
function estimateInput(messages: readonly BaseMessage[]): InputEstimate {
  let historyTokens = 0;
  let toolResultTokens = 0;
  for (const message of messages) {
    if (ToolMessage.isInstance(message)) toolResultTokens += estimateTokens(message.text);
    else if (HumanMessage.isInstance(message) || AIMessage.isInstance(message)) {
      historyTokens += estimateTokens(message.text);
    }
  }
  return { historyTokens, toolResultTokens };
}

/** `lastInputTokens` and `estimatedInput` of the totals; zeros without a call with usage. */
function lastInputTotals(
  last: { inputTokens: number; estimate: InputEstimate } | null,
): Pick<RunTotals, "lastInputTokens" | "estimatedInput"> {
  if (last === null) {
    return {
      lastInputTokens: 0,
      estimatedInput: { historyTokens: 0, toolResultTokens: 0, otherTokens: 0 },
    };
  }
  const { inputTokens, estimate } = last;
  return {
    lastInputTokens: inputTokens,
    estimatedInput: {
      ...estimate,
      otherTokens: Math.max(0, inputTokens - estimate.historyTokens - estimate.toolResultTokens),
    },
  };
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

/** `<provider>` of `<provider>:<model>`. */
function providerPart(spec: string): string {
  return spec.slice(0, Math.max(0, spec.indexOf(":")));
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

/** True for a token count a ledger can add: a finite number that is not negative. */
function isTokenCount(tokens: number): boolean {
  return Number.isFinite(tokens) && tokens >= 0;
}
