import { AIMessage, AIMessageChunk, ToolMessage } from "@langchain/core/messages";
import { z } from "zod";
import type { FinalAnswer } from "../../agents/support/finalize.js";
import type { SupportStreamChunk } from "../../agents/support/stream.js";
import { SUPPORT_ANSWER_TOOL } from "../../agents/support/support.schema.js";
import type { AppErrorCode } from "../../errors/app-error.js";

/** A tool call that waits for a human decision. Task 5.4 replaces it with `PendingApproval`. */
export interface ApprovalRequired {
  interruptId: string;
  toolName: string;
  allowedDecisions: string[];
}

export type SseEvent =
  | { type: "token"; data: { text: string } }
  | { type: "progress"; data: { stage: string; detail?: string } }
  | { type: "tool_call"; data: { name: string } }
  | { type: "tool_result"; data: { name: string; ok: boolean } }
  | { type: "approval_required"; data: ApprovalRequired }
  | { type: "final"; data: FinalAnswer }
  | { type: "error"; data: { code: AppErrorCode; message: string; requestId: string } }
  | { type: "done"; data: Record<string, never> };

const progressSchema = z.object({
  type: z.literal("progress"),
  stage: z.string().max(40),
  detail: z.string().max(200).optional(),
});

const interruptsSchema = z.array(
  z.object({
    id: z.string(),
    value: z.object({
      actionRequests: z.array(z.object({ name: z.string() })),
      reviewConfigs: z.array(
        z.object({ actionName: z.string(), allowedDecisions: z.array(z.string()) }),
      ),
    }),
  }),
);

const NONE: SseEvent[] = [];

/**
 * Decides what the client sees of a run. Raw tool results and the structured answer never pass:
 * `token` comes only from `AIMessageChunk` (with `toolStrategy` the `model_request` node also emits
 * a whole `AIMessage` "Returning structured response: …"), tool events carry only the tool name,
 * and `support_answer` is not a tool for the client. Unknown shapes and middleware nodes map to `[]`.
 */
export function mapStreamChunk(chunk: SupportStreamChunk): SseEvent[] {
  const [mode, data] = chunk;
  if (mode === "messages") return mapMessage(data);
  if (mode === "updates") return mapUpdates(data);
  const progress = progressSchema.safeParse(data);
  if (!progress.success) return NONE;
  const { stage, detail } = progress.data;
  return [{ type: "progress", data: detail === undefined ? { stage } : { stage, detail } }];
}

/** `event: <type>\nid: <id>\ndata: <json>\n\n` */
export function formatSseEvent(event: SseEvent, id: number): string {
  return `event: ${event.type}\nid: ${id}\ndata: ${JSON.stringify(event.data)}\n\n`;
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

function mapInterrupts(update: unknown): SseEvent[] {
  const parsed = interruptsSchema.safeParse(update);
  if (!parsed.success) return NONE;
  const events: SseEvent[] = [];
  for (const { id, value } of parsed.data) {
    for (const action of value.actionRequests) {
      const config = value.reviewConfigs.find((review) => review.actionName === action.name);
      if (!config) continue;
      events.push({
        type: "approval_required",
        data: {
          interruptId: id,
          toolName: action.name,
          allowedDecisions: config.allowedDecisions,
        },
      });
    }
  }
  return events;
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
