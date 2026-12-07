import { createCore } from "./composition.js";
import { loadEnv } from "./config/env.js";
import { createStudioGraphs } from "./studio/studio-graphs.js";

/**
 * Entry of `langgraph.json` (`npm run langgraph:dev`, LangGraph Studio): the only file it points
 * to. The dev server brings the checkpointer and the store, so the core creates neither. The
 * graphs and what Studio skips compared with the API: `createStudioGraphs`.
 */
const core = await createCore(loadEnv(process.env), { platformManagedPersistence: true });

export const { supportAgent, ticketTriage } = createStudioGraphs(core);
