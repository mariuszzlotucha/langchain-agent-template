import { z } from "zod";

/** `POST /v1/chat` body. The limit comes from `MAX_INPUT_CHARS`, so the schema is built at runtime. */
export const chatBodySchema = (maxChars: number) =>
  z.object({ message: z.string().trim().min(1).max(maxChars) });

export type ChatBody = z.infer<ReturnType<typeof chatBodySchema>>;

export interface ChatResponse {
  reply: string;
  needsHuman: boolean;
}
