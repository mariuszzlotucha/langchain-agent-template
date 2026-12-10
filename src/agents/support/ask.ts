import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { HumanMessage } from "@langchain/core/messages";
import type { Logger } from "pino";
import { runTimeoutError, toAppError } from "../../errors/app-error.js";
import type { ModelUsage, UsageRecorder } from "../../observability/model-usage.js";
import { type EstimatedInput, RunUsageCollector } from "../../observability/run-usage.js";
import type { Clock } from "../../ports/clock.js";
import type { Metrics, StructuredOutputOutcome } from "../../ports/metrics.js";
import type { UsageLedger } from "../../ports/usage-ledger.js";
import type { RunVersions } from "../../prompts/registry.js";
import type { ToolContext } from "../../tools/tool-context.js";
import { type FinalAnswer, finalizeSupportAnswer } from "./finalize.js";
import { buildSupportRunConfig } from "./run-config.js";
import type { SupportAgent } from "./support.agent.js";
import { SUPPORT_ANSWER_TOOL } from "./support.schema.js";
import { structuredOutputOutcome } from "./turn-stats.js";

export interface AskSupportAgentDeps {
  agent: SupportAgent;
  /** Full model spec from env ("<provider>:<model>"): the price table key. */
  spec: string;
  /** `FALLBACK_MODEL`: prices the calls the fallback model answered. `null` or unset: none. */
  fallbackSpec?: string | null | undefined;
  /** `supportRunVersions(env)`: goes to the run metadata and the `prompt:` tag. */
  versions: RunVersions;
  usage: UsageRecorder;
  /** `core.tracing.callbacks`; empty when tracing is off. */
  callbacks: BaseCallbackHandler[];
  /** Gets `chat run failed` and `late model usage`. */
  logger: Logger;
  /** `core.ports.metrics`: one `model_call` per model call of the turn. */
  metrics: Metrics;
  /** `core.ports.usageLedger`: gets the tokens of every model call, for the run's tenant. */
  usageLedger: UsageLedger;
  /** `core.ports.clock`: the UTC day a model call's tokens are counted in. */
  clock: Clock;
  /** `core.promptCanary`: an answer that contains it is replaced in `finalizeSupportAnswer`. */
  canary: string;
}

export interface AskSupportAgentOptions {
  signal: AbortSignal;
  recursionLimit: number;
  /**
   * Run context; its `requestId` goes to the run metadata and the usage logs, its `tenantId` is
   * the tenant of the usage ledger.
   */
  context: ToolContext;
}

export interface SupportTurn {
  answer: FinalAnswer;
  /** Whether `support_answer` was valid on the first try of this turn, after a retry, or missing. */
  structuredOutput: StructuredOutputOutcome;
  /** Sum over the model calls of this turn; `null` when none of them reported usage. */
  usage: ModelUsage | null;
  /** Sum over the model calls of this turn; `null` when any of them has no known cost. */
  costUsd: number | null;
  modelCalls: number;
  /** Model calls of this turn that failed; included in `modelCalls`. */
  failedModelCalls: number;
  /** Input tokens of the last successful model call with usage; 0 without one. */
  lastInputTokens: number;
  /** Estimated composition of `lastInputTokens`; `toTurnUsage` gives the employee's view. */
  estimatedInput: EstimatedInput;
}

/**
 * One agent turn for one user message. The caller owns the time limit through `signal`: an abort
 * after the signal timed out becomes `RUN_TIMEOUT`, whatever error the provider SDK threw.
 * Usage and cost come from `RunUsageCollector`, one entry per model call.
 * The streaming version is `streamSupportAgent` in `stream.ts`.
 */
export async function askSupportAgent(
  deps: AskSupportAgentDeps,
  message: string,
  opts: AskSupportAgentOptions,
): Promise<SupportTurn> {
  const { requestId, tenantId } = opts.context;
  const collector = new RunUsageCollector({
    usage: deps.usage,
    spec: deps.spec,
    fallbackSpec: deps.fallbackSpec,
    requestId,
    logger: deps.logger,
    metrics: deps.metrics,
    ledger: deps.usageLedger,
    tenantId,
    clock: deps.clock,
  });
  let state: Awaited<ReturnType<SupportAgent["invoke"]>>;
  try {
    state = await deps.agent.invoke(
      { messages: [new HumanMessage(message)] },
      buildSupportRunConfig({
        context: opts.context,
        signal: opts.signal,
        recursionLimit: opts.recursionLimit,
        callbacks: [...deps.callbacks, collector],
        versions: deps.versions,
      }),
    );
  } catch (error: unknown) {
    throw logFailedRun(deps, requestId, collector, runTimeoutError(opts.signal, error));
  }

  return {
    answer: finalizeSupportAnswer(state, { canary: deps.canary }),
    structuredOutput: structuredOutputOutcome(state.messages, SUPPORT_ANSWER_TOOL),
    ...collector.close(),
  };
}

/**
 * Closes the collector of a run that threw and logs `chat run failed`; returns `thrown`.
 * A run that throws has no `chat reply` log: this keeps the cost of the calls it made.
 */
export function logFailedRun(
  deps: AskSupportAgentDeps,
  requestId: string,
  collector: RunUsageCollector,
  thrown: unknown,
): unknown {
  const { usage, costUsd, modelCalls, failedModelCalls } = collector.close();
  try {
    deps.logger.warn(
      {
        requestId,
        model: deps.spec,
        code: toAppError(thrown).code,
        usage,
        costUsd,
        modelCalls,
        failedModelCalls,
      },
      "chat run failed",
    );
  } catch {
    // A failing logger (e.g. a broken log stream) must not replace the run error.
  }
  return thrown;
}
