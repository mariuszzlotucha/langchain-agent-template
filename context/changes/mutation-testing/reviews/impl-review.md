<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Testy mutacyjne kluczowych modułów jako check PR

- **Plan**: context/changes/mutation-testing/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-10
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Automated criteria rerun during this review: `npm run typecheck`, `npm run lint`, `npm test` (1615), `npm run review:check` (220) and `npx vitest run --project unit tests/unit/scripts/mutation-modules.test.ts` (18) all PASS. The full `npm run test:mutation` run on 01ef7d8 finished with exit 0 (score 82.66, break 60), and `--check` on its report also exited 0.

## Findings

### F1 — `--check` przepuszcza pliki bez progu, bez wyniku i spoza raportu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: scripts/mutation-modules.mjs:85-87, :131-149; .github/workflows/mutation.yml:91
- **Detail**: Three fail-open paths. (a) If a report key does not match a baseline key, the threshold becomes `null` and the row is `ok`. Verified: a key `/other/root/src/domain/refund.ts` with 0/2 killed gives exit 0. (b) `score === null` passes even when the baseline is positive. Verified: refund.ts (baseline 97.01) with only RuntimeError/CompileError mutants gives `n/a | 92.01 | ok`. The global break does not catch this either, because NaN < 60 is false. (c) `--check` does not compare the report with `FILES`, so a requested file that Stryker leaves out is never checked. The unit test already guarantees that every listed file has a baseline entry, so in CI "no baseline" or "no row" can only mean a bug.
- **Fix**: Fail on these three cases. A listed file without a baseline fails. `null` passes only when the baseline is 0 (triage.ts). The workflow passes `$FILES` to `--check`, which fails when a requested file has no row. Add tests for each case in `tests/unit/scripts/mutation-modules.test.ts` and `mutation-workflow.test.ts`.
  - Strength: The check only goes green when it has proven something, in line with the plan's fail-closed rule.
  - Tradeoff: A new `--check` argument means a change to the workflow and its tests.
  - Confidence: HIGH — all three cases reproduced on crafted reports.
  - Blind spot: How Stryker writes keys for a file with zero mutants (absent from the report or empty `mutants`) was not checked.
- **Decision**: FIXED

### F2 — Check `mutation` można obejść zmianą poza `src/`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/mutation.yml:54; plan.md „What We're NOT Doing” pkt 3
- **Detail**: `run=true` only when a listed `src/` file changes. These PRs skip the check: PRs that delete or weaken tests of key modules, PRs that lower a value in `mutation-baseline.json` or `break`, and PRs that change `vitest.stryker.config.ts`, the Stryker version or `mutation.yml`. The rule "baselines only go up" (README §5.5) is documented but not enforced. Skipping a test-only change is the plan's own decision, so this is a gap in the plan, not drift. In ci.yml, by contrast, `changes` treats the lockfile and its own workflow as triggers.
- **Fix A ⭐ Recommended**: In the `changes` job, fail when any value in `mutation-baseline.json` goes down compared with `origin/$BASE_REF` (or a listed key disappears). Run the full list when `mutation-baseline.json`, `stryker.config.mjs`, `vitest.stryker.config.ts`, `mutation-modules.txt`, `scripts/mutation-modules.mjs`, `package-lock.json` or `mutation.yml` changes. Map changed tests to modules in a separate change.
  - Strength: Closes the cheapest bypasses (lowering thresholds, changing config) without a test-to-module map.
  - Tradeoff: A PR that changes the config pays for a full run (~67+ min), and it may hit the timeout (F3).
  - Confidence: MED — the logic is simple, but a full run in CI has not been measured.
  - Blind spot: Weakened tests without a code change stay uncovered.
- **Fix B**: Leave the code as it is and record the gap as a `T<n>` item in `docs/TO-BE-DISCUSSED.md` (scope decision: test changes, threshold changes, a scheduled full run on `main`).
  - Strength: No change to the plan's scope before the first CI measurement.
  - Tradeoff: The required check can be bypassed by lowering the baseline in the same PR.
  - Confidence: HIGH — consistent with the plan's literal text.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F3 — `timeout-minutes: 60` z komentarzem o pomiarze, którego nie było

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: .github/workflows/mutation.yml:61-66
- **Detail**: The comment says the value is "whole-list run on a GitHub runner × 1.5", but 60 is the plan's provisional starting value (Manual 2.4 is pending). The local full run took 67 min on 8 cores, and ubuntu-latest has 4 vCPU. A PR that touches the whole list will almost certainly hit the timeout, which would block merges once the check is required.
- **Fix**: Change the comment to say 60 is provisional until Manual 2.4. Measure 2.4 before step 3.4 (ruleset) and set the value from that measurement.
- **Decision**: FIXED

### F4 — Dokumentacja rulesetu niezgodna ze stanem na GitHubie

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: README.md:542, CODE_REVIEW.md:93
- **Detail**: The live ruleset 28815750 requires `check`, `integration`, `sast` and `secret-scan`. `ai-review` was removed on 2026-12-05 at 21:15 and was not restored. README says `ai-review` is required. CODE_REVIEW.md:93 still says `sast` and `secret-scan` will become required "after step 4.3", but they already are.
- **Fix A ⭐ Recommended**: The owner restores `ai-review` (integration_id 15368) together with step 3.4 (`mutation`). In CODE_REVIEW.md:93, replace the stale sentence about `sast`/`secret-scan` with the current state.
  - Strength: Docs and the plan describe the intended gate. Removing it looks like a break-glass that was never undone (README §5.2 requires restoring it).
  - Tradeoff: It needs the owner's action on GitHub.
  - Confidence: MED — the reason for the removal was not checked.
  - Blind spot: `ai-review` may have been removed on purpose (cost, OpenRouter outage).
- **Fix B**: Change README and CODE_REVIEW to the live state: no `ai-review` in the ruleset.
  - Strength: Docs match reality immediately.
  - Tradeoff: A change to the review policy without a decision record.
  - Confidence: MED.
  - Blind spot: Same as above.
- **Decision**: FIXED (Fix A): CODE_REVIEW.md:93 odświeżone; ai-review przywraca właściciel w kroku 3.4

### F5 — `break: 60` ostrzejszy niż próg per plik dla `model-prices.ts`

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: stryker.config.mjs:29, mutation-baseline.json
- **Detail**: Baseline 63.15 gives a per-file threshold of 58.15. A PR that only touches `model-prices.ts` and scores 58.15–60 passes `--check` but fails Stryker's break. The docs call `break` "only a safety net" (the lowest file floored to 5), but in this range it is the real gate.
- **Fix**: Set `break: 55` (min(baseline − 5) floored to 5) and update the justification in `reviews/mutation-baseline.md` and README §5.5.
- **Decision**: FIXED

### F6 — Ścieżki z polskimi znakami i przecinkami w `--filter`

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/mutation.yml:54, scripts/mutation-modules.mjs:46-49
- **Detail**: By default (`core.quotePath`), `git diff --name-only` quotes paths with non-ASCII characters, so such a file never matches the list (fail-open). A path with a comma passes `--filter`, and Stryker then splits it. Nothing in `src/` has such a name today.
- **Fix**: Use `git -c core.quotePath=false diff ...` in the workflow, and make `--filter` fail on a path that contains a comma.
- **Decision**: FIXED

### F7 — Test zostawia katalog tymczasowy

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: tests/unit/scripts/mutation-modules.test.ts:78
- **Detail**: The directory from `mkdtempSync(... "mutation-modules-")` is never removed. `tests/unit/hooks/agent-hooks.test.ts:110` cleans up with `afterEach(rmSync…)`.
- **Fix**: Remove the directory in `finally` or `afterEach`, as the sibling test does.
- **Decision**: FIXED

### F8 — Lista plików wymagających `review:check` w CLAUDE.md niepełna

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: CLAUDE.md:12
- **Detail**: `mutation-workflow.test.ts` reads the real `mutation-baseline.json` (the `belowBaseline` case depends on the usage-day value), but the file is not on the list. CI always runs `review:check`, so only the local gate is affected.
- **Fix**: Add `mutation-baseline.json` to the list in CLAUDE.md:12.
- **Decision**: FIXED

### F9 — Ręczne pliki `.d.mts` mogą się rozjechać z `.mjs`

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: scripts/mutation-modules.d.mts, stryker.config.d.mts
- **Detail**: The declarations are written by hand. `stryker.config.d.mts` already leaves out `tsconfigFile`. The `.mjs` + `.d.mts` choice is justified (job `changes` runs without `npm ci`, TS7016).
- **Fix**: Add `tsconfigFile` to `stryker.config.d.mts`. No other action needed now.
- **Decision**: FIXED

### F10 — Wiersze Manual nie wykonane przed przeglądem

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: plan.md `## Progress` (1.5, 1.6, 2.4, 3.2, 3.3, 3.4)
- **Detail**: All Manual rows are `[ ]` and `reviews/manual-checks.md` does not exist. The lesson "Sprawdzenia ręczne z planu robi Claude w ramach implementacji" says to do them before `/10x-impl-review` and the PR. 1.5 can be checked in `reviews/mutation-baseline.md` (it has the per-file table, total time and the `break` justification), but nobody has marked it done. 2.4, 3.2 and 3.3 need a pushed branch and PRs. 3.4 belongs to the archive commit.
- **Fix**: Do 1.5, 1.6, 2.4, 3.2 and 3.3 on this branch after the fixes from triage and record them in `reviews/manual-checks.md`. Leave 3.4 for after the merge.
- **Decision**: ACCEPTED: wiersze Manual po poprawkach, wyniki w reviews/manual-checks.md
