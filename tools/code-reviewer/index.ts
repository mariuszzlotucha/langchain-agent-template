/**
 * Public API of the code reviewer. Importing it has no side effects: no
 * environment loading, stdin reads, logging or process exits.
 */
export {
  createReviewer,
  DiffTooLargeError,
  hiddenBinaryPaths,
  type ReviewerOptions,
  type ReviewRun,
  ReviewRunError,
  reviewDiff,
  UnreviewableDiffError,
  verdictFromScores,
} from "./agent.js";
export {
  BINARY_EXTENSIONS,
  DEFAULT_MAX_DIFF_CHARS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_MAX_STEPS,
  DEFAULT_REVIEW_TIMEOUT_MS,
  DEFAULT_REVIEWER_MODEL,
  EVIDENCE_PHASE_MS,
  MAX_CHANGED_FILES,
  MAX_DIFF_CHARS_FOR_TOOLS,
  MAX_PR_BODY_CHARS,
  MAX_SEARCH_MATCHES,
  MAX_TOOL_BUDGET_CHARS,
  MAX_TOOL_CALLS,
  MAX_TOOL_RESULT_CHARS,
  type RepoRevisions,
  resolveRepoRevisions,
  resolveReviewerModel,
} from "./config.js";
export {
  buildReviewPrompt,
  type PullRequestContext,
  REVIEWER_INSTRUCTIONS,
  type RepoToolBudget,
  type ReviewPromptOptions,
  repoToolsInstructions,
} from "./prompts/reviewer.js";
export {
  REVIEW_JSON_SCHEMA,
  ReviewCriteria,
  ReviewCriterion,
  ReviewResult,
} from "./schemas/review-result.js";
export {
  createRepoTools,
  listChangedFiles,
  normaliseRepoPath,
  type RepoContext,
  type RepoToolLimits,
  resolveRepo,
  showPath,
  type ToolCallRecord,
} from "./tools.js";
