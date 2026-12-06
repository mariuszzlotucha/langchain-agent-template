<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Evale agenta w LangSmith i bramka evali w CI

- **Plan**: context/changes/eval-runs/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: REVISE → SOUND (po triage)
- **Findings**: 0 critical, 3 warnings, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding
8/8 paths ✓, 6/6 symbols ✓, brief↔plan ✓. Zweryfikowane: tsx przekazuje `--env-file-if-exists`, `NODE_ENV` domyślnie `development`, brak timerów w rdzeniu memory, „40 zł” → 4000 bez zatwierdzenia, zwroty oczekujące nie blokują innych zwrotów.

## Findings

### F1 — Wspólny tracer rdzenia ściga się przy maxConcurrency 2

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Faza 2, §3 Target i §5 Runner
- **Detail**: Target podaje agentowi `core.tracing.callbacks`. W kontekście `evaluate` @langchain/core woła `updateFromRunTree` na wspólnym `LangChainTracer` (manager.js:522-547, tracer_langchain.js:145-179) i nadpisuje w nim `exampleId`, projekt i klienta. Przy 2 równoległych przykładach ślady agenta trafiają do złych wierszy eksperymentu.
- **Fix**: w targecie na każde wywołanie nowy `new LangChainTracer({ client })` z klientem z `evaluate` (`new Client(traceClientOptions(env))`); `createEvalTarget` dostaje `client`.
- **Decision**: FIXED

### F2 — Lockfile PR-y Dependabota zawsze czerwone na wymaganym `evals`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Faza 3, §1 Filtr ścieżek i §2 Job `evals`
- **Detail**: `.github/dependabot.yml` co tydzień otwiera PR z `package-lock.json`. Filtr uruchamia `evals`, a PR-y Dependabota widzą tylko sekrety Dependabota, więc przy „brak sekretów = błąd” stoją na wymaganym checku.
- **Fix A ⭐ Recommended**: te same klucze także jako sekrety Dependabota
  - Strength: podbicia langchain w lockfile są pilnowane evalami.
  - Tradeoff: klucze w dwóch magazynach i koszt przebiegu na tydzień.
  - Confidence: HIGH — Dependabot czyta tylko swoje sekrety.
  - Blind spot: dostęp Dependabota do `vars.*` do sprawdzenia.
- **Fix B**: pomijaj `evals` dla `github.actor == 'dependabot[bot]'`
  - Strength: zero kosztu i sekretów.
  - Tradeoff: aktualizacje bibliotek LLM bez evali.
  - Confidence: HIGH
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F3 — `retrievedTexts` zawiera znacznik NO_RELEVANT_CONTEXT

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 1, §1 Typy i §3 Sędzia
- **Detail**: Bez wyników narzędzie zwraca treść "NO_RELEVANT_CONTEXT" (search-knowledge-base.tool.ts:24,39). Przy pytaniu spoza bazy reguła pominięcia sędziego się nie włączy, a sędzia oceni odmowę względem znacznika.
- **Fix**: `retrievedTexts` tylko z wyników z niepustymi `sources` w artefakcie; przypadek testowy targetu.
- **Decision**: FIXED

### F4 — Pola referencji różnią się między create i update w LangSmith

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 2, §4 Synchronizacja
- **Detail**: `ExampleCreate` przyjmuje `reference_outputs`, `ExampleUpdate` tylko `outputs`, `listExamples` zwraca referencję w `outputs` (lib/schemas.d.ts:194-221).
- **Fix**: dopisać do kontraktu §4 i do ustaleń.
- **Decision**: FIXED
