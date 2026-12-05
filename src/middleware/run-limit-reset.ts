import { createMiddleware } from "langchain";
import { z } from "zod";

/**
 * Zeroes the run counters of `modelCallLimitMiddleware` and `toolCallLimitMiddleware` before each
 * run. Those limits reset them only in `afterAgent`, which does not run when a run ends early (error,
 * `jumpTo: "end"`), so the counter stayed in the checkpoint and blocked the next run (ustalenie 30).
 * The fields repeat the limits' own state fields, so the update reaches the same channels.
 */
export function runLimitResetMiddleware() {
  return createMiddleware({
    name: "RunLimitReset",
    stateSchema: z.object({
      runModelCallCount: z.number().default(0),
      runToolCallCount: z.record(z.string(), z.number()).default({}),
    }),
    beforeAgent: () => ({ runModelCallCount: 0, runToolCallCount: {} }),
  });
}
