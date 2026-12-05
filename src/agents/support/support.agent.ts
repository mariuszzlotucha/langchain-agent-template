import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { createAgent, toolStrategy } from "langchain";
import { createSupportMiddlewareStack, type SupportLimits } from "../../middleware/stack.js";
import type { TicketRepository } from "../../ports/ticket-repository.js";
import { ToolContextSchema } from "../../tools/tool-context.js";
import { SUPPORT_SYSTEM_PROMPT } from "./support.prompt.js";
import { SupportAnswerSchema } from "./support.schema.js";
import { createSupportTools } from "./support.tools.js";

export interface SupportAgentDeps {
  model: BaseChatModel;
  tickets: TicketRepository;
  checkpointer?: BaseCheckpointSaver | undefined;
  limits?: Partial<SupportLimits> | undefined;
}

/** The core builds it once; tests pass their own model and checkpointer. */
export function createSupportAgent(deps: SupportAgentDeps) {
  return createAgent({
    name: "support",
    model: deps.model,
    tools: createSupportTools({ tickets: deps.tickets }),
    systemPrompt: SUPPORT_SYSTEM_PROMPT,
    middleware: createSupportMiddlewareStack({ limits: deps.limits }),
    responseFormat: toolStrategy(SupportAnswerSchema),
    contextSchema: ToolContextSchema,
    ...(deps.checkpointer ? { checkpointer: deps.checkpointer } : {}),
  });
}

export type SupportAgent = ReturnType<typeof createSupportAgent>;
