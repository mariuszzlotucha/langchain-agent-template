import { z } from "zod";
import type { AnswerWarning } from "../../agents/support/finalize.js";
import type { TurnUsage } from "../../agents/support/turn-usage.js";
import type { SourceRef } from "../../tools/search-knowledge-base.tool.js";

/** `POST /v1/chat` body. The limit comes from `MAX_INPUT_CHARS`, so the schema is built at runtime. */
export const chatBodySchema = (maxChars: number) =>
  z.object({ message: z.string().trim().min(1).max(maxChars) });

export type ChatBody = z.infer<ReturnType<typeof chatBodySchema>>;

export interface ChatResponse {
  reply: string;
  needsHuman: boolean;
  /** Knowledge base sources the reply cites, checked against this turn's search results. */
  citations: SourceRef[];
  warnings: AnswerWarning[];
  /** Token use of the turn. */
  usage: TurnUsage;
}
