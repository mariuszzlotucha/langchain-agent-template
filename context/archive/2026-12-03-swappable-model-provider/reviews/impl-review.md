<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Wymienny dostawca modelu (F-02, etap 2 planu alternatywnego)

- **Plan**: context/changes/swappable-model-provider/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-03
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated criteria, run again during the review:
- `npm ls @langchain/core @langchain/openai` shows one copy each: 1.5.2 and 1.8.6.
- `npm run typecheck` passes.
- `npm run lint` passes: 32 files, no fixes.
- The provider-import grep outside `src/models/` returns nothing.

Manual rows 1.4–1.6 and 2.2–2.4 are still pending. The "Wyniki sprawdzenia ręcznego" section is an empty placeholder.

## Findings

### F1 — OpenRouter embeddings can send OPENAI_API_KEY to openrouter.ai

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/models/create-embeddings.ts:17-24
- **Detail**:
  - When `apiKey` is undefined, `OpenAIEmbeddings` reads `getEnvironmentVariable("OPENAI_API_KEY")` (`@langchain/openai/dist/embeddings.js:47`).
  - The openrouter branch only overrides `baseURL`. Without `OPENROUTER_API_KEY` it therefore sends the OpenAI key to openrouter.ai.
  - `loadEnv` blocks this outside `NODE_ENV=test`. It can still happen with `NODE_ENV=test` and with a direct call to `createEmbeddings`.
- **Fix**: In the openrouter branch, throw `Error("OPENROUTER_API_KEY is required for openrouter embeddings")` when `apiKey` is missing.
- **Decision**: FIXED

### F2 — Startup errors other than ConfigError escape main.ts as an unhandled rejection

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/main.ts:22-30, src/models/create-chat-model.ts:35,40
- **Detail**:
  - Two provider constructors throw when the key is missing:
    - `ChatAnthropic` throws `Anthropic API key not found` (`@langchain/anthropic/dist/chat_models.js:693`).
    - `ChatOpenRouter` throws `OpenRouterAuthError`.
  - `initChatModel` builds the instance eagerly. This happens when `NODE_ENV=test`, because `loadEnv` does not require keys there, and on any error in `createCore`.
  - `main.ts` handles only `ConfigError` and rethrows everything else. The result is a raw stack without the pino logger, and Nest does not close.
  - The messages contain no key values.
  - `createCore` itself (`src/composition.ts:71-73`) has no cleanup after the logger is created. That is harmless today, but tracing and the pool will come later.
- **Fix A ⭐ Recommended**: In `main.ts`, also write other startup errors to stderr as `name: message` and set `exitCode = 1`. Add a comment in `createCore` that resources needing `close()` are created after the models.
  - Strength: One place, the same pattern as `ConfigError`. Clear message, no stack trace.
  - Tradeoff: We lose the full stack for unexpected errors at startup.
  - Confidence: HIGH — `main.ts` already has the branch. It needs a second case.
  - Blind spot: Nest's `abortOnError: false` may wrap the error. Check `error.name` on a manual run.
- **Fix B**: In `createCore`, pass a placeholder key to the factories when `NODE_ENV=test`.
  - Strength: Tests with anthropic/openrouter do not need to override models.
  - Tradeoff: It masks a missing key and does nothing for production errors in `main.ts`.
  - Confidence: MED — the tests are paused anyway (M-1).
  - Blind spot: How future tests will build `core`.
- **Decision**: FIXED (Fix A)

### F3 — "Factories do not read process.env" is not true: the SDKs fall back to env

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/models/create-chat-model.ts:14-16
- **Detail**:
  - All three chat classes and `OpenAIEmbeddings` read their key from env when `apiKey` is missing.
  - Through `resolveLangSmithGatewayConfig`, they also read `LANGSMITH_GATEWAY`, `OPENAI_BASE_URL`, `ANTHROPIC_BASE_URL` and others. These can quietly change where the key is sent.
  - The variables are not in `envSchema` or in the startup summary. The comment and the plan promise more than the code delivers.
- **Fix**:
  - Correct the comment: only the key is passed explicitly, and the SDKs still read env, including base URL and gateway.
  - Add a line in `.env.example` about `*_BASE_URL` and `LANGSMITH_GATEWAY*`.
- **Decision**: FIXED

### F4 — SECRET_KEYS duplicates the key list from MODEL_PROVIDERS

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/config/startup-summary.ts:3-9
- **Detail**: A new provider added only to the registry would print its key in plain text in the startup log.
- **Fix**: Build the provider keys in `SECRET_KEYS` from `Object.values(MODEL_PROVIDERS).map((p) => p.apiKeyVar)`.
- **Decision**: FIXED

### F5 — An empty JUDGE_MODEL means the model judges itself

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/config/env.ts (loadEnv), .env.example
- **Detail**:
  - The default changed from `openai:gpt-4.1` to `MODEL`, as the plan specifies.
  - With an empty `JUDGE_MODEL`, the evals grade the model with the same model. That biases the score upward.
- **Fix**: Add a comment in `.env.example` at `JUDGE_MODEL=`: "for evals, set a different model than MODEL".
- **Decision**: FIXED

### F6 — model:check has no timeout for openrouter

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: scripts/model-check.ts:40
- **Detail**:
  - `ChatOpenRouter` has no `timeout`. In the app the run is bounded by `RUN_TIMEOUT_MS`.
  - The script calls `invoke` directly, so with openrouter it can hang.
- **Fix**: Pass `{ signal: AbortSignal.timeout(env.MODEL_TIMEOUT_MS) }` to `invoke` and `embedQuery`, if the `embedQuery` type allows it. If not, pass it to `invoke` only.
- **Decision**: FIXED

### F7 — Task 1.1 in PLAN-IMPLEMENTACJI still describes createChatModel the old way

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: docs/PLAN-IMPLEMENTACJI.md:437-438
- **Detail**:
  - The `ChatModelOptions` and `createChatModel` lines still describe `baseUrl` and `initChatModel` for every provider.
  - The change plan required updating only `createEmbeddings`, so this is not drift. The line is stale, though.
- **Fix**: Update both lines: openai/anthropic go through `initChatModel`, openrouter goes through `ChatOpenRouter`, and there is no `baseUrl`.
- **Decision**: FIXED

### F8 — EMBEDDING_DIMENSIONS is always sent as `dimensions`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/models/create-embeddings.ts:19, src/config/env.ts (EMBEDDING_DIMENSIONS)
- **Detail**:
  - `OpenAIEmbeddings` sends `dimensions` to every model.
  - Models that do not support the parameter return an error: `text-embedding-ada-002` and some OpenRouter models.
  - `model:check` catches this.
- **Fix**: In `.env.example`, add a note that the model must support `dimensions` (the text-embedding-3-* family does).
- **Decision**: FIXED
