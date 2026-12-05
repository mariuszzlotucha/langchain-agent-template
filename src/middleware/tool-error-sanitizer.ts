import { ToolMessage } from "@langchain/core/messages";
import { isGraphBubbleUp } from "@langchain/langgraph";
import { createMiddleware, ToolInvocationError } from "langchain";
import { AppError } from "../errors/app-error.js";
import { ToolContextSchema } from "../tools/tool-context.js";

/**
 * Replaces the content of a failed tool call with a fixed text. The default `handleToolErrors` of
 * langchain sends the model the arguments and `error.stack` (invalid arguments) or `${error}`
 * (anything else), which can carry server paths and secrets to the provider and into the reply.
 *
 * An invalid run context is a server misconfiguration, not a tool error: it is checked before the
 * tool runs and fails the whole run as INTERNAL. LangGraph control-flow errors (interrupts) and
 * errors after the run was aborted pass through unchanged.
 */
export function toolErrorSanitizerMiddleware() {
  return createMiddleware({
    name: "ToolErrorSanitizer",
    wrapToolCall: async (request, handler) => {
      const context = ToolContextSchema.safeParse(request.runtime.context);
      if (!context.success) {
        throw new AppError("INTERNAL", "Internal error", undefined, { cause: context.error });
      }
      try {
        return await handler(request);
      } catch (error) {
        if (isGraphBubbleUp(error) || request.runtime.signal?.aborted) throw error;
        const toolName = request.toolCall.name;
        return new ToolMessage({
          content: ToolInvocationError.isInstance(error)
            ? `TOOL_ERROR: invalid arguments for ${toolName}. Check the arguments against the tool schema and try again.`
            : `TOOL_ERROR: ${toolName} failed.`,
          tool_call_id: request.toolCall.id ?? "",
          name: toolName,
          status: "error",
        });
      }
    },
  });
}
