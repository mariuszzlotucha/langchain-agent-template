import { z } from "zod";
import { ID_SEGMENT } from "../../memory/thread-id.js";

/** `POST /v1/conversations/:conversationId/messages` body. The limit comes from `MAX_INPUT_CHARS`. */
export const sendMessageBodySchema = (maxChars: number) =>
  z.object({ message: z.string().trim().min(1).max(maxChars) });

export type SendMessageBody = z.infer<ReturnType<typeof sendMessageBodySchema>>;

/** One `ID_SEGMENT`: the conversation id becomes a part of the thread id. */
export const conversationIdSchema = z.string().regex(ID_SEGMENT);
