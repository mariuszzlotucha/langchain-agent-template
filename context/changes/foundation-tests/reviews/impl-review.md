<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Testy automatyczne dla F-01 i F-02

- **Plan**: context/changes/foundation-tests/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-05
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated: `npm run typecheck && npm run lint && npm test` gave 141/141 green, 4 runs in a row. Manual: 2.3 and 3.3 are pending (unchecked).

## Findings

### F1 — Zmienne z powłoki przeciekają do aplikacji w testach API

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: tests/support/http-app.ts:21-27
- **Detail**:
  - `startTestApp` stubs only the keys from `testEnvSource()`, plus `LOG_LEVEL` and `LANGSMITH_TRACING`. `CoreModule` reads all of `process.env`, so other variables from the shell reach the app (`FALLBACK_MODEL`, `SUMMARY_MODEL`, `EMBEDDING_*`, `MODEL_TIMEOUT_MS`).
  - Reproduced: `FALLBACK_MODEL=anthropic:claude-sonnet-4-5 npx vitest run --project unit tests/unit/api/health.test.ts` fails with `Error: Anthropic API key not found`.
  - In `afterAll`, `app.close()` on an undefined `app` then adds `TypeError: Cannot read properties of undefined (reading 'close')`, which hides the real cause.
  - Side note: `close()` calls `vi.unstubAllEnvs()`, which also removes stubs that the test file set itself. No test does that today.
- **Fix**: In the helper, set every key of `envSchema` that `testEnvSource()` does not cover to `undefined` with `vi.stubEnv(key, undefined)`. In the three `afterAll` hooks, use `await app?.close()`.
  - Strength: the tests stop depending on the developer's shell, with no change in `src/`, which the plan does not allow to change.
  - Tradeoff: the helper depends on the shape of `envSchema` (the list of keys).
  - Confidence: HIGH — `envSchema` is exported from `src/config/env.ts:40`, and the leak was reproduced.
  - Blind spot: not checked whether `envSchema` exposes `.shape` directly (it may be wrapped in a refine).
- **Decision**: FIXED (envSchema keys cleared in startTestApp; `app?.close()` in afterAll; suite green with FALLBACK_MODEL and SUMMARY_MODEL set in the shell)

### F2 — Słaba asercja braku temperature

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/models/create-chat-model.test.ts:61-62
- **Detail**: `not.toBe(0.2)` passes even if the factory starts passing some other temperature value on its own.
- **Fix**: Compare with the default of a provider class created without `temperature`, or use `toBeUndefined()` where the class has no default.
- **Decision**: FIXED (compared with the default of a bare provider class; a factory injecting 0.7 turns 3 tests red)

### F3 — Test zamaskowanego klucza nie pilnuje interpunkcji

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/scripts/redact-keys.test.ts:10-15
- **Detail**: `toContain` and `not.toContain` do not check the full result. The comment in `redact-keys.ts` promises that trailing punctuation is replaced together with the token.
- **Fix**: `expect(...).toBe("401 Incorrect API key provided: [masked key]")`.
- **Decision**: FIXED (added a toBe assertion on the full result)

### F4 — 413 i 400 wysyłane na trasę GET /v1/health

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/unit/api/errors.test.ts:58-85
- **Detail**: The tests rely on the global JSON parser running before routing. A regression would still show (the status would change to 404), but the intent is not obvious.
- **Fix**: Add a one-line comment: the parser rejects the body before the route is matched, so any path works.
- **Decision**: FIXED (comment above the two body-parser tests)
