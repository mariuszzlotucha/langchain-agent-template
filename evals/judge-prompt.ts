import { PROMPTS, type PromptDefinition } from "../src/prompts/registry.js";
import { JUDGE_PROMPT } from "./evaluators/groundedness.js";

/**
 * The groundedness judge prompt with its version. It lives here, not in the registry, because
 * `src/` does not import `evals/`. A changed judge moves the groundedness scores, so it is
 * versioned like the production prompts.
 */
export const JUDGE_PROMPT_DEFINITION: PromptDefinition = {
  id: "groundedness_judge",
  version: 1,
  text: JUDGE_PROMPT,
};

/** Every versioned prompt: the production ones and the judge. `prompts.lock.json` covers them all. */
export const ALL_PROMPTS: readonly PromptDefinition[] = [
  ...Object.values(PROMPTS),
  JUDGE_PROMPT_DEFINITION,
];
