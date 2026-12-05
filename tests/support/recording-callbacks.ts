import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { Serialized } from "@langchain/core/load/serializable";
import type { BaseMessage } from "@langchain/core/messages";

export type RecordedStart = {
  kind: "chat_model" | "tool";
  metadata: Record<string, unknown>;
  tags: string[];
};

/**
 * Records the metadata and tags each chat model and tool run starts with. `_awaitHandler` makes the
 * calls finish before `invoke` returns, so a test can read `starts` right after it.
 */
export class RecordingCallbackHandler extends BaseCallbackHandler {
  name = "recording_callback_handler";
  readonly starts: RecordedStart[] = [];

  constructor() {
    super({ _awaitHandler: true });
  }

  override handleChatModelStart(
    _llm: Serialized,
    _messages: BaseMessage[][],
    _runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    this.starts.push({ kind: "chat_model", metadata: metadata ?? {}, tags: tags ?? [] });
  }

  override handleToolStart(
    _tool: Serialized,
    _input: string,
    _runId: string,
    _parentRunId?: string,
    tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    this.starts.push({ kind: "tool", metadata: metadata ?? {}, tags: tags ?? [] });
  }
}
