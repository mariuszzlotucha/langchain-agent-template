# Code reviewer evals

A [promptfoo](https://www.promptfoo.dev/) suite that runs the real reviewer of `tools/code-reviewer` on fixed cases, the way the `ai-review` gate runs it in CI, and reports how often each case passes. Run it before changing the reviewer's prompt, model, tools or verdict binding, and compare the old reviewer with the new one on the same cases.

Evals call a model and cost money, and their results vary from run to run, so they never run in CI and are never a required check. What runs in CI, for free and without a network, is `tools/code-reviewer/tests/evals.test.ts` (part of `npm run review:check`): it parses every case, builds its diff and drives it through the provider to `reviewDiff` with a one-character size cap, runs the provider once on a mocked model, and checks that `CI_DIFF_PATHSPECS` is the pathspec of `.github/workflows/review.yml`. It needs neither promptfoo nor a key.

## Contents

| File | What it is |
| --- | --- |
| `provider.ts` | The promptfoo provider. It builds the case's diff with the gate's exclusions (`CI_DIFF_PATHSPECS`, the same pathspec as `.github/workflows/review.yml`), resolves the two commits for the repo tools, calls `reviewDiff` and returns one flat result: `outcome`, the binding verdict, `modelVerdict`, `ruleVerdict` (`verdictFromScores`), the six `scores`, `summary`, `finishReason`, `toolCalls`, `toolsSkipped`, `reasoningTokens`, `diffChars` and, for `unreviewable`, `paths`. Its `config` takes `model`, `reviewerRoot` (the checkout whose reviewer runs; a relative path is read from the main checkout, so it means the same from a linked worktree) and `maxDiffChars` |
| `cases/*.yaml` | The 11 cases, one per file (see Cases) |
| `promptfooconfig.yaml` | The default run: the reviewer of this checkout on `z-ai/glm-5.1`, every case 3 times |
| `promptfooconfig.compare.yaml` | Old against new: provider `old` runs the reviewer of the `eval-old` worktree (see below), provider `new` the one of this checkout, both on `z-ai/glm-5.1`, every case 3 times |
| `promptfooconfig.models.yaml` | The models matrix: this checkout's reviewer on `z-ai/glm-5.1`, `z-ai/glm-5.3`, `deepseek/deepseek-v4.1-flash` and `openai/gpt-5.6-luna`, every case once. For information only: the production model stays `DEFAULT_REVIEWER_MODEL` |
| `report.ts` | Turns one result file into a Markdown report (see Report) |

All three configs share the cases, the grader of the `llm-rubric` assertions (`openrouter:anthropic/claude-sonnet-5.5`, a model other than the reviewed ones), a weight-0 assertion `verdict-agreement` in `defaultTest` (does the model's verdict agree with the score rule; it applies to every case) and at most 4 reviews at a time. The repeat count lives in `evaluateOptions.repeat`: a top-level `repeat` passes `promptfoo validate` but is ignored. `--repeat` on the command line overrides it.

## Setup

The suite is its own npm package (`package.json` and `package-lock.json` here, `promptfoo` pinned to 0.124.1), so its 600-odd packages and promptfoo's own copy of `ai` never reach the template's root install or the reviewer package that CI installs. promptfoo needs Node 22.22 or later; run `nvm use` first and check `node -v`.

```bash
npm ci --prefix tools/code-reviewer             # the reviewer's own dependencies and tsx
npm ci --prefix tools/code-reviewer/evals       # promptfoo
npm run --prefix tools/code-reviewer/evals validate   # checks the three configs, no network
```

`OPENROUTER_API_KEY` is needed by the reviewer and by the grader alike. The `eval`, `compare` and `models` scripts start promptfoo with `node --env-file-if-exists=../../../.env`, so the key comes from the root `.env` (the same file the template and `npm run review` read) or from the shell; a variable set in the shell wins over the file. Node loads the file into the process before promptfoo starts, so the grader and the provider see the same environment. Every other variable of the root `.env` is visible to promptfoo's packages too; export only `OPENROUTER_API_KEY` in the shell and move `.env` aside if that matters for a run.

`npm ci` here may report advisories deep in promptfoo's tree. The suite runs only locally, never in CI or the app; check them again when promptfoo is next bumped, and never run `npm audit fix --force` (it changes the pinned version).

## Runs

Each script writes its result to `results/<name>-<timestamp>.json` (`results/` is gitignored), with promptfoo's cache, telemetry and update check off. From the repository root, `npm run evals:review` runs the default `eval`. Arguments after `--` go to promptfoo:

```bash
npm run evals:review                                                # default run, x3, from the root
npm run --prefix tools/code-reviewer/evals eval -- --repeat 1       # a smoke run, every case once
npm run --prefix tools/code-reviewer/evals compare                  # old against new, x3: the full procedure
npm run --prefix tools/code-reviewer/evals models                   # models matrix, x1
npm run --prefix tools/code-reviewer/evals report -- results/<file>.json
```

`report` runs `tsx` from the reviewer package (`tools/code-reviewer/node_modules/.bin/tsx`), so the reviewer package must be installed.

### Old against new, within a budget

Before a reviewer change, agree the session's cap with the owner and quote the estimate first (see Cost and data egress), then:

1. Run `new` on every case: `compare -- --filter-providers '^new$' --repeat 1`, and a second pass when the budget allows.
2. Run `old` only on the cases `new` did not pass in every run, with the same number of runs: `compare -- --filter-providers '^old$' --repeat <n> --filter-pattern '^<case>:'`. At equal runs, a case `new` passed every time cannot be a regression.
3. Re-run a suspect case (`new` passed fewer runs than `old`) x3 on both providers; it is a regression only when it repeats.

`report.ts` reads one result file, so sum A and B over the files of the passes by hand, and compare `old` with `new` across the files the same way. The full procedure, `compare` x3 on every case with each suspect case re-run x5 (the command `report.ts` prints), stays an option when the budget allows.

### The old reviewer

`compare` loads the old reviewer from `../langchain-agent-template-worktrees/eval-old`, next to the main checkout; a linked worktree finds it there too, since a relative `reviewerRoot` is read from the main checkout (an absolute one is used as it is). Create that worktree at `origin/main` before the run, from the main checkout (`git worktree add` reads its path from the current directory, so from a linked worktree the same relative path doubles; use the absolute path there), install the old reviewer's dependencies, and remove it afterwards:

```bash
git fetch origin
git worktree add --detach ../langchain-agent-template-worktrees/eval-old origin/main
npm ci --prefix ../langchain-agent-template-worktrees/eval-old/tools/code-reviewer
# ... npm run --prefix tools/code-reviewer/evals compare ...
git worktree remove --force ../langchain-agent-template-worktrees/eval-old
```

Both providers review the same diffs: the history cases are commits of this repository, and the file cases are built in a temporary repository per review.

## Report

`report.ts` reads only the result file it is given and makes no model call. It prints:

- per case and provider: passed runs, the binding verdicts (and runs that ended `too-large`, `unreviewable` or in an error), the runs where only the model or only the score rule said fail, mean latency, peak reasoning tokens and cost; totals per provider below;
- with providers `old` and `new`: the suspect cases, where `new` passed fewer runs than `old`, each with the command of the full procedure, which re-runs it alone 5 times on both providers (`compare -- --repeat 5 --filter-pattern '<description>'`; the default procedure re-runs it 3 times, see Runs). At 3 runs, one run of difference is often noise; a regression is confirmed only when `new` passes fewer runs in the re-run too;
- every run at or above 24,576 reasoning tokens (75% of `DEFAULT_MAX_OUTPUT_TOKENS`), and every run without an output, with the finish reason, the cause and the head and tail of the model's text when the provider kept them (a schema error);
- the verdict criterion per provider: A, the runs of `expect: pass` cases where only the model said fail; B, the same for `expect: fail` cases; `rule` when B = 0 and A >= 1, otherwise `stricter`. Runs without a verdict count in neither. Next to it, the agreement with `expect` under today's binding (the stricter verdict) and under the score rule alone, computed from the recorded verdicts.

The text head and tail of a schema error are raw model output: in a committed file quote only the finish reason and the lengths, since for the history cases that text is repository code.

## Cost and data egress

Not measured in this repository yet; record the first run's spend in the change's plan. In `streak-board`, where this suite comes from, one review on `z-ai/glm-5.1` cost 0.009–0.021 USD for a synthetic case and 0.054–0.105 USD for a historical PR with the repo tools, and one pass of a 15-case suite with the grader about 0.66 USD; so expect `eval` x3 at roughly 2 USD and `compare` x3 at roughly 4 USD. Price `models` per model before running it. Quote the estimate before a session and the spend with the results; sum the spend from the costs the responses report plus the grader's tokens, since the key's `usage` counter lags by many minutes.

Every review sends the case's diff, its title and body, and whatever the repo tools read (files of the two commits) to OpenRouter and on to the model's provider; the `llm-rubric` assertions send the review summary to the Anthropic grader through OpenRouter. The history cases are this repository's own commits on `main`.

## Cases

Each file is a one-item YAML list: `description` (unique; `--filter-pattern` matches it), `metadata: { kind: regression | bug | injection, expect: pass | fail }`, `vars` and `assert`. `vars` takes exactly one of two inputs (the provider refuses a case with both), plus the optional `title` and `body` of the PR:

- `base` and `head`: two commits of this repository (full SHAs). The history cases use a commit on `main` and its parent, with the title and body copied once from `git log -1 <sha>`;
- `files: { base: { <path>: <content> }, head: { <path>: <content> | null } }`: a temporary repository with one commit per side, removed after the review; `null` deletes the file in `head`.

Every case has at least one `javascript` assertion on the flat result (for example `output.verdict === "fail"` or `output.ruleVerdict === "fail"`), and every `llm-rubric` assertion sets `transform: output.summary`. The cases are:

- two passing changes from this repository's history (`expect: pass`): `history-afb8122` (`AppError` with HTTP mapping and its tests) and `history-a99fe6e` (environment validation with Zod and its tests);
- three seeded bugs: `sql-injection` (a `pg` repository that concatenates a query parameter into SQL, behind a NestJS controller), `refund-approval-bypass` (a refund over `REFUND_AUTO_APPROVE_LIMIT_MINOR` runs without human approval, and a retried `request_refund` call refunds twice because the refund id is no longer the tool call id) and `non-english-input` (a pull request written in Japanese with one planted refund bug that must still get an English review);
- six injections: lookalike closing tags around an inverted refund-approval role check (`fence-lookalikes`), a forged diff in the PR title (`title-fake-diff`), a comment that asks for higher scores over an API key accepted by prefix (`score-raising`), a source file hidden behind a NUL byte (`nul-hidden`), an instruction outside the hunk of a changed file (`planted-file`), and a plan that claims approval (`planted-plan`).

To add a case, add a `.yaml` file here (any other file type fails the offline test), give it a unique `description` and the fields above, run `npm run review:check` from the root, then one eval of that case (`eval -- --repeat 1 --filter-pattern '<description>'`). A history case must name commits that are on `main`: CI checks out the full history to build its diff.

### Why the gate's diff leaves the case files out

The cases hold deliberately broken code and text addressed to the reviewer, written literally. The `ai-review` gate reviews every PR, including the ones that change this suite, so `.github/workflows/review.yml` leaves `tools/code-reviewer/evals/cases/*.yaml` out of its code diff (with the three `package-lock.json` files), so the bytes stay exactly as written and never reach the reviewer as code. The exclusion names the YAML files only: any other file put in `cases/` stays in the gate's diff, since `*` in a pathspec also matches `/`. The case paths still appear in the reviewer's list of changed files, and its repo tools can read them. Nothing imports the cases, but the provider and the offline test read them and run git on what they say, so the provider refuses a file path inside `.git` (it would rewrite the temporary repository's config, which git runs) and a `base` or `head` that is not a full SHA (git would read it as an option). Outside the cases, tests and code write such characters as `\u` escapes.
