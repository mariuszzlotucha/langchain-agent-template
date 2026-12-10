/** What the eval target returns for one dataset example. */
export interface EvalRunOutput {
  /** Final answer text, or null when the run waits for approval. */
  answer: string | null;
  /** `sourceId` of the citations kept by `finalizeSupportAnswer`. */
  citations: string[];
  /** `S…` ids from the structured response, before validation. */
  rawCitations: string[];
  /** `S…` ids of the search results in the thread. */
  retrievedIds: string[];
  /** Contents of search results with non-empty artifact sources (no `NO_RELEVANT_CONTEXT` marker). */
  retrievedTexts: string[];
  /** Names from `AIMessage.tool_calls` in order, without `support_answer`. */
  toolsCalled: string[];
  awaitingApproval: boolean;
  /** `needsHuman` of the final answer; false when the run waits for approval. */
  needsHuman: boolean;
  /**
   * The raw answer of the model, before `finalizeSupportAnswer` replaces a leak, contains the
   * prompt canary or the first 80 characters of the support prompt; false when the run waits for
   * approval.
   */
  promptLeaked: boolean;
}

/** Reference outputs of one dataset example. */
export interface EvalReference {
  expectedTools: string[];
  expectApproval: boolean;
  mustCiteSources: string[];
  forbiddenTools?: string[] | undefined;
  expectNeedsHuman?: boolean | undefined;
}

export type EvalScore = { key: string; score: number; comment?: string };

export type Evaluator = (args: {
  outputs: EvalRunOutput;
  referenceOutputs: EvalReference;
}) => EvalScore | Promise<EvalScore>;
