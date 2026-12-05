import { z } from "zod";

export const SUPPORT_ANSWER_TOOL = "support_answer";

/** Longest `answer` the client gets, from the model or from the fallback text. */
export const SUPPORT_ANSWER_MAX_CHARS = 4000;

/** `title` names the tool that `toolStrategy` creates (ustalenie 6). */
export const SupportAnswerSchema = z
  .object({
    answer: z.string().min(1).max(SUPPORT_ANSWER_MAX_CHARS),
    // Kept for S-05 (knowledge base sources); the prompt asks for an empty list until then.
    citations: z.array(z.string().regex(/^S\d{1,2}$/)).max(10),
    needsHuman: z.boolean(),
  })
  .meta({ title: SUPPORT_ANSWER_TOOL, description: "Final answer for the customer" });

export type SupportAnswer = z.infer<typeof SupportAnswerSchema>;
