import { AIMessage, AIMessageChunk, ToolMessage } from "@langchain/core/messages";
import { z } from "zod";
import { type RawInterrupts, toPendingApprovals } from "../../agents/support/approvals.js";
import type { SupportStreamChunk } from "../../agents/support/stream.js";
import { SUPPORT_ANSWER_TOOL } from "../../agents/support/support.schema.js";
import type { SseEvent } from "../common/sse/sse-event.js";

const progressSchema = z.object({
  type: z.literal("progress"),
  stage: z.string().max(40),
  detail: z.string().max(200).optional(),
});

/** `ModelAttemptReset` writes it after a failed model attempt (`MODEL_RETRY_MARKER`). */
const modelRetrySchema = z.object({ type: z.literal("model_retry") });

const NONE: SseEvent[] = [];

/**
 * Decides what the client sees of a run. Raw tool results and the structured answer never pass:
 * `token` comes only from `AIMessageChunk` (with `toolStrategy` the `model_request` node also emits
 * a whole `AIMessage` "Returning structured response: …"), tool events carry only the tool name,
 * and `support_answer` is not a tool for the client. A failed model attempt (`model_retry` in
 * `custom`) maps to `retry`. Unknown shapes and middleware nodes map to `[]`.
 */
export function mapStreamChunk(chunk: SupportStreamChunk): SseEvent[] {
  const [mode, data] = chunk;
  if (mode === "messages") return mapMessage(data);
  if (mode === "updates") return mapUpdates(data);
  if (modelRetrySchema.safeParse(data).success) return [{ type: "retry", data: {} }];
  const progress = progressSchema.safeParse(data);
  if (!progress.success) return NONE;
  const { stage, detail } = progress.data;
  return [{ type: "progress", data: detail === undefined ? { stage } : { stage, detail } }];
}

function mapMessage(data: unknown): SseEvent[] {
  if (!Array.isArray(data)) return NONE;
  const [message, metadata] = data as [unknown, unknown];
  if (!AIMessageChunk.isInstance(message)) return NONE;
  if (!isRecord(metadata) || metadata.langgraph_node !== "model_request") return NONE;
  const text = message.text;
  return text === "" ? NONE : [{ type: "token", data: { text } }];
}

function mapUpdates(data: unknown): SseEvent[] {
  if (!isRecord(data)) return NONE;
  const events: SseEvent[] = [];
  for (const [node, update] of Object.entries(data)) {
    if (node === "__interrupt__") events.push(...mapInterrupts(update));
    else if (node === "model_request") events.push(...mapToolCalls(update));
    else if (node === "tools") events.push(...mapToolResults(update));
  }
  return events;
}

/**
 * `per_call` HITL interrupts (`toPendingApprovals`) to `approval_required`, without `args` and
 * `description`: they carry model text. Other interrupt values map to `[]`.
 */
function mapInterrupts(update: unknown): SseEvent[] {
  if (!Array.isArray(update)) return NONE;
  const interrupts = update.filter(isRecord) as RawInterrupts;
  return toPendingApprovals(interrupts).map(({ interruptId, toolName, allowedDecisions }) => ({
    type: "approval_required",
    data: { interruptId, toolName, allowedDecisions },
  }));
}

/**
 * Tool calls of the last `AIMessage` of the update only: with `toolStrategy` the final
 * `model_request` update repeats the whole turn, so earlier tool calls would be sent again.
 */
function mapToolCalls(update: unknown): SseEvent[] {
  const last = nodeMessages(update).findLast((message) => AIMessage.isInstance(message));
  if (!AIMessage.isInstance(last)) return NONE;
  return (last.tool_calls ?? [])
    .filter((call) => call.name !== SUPPORT_ANSWER_TOOL)
    .map((call) => ({ type: "tool_call", data: { name: call.name } }));
}

function mapToolResults(update: unknown): SseEvent[] {
  return nodeMessages(update)
    .filter((message) => ToolMessage.isInstance(message))
    .filter((message) => message.name !== undefined && message.name !== SUPPORT_ANSWER_TOOL)
    .map((message) => ({
      type: "tool_result",
      data: { name: message.name ?? "", ok: message.status !== "error" },
    }));
}

function nodeMessages(update: unknown): unknown[] {
  if (!isRecord(update) || !Array.isArray(update.messages)) return [];
  return update.messages;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
