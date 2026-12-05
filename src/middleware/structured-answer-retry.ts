import { ToolMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import {
  createMiddleware,
  MultipleStructuredOutputsError,
  StructuredOutputParsingError,
} from "langchain";
import { type ZodType, z } from "zod";

/**
 * Lets the model retry an invalid structured answer of `toolStrategy` through the tools node.
 * Use it with `toolStrategy(schema, { handleError: false })`, last in the middleware list.
 *
 * The built-in retry of `toolStrategy` returns `Command({ goto: "model_request" })`, while the
 * static edge `model_request -> afterModel` also runs, so with any `afterModel` middleware (the call
 * limits) the step runs two branches and fails with `INVALID_CONCURRENT_GRAPH_UPDATE` (ustalenie 56).
 * Here the parse error becomes an empty update: the invalid AIMessage stays in the state, its answer
 * call has no result, so the router sends it to the tools node. `wrapToolCall` answers it with a
 * fixed error text and the loop goes back through `beforeModel`, where the call limits apply.
 */
export function structuredAnswerRetryMiddleware(deps: { toolName: string; schema: ZodType }) {
  return createMiddleware({
    name: "StructuredAnswerRetry",
    wrapModelCall: async (request, handler) => {
      try {
        return await handler(request);
      } catch (error) {
        if (
          error instanceof StructuredOutputParsingError ||
          error instanceof MultipleStructuredOutputsError
        ) {
          return new Command({});
        }
        throw error;
      }
    },
    wrapToolCall: async (request, handler) => {
      const toolName = request.toolCall.name;
      if (toolName !== deps.toolName) return handler(request);
      const parsed = deps.schema.safeParse(request.toolCall.args);
      return new ToolMessage({
        content: parsed.success
          ? `TOOL_ERROR: call ${toolName} once, as the only tool call, to give the final answer.`
          : `TOOL_ERROR: invalid arguments for ${toolName}. Fix them and call ${toolName} again.\n${z.prettifyError(parsed.error)}`,
        tool_call_id: request.toolCall.id ?? "",
        name: toolName,
        status: "error",
      });
    },
  });
}
