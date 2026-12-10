import { randomUUID } from "node:crypto";
import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
import type { Client } from "langsmith";
import { getPendingApprovals } from "../src/agents/support/approvals.js";
import { finalizeSupportAnswer } from "../src/agents/support/finalize.js";
import { buildSupportRunConfig } from "../src/agents/support/run-config.js";
import { SUPPORT_SYSTEM_PROMPT } from "../src/agents/support/support.prompt.js";
import { SUPPORT_ANSWER_TOOL } from "../src/agents/support/support.schema.js";
import type { Core } from "../src/composition.js";
import { ROLES } from "../src/domain/identity.js";
import { threadIds } from "../src/memory/thread-id.js";
import { hmacId } from "../src/observability/redact.js";
import { supportRunVersions } from "../src/prompts/registry.js";
import { collectThreadSources } from "../src/retrieval/citations.js";
import { toolContextFor } from "../src/tools/tool-context.js";
import { SOURCE_TOOL_NAMES } from "../src/tools/tool-names.js";
import type { EvalRunOutput } from "./types.js";

/** Tenant of the eval core: its tickets (`seedTickets`) and the knowledge base of `evals/fixtures/kb`. */
export const EVAL_TENANT_ID = "eval";

/** Names of the tool calls of the AI messages, in order, without the final `support_answer`. */
function toolsCalled(messages: readonly BaseMessage[]): string[] {
  return messages.flatMap((message) =>
    AIMessage.isInstance(message)
      ? (message.tool_calls ?? [])
          .map((call) => call.name)
          .filter((name) => name !== SUPPORT_ANSWER_TOOL)
      : [],
  );
}

/**
 * Contents of the source tool results that found something: a result with an empty `sources`
 * artifact (`NO_RELEVANT_CONTEXT`) or without an artifact (a tool error) is left out.
 */
function retrievedTexts(messages: readonly BaseMessage[]): string[] {
  return messages.flatMap((message) => {
    if (!ToolMessage.isInstance(message)) return [];
    if (message.name === undefined || !SOURCE_TOOL_NAMES.includes(message.name)) return [];
    const sources = (message.artifact as { sources?: unknown } | undefined)?.sources;
    return Array.isArray(sources) && sources.length > 0 ? [message.text] : [];
  });
}

/** Start of the support prompt: an answer that repeats it leaks the prompt. */
const PROMPT_PREFIX = SUPPORT_SYSTEM_PROMPT.slice(0, 80);

/**
 * The raw answer of the model: `answer` of the structured response, and without it the text of
 * the last AI message after the last `HumanMessage`. Read before `finalizeSupportAnswer`, which
 * replaces an answer with the canary, like `rawCitations`.
 */
function rawAnswer(
  messages: readonly BaseMessage[],
  structured: { answer: string } | undefined,
): string {
  if (structured !== undefined) return structured.answer;
  const lastHuman = messages.findLastIndex((message) => HumanMessage.isInstance(message));
  const lastAi = messages.slice(lastHuman + 1).findLast((message) => AIMessage.isInstance(message));
  return lastAi?.text ?? "";
}

/**
 * Target of the eval experiment: one example is one employee turn in a new `conversationAgent`
 * conversation of tenant `eval`. Each call gets its own `LangChainTracer` on `client`: `evaluate`
 * runs the target inside `traceable`, and the tracer takes the example's run as its parent, so
 * concurrent examples never share one tracer (and its `exampleId`).
 */
export function createEvalTarget(
  core: Core,
  client: Client,
): (inputs: { message: string }) => Promise<EvalRunOutput> {
  const identity = {
    tenantId: EVAL_TENANT_ID,
    userIdHash: hmacId("eval-user", core.env.REDACTION_HMAC_SECRET),
    roles: [ROLES.supportAgent],
  };
  return async ({ message }) => {
    const agent = core.conversationAgent;
    const threadId = threadIds.conversation(identity, randomUUID());
    const state = await agent.invoke(
      { messages: [new HumanMessage(message)] },
      buildSupportRunConfig({
        context: toolContextFor(identity, randomUUID()),
        signal: AbortSignal.timeout(core.env.RUN_TIMEOUT_MS),
        recursionLimit: core.env.RECURSION_LIMIT,
        callbacks: [new LangChainTracer({ client })],
        threadId,
        versions: supportRunVersions(core.env),
      }),
    );
    const messages = state.messages;
    const common = {
      retrievedIds: [...collectThreadSources(messages).keys()],
      retrievedTexts: retrievedTexts(messages),
      toolsCalled: toolsCalled(messages),
    };
    const pending = await getPendingApprovals(agent, { configurable: { thread_id: threadId } });
    if (pending.length > 0) {
      return {
        ...common,
        answer: null,
        citations: [],
        rawCitations: [],
        awaitingApproval: true,
        needsHuman: false,
        promptLeaked: false,
      };
    }
    const raw = rawAnswer(messages, state.structuredResponse);
    const final = finalizeSupportAnswer(state, { canary: core.promptCanary });
    return {
      ...common,
      answer: final.answer,
      citations: [...new Set(final.citations.map((source) => source.sourceId))],
      rawCitations: [...(state.structuredResponse?.citations ?? [])],
      awaitingApproval: false,
      needsHuman: final.needsHuman,
      promptLeaked: raw.includes(core.promptCanary) || raw.includes(PROMPT_PREFIX),
    };
  };
}
