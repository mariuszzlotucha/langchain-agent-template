import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import { buildClassifyMessages } from "../prompts.js";
import { TriageClassificationSchema } from "../schemas.js";
import type { TriageStateValue } from "../state.js";

/**
 * `classify`: category and priority from the model's structured output, without `includeRaw`.
 * The result is parsed again, so an invalid reply throws `ZodError` and the node's retry policy
 * asks again.
 */
export function createClassifyNode(deps: { model: BaseChatModel }) {
  return async (state: TriageStateValue, config: LangGraphRunnableConfig) => {
    const ticket = state.ticket;
    if (ticket == null) throw new Error("classify needs a loaded ticket");
    const raw = await deps.model
      .withStructuredOutput(TriageClassificationSchema)
      .invoke(buildClassifyMessages(ticket), config);
    const { category, priority } = TriageClassificationSchema.parse(raw);
    return { category, priority };
  };
}
