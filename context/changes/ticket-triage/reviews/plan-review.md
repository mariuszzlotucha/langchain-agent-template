<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Triage ticketu ze szkicem odpowiedzi albo eskalacją

- **Plan**: context/changes/ticket-triage/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: REVISE → SOUND (po triage)
- **Findings**: 1 critical, 2 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | FAIL |

## Grounding
12/12 paths ✓, 9 symbols checked against node_modules (langgraph 1.7.7, core 1.5.2), brief↔plan ✓

## Findings

### F1 — fakeModel cannot test two different structured outputs or includeRaw

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Completeness
- **Location**: Phase 2 (classify, draft_reply, tests), brief (Open Risks)
- **Detail**: In core 1.5.2, `fakeModel().withStructuredOutput()` ignores the schema and the config and returns one fixed value (`testing/fake_model_builder.js:109,137-142`). One `model` for classify and draft gives both nodes the same object. `includeRaw` returns the bare value, not `{ raw, parsed }`. The structured path skips `_generate`, so `callCount` cannot prove "zero wywołań modelu".
- **Fix A ⭐ Recommended**: Separate `classifyModel` and `draftModel` in the graph deps, no `includeRaw`; cost from a `handleLLMEnd` callback that calls `usage.record`; a spy on `withStructuredOutput` for "zero calls".
  - Strength: Tests set a separate value per node, and the code never depends on how fakeModel handles includeRaw.
  - Tradeoff: Two model fields in deps, plus a small callback.
  - Confidence: HIGH — confirmed in the fakeModel source.
  - Blind spot: Whether handleLLMEnd sees usage_metadata from every provider.
- **Fix B**: Separate models, no cost in the triage log (moved to NOT doing).
  - Strength: Less code.
  - Tradeoff: Triage cost is not in the log.
  - Confidence: HIGH.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F2 — API tests cannot inject staticRetriever

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 4, tests/unit/api/triage.test.ts
- **Detail**: `CoreOverrides` has no `retriever` (`src/composition.ts:118-133`); the core builds the retriever from `vectorIndex` + `embeddings` + multi-query.
- **Fix**: Use `vectorIndex: StaticVectorIndex` + fake embeddings in the API tests, as in S-05.
- **Decision**: FIXED

### F3 — Retry multiplication on classify and wrong model-call count

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 2 (classify), Performance Considerations
- **Detail**: `models.utility` retries `MODEL_MAX_RETRIES` (default 2). The node `retryPolicy` with 3 attempts gives up to 9 HTTP attempts and also retries NodeTimeoutError. A run makes 3 model calls (multi-query included), not 2.
- **Fix**: Keep the node timeout; limit the retryPolicy to parse errors (`retryOn`); fix the Performance section.
- **Decision**: FIXED

### F4 — Confirmed interrupt shape: tighten interruptId validation

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Critical Implementation Details, Phase 4 DTO
- **Detail**: The id is 32 hex characters; a resume map is used only when every key matches `/^[0-9a-f]{32}$/` (`loop.js:936`).
- **Fix**: Validate `interruptId` with this regex in the DTO (400); write the confirmed shape into Critical Details.
- **Decision**: FIXED

### F5 — Architecture: "Annotation" text rule and an empty criterion

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 2, criterion 4.2
- **Detail**: `src/graphs/` has the rule `/\b\w*Annotation\b/`, which also matches comments. Criterion 4.2 is already covered by the rule `^src/(?!api/)`.
- **Fix**: Note the rule in Critical Details; reword 4.2 as a check that the existing test covers `src/graphs`.
- **Decision**: FIXED
