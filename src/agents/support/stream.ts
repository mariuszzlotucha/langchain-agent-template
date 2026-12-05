import { type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { runTimeoutError } from "../../errors/app-error.js";
import { RunUsageCollector } from "../../observability/run-usage.js";
import {
  type AskSupportAgentDeps,
  type AskSupportAgentOptions,
  logFailedRun,
  type SupportTurn,
} from "./ask.js";
import { finalizeSupportAnswer } from "./finalize.js";
import { buildSupportRunConfig } from "./run-config.js";
import type { SupportAnswer } from "./support.schema.js";

/** One raw element of the agent stream: `[streamMode, data]`. */
export type SupportStreamChunk = readonly ["updates" | "messages" | "custom", unknown];

export interface StreamSupportAgentOptions extends AskSupportAgentOptions {
  /** Gets every stream element in order. A throw stops the run like any other run error. */
  onChunk(chunk: SupportStreamChunk): void;
}

interface ModelRequestUpdate {
  messages?: BaseMessage[] | undefined;
  structuredResponse?: SupportAnswer | undefined;
}

/**
 * `askSupportAgent` through `stream`: same cost, `chat run failed` log and timeout mapping.
 * The final answer comes from the `model_request` updates of the stream, because
 * `structuredResponse` is an untracked channel and never reaches a checkpoint.
 * An abort of `signal` that is not its time limit ends as `AbortError` (`RUN_ABORTED`), whatever
 * the stream threw: a string reason becomes `new Error(reason)`, the pregel runner throws
 * `new Error("Abort")`.
 */
export async function streamSupportAgent(
  deps: AskSupportAgentDeps,
  message: string,
  opts: StreamSupportAgentOptions,
): Promise<SupportTurn> {
  const { requestId } = opts.context;
  const collector = new RunUsageCollector({
    usage: deps.usage,
    spec: deps.spec,
    requestId,
    logger: deps.logger,
  });
  const messages: BaseMessage[] = [];
  let structuredResponse: SupportAnswer | undefined;
  try {
    const stream = await deps.agent.stream(
      { messages: [new HumanMessage(message)] },
      {
        ...buildSupportRunConfig({
          context: opts.context,
          signal: opts.signal,
          recursionLimit: opts.recursionLimit,
          callbacks: [...deps.callbacks, collector],
        }),
        streamMode: ["updates", "messages", "custom"],
      },
    );
    for await (const chunk of stream) {
      const [mode, data] = chunk as SupportStreamChunk;
      if (mode === "updates") {
        const update = (data as { model_request?: ModelRequestUpdate | undefined }).model_request;
        if (update?.messages) messages.push(...update.messages);
        if (update?.structuredResponse) structuredResponse = update.structuredResponse;
      }
      opts.onChunk([mode, data]);
    }
  } catch (error: unknown) {
    throw logFailedRun(deps, requestId, collector, abortError(opts.signal, error));
  }

  return { answer: finalizeSupportAnswer({ messages, structuredResponse }), ...collector.close() };
}

/** `runTimeoutError`, then any other error of an aborted (not timed out) run as `AbortError`. */
function abortError(signal: AbortSignal, error: unknown): unknown {
  const thrown = runTimeoutError(signal, error);
  if (!signal.aborted) return thrown;
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.name === "TimeoutError") return thrown;
  if (reason instanceof Error && reason.name === "AbortError") return reason;
  return new DOMException("Run aborted", "AbortError");
}
