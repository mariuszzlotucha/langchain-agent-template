<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Ochrona przed wyciekiem promptu (zadanie 11.8, S-17)

- **Plan**: context/changes/prompt-leak-guard/plan.md
- **Mode**: Deep
- **Date**: 2026-12-10
- **Verdict**: REVISE → SOUND (after triage)
- **Findings**: 0 critical, 2 warnings, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

10/10 paths ✓, 9/9 symbols ✓, brief↔plan ✓. Weryfikacja kodu potwierdziła: hook `streamWrite` w pino 10.4.0 działa z własnym `DestinationStream` i w child loggerach (`node_modules/pino/lib/proto.js:213,243`); Nest loguje przez `core.logger` (`src/api/app.module.ts:28-37`); anonimizator LangSmith dostaje treść `SystemMessage` (`kwargs.content`) i ją maskuje (sprawdzone na langsmith 0.12.0); kolejność zdarzeń w `conversations.service.ts`: koniec strumienia :144, `usage` :146, `final` :152; `finalize.test.ts` ma 50 wywołań.

## Findings

### F1 — Nowy typ createLogger psuje 43 wywołania w 20 plikach testów

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Completeness
- **Location**: Faza 1, zmiana 5 (Logi)
- **Detail**: Plan zmienia typ na `Pick<Env, "LOG_LEVEL" | "REDACTION_HMAC_SECRET">`. Pełny env przekazuje tylko `src/composition.ts:385`. Wszystkie 43 wywołania w testach (m.in. `tests/unit/composition.test.ts` 21×, `tests/unit/agents/ask.test.ts` 3×, oba testy integracyjne) przekazują `{ LOG_LEVEL }` i dostaną błąd typów. Plan nie wymienia tych plików.
- **Fix A ⭐ Recommended**: `REDACTION_HMAC_SECRET` opcjonalny w typie `createLogger`; bez niego hook nie jest ustawiany
  - Strength: Zero zmian w testach; rdzeń zawsze podaje pełny env, więc produkcja ma hook.
  - Tradeoff: Nowy wywołujący z niepełnym env dostanie logger bez maskowania.
  - Confidence: HIGH — jedynym wywołującym w `src/` jest `composition.ts:385`.
  - Blind spot: None significant.
- **Fix B**: Typ wymagany i 43 wywołania przepisane na `testEnv()`
  - Strength: Kompilator wymusza maskowanie wszędzie.
  - Tradeoff: 20 plików testów w diffie fazy 1.
  - Confidence: HIGH — `testEnv()` daje pełny Env.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F2 — Lista plików testów pomija główne wywołania zmienianych sygnatur

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1, zmiana 6; Faza 2, zmiana 5
- **Detail**: Wymagane `canary` w `SupportAgentDeps`, `finalizeSupportAnswer`, `streamSupportAgent` i `askSupportAgent` dotyka wywołań, których plan nie wymienia: `tests/graph/support-agent.test.ts` (33× finalize, 37× `createSupportAgent`), `tests/unit/agents/support-stream.test.ts` (14×), `tests/unit/agents/ask.test.ts` (28×), `tests/unit/models/provider-timeouts.test.ts`, `tests/integration/core-persistence.test.ts`, `tests/integration/refund-approval-postgres.test.ts`.
- **Fix**: Dopisać te pliki do list „File” w fazach 1 i 2 oraz wspólną stałą `TEST_CANARY` w `tests/support/`.
- **Decision**: FIXED

### F3 — Test promptu w agencie: wskazać mechanizm

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1, zmiana 6
- **Detail**: `fakeModel()` zapisuje odebrane wiadomości w `.calls` (`node_modules/@langchain/core/dist/testing/fake_model_builder.d.ts:37-41`). Istniejący wzorzec: `tests/graph/support-agent.test.ts:143-148`.
- **Fix**: Wskazać w kontrakcie testu `.calls` i ten wzorzec.
- **Decision**: FIXED

### F4 — supportAnswerEvents nie ma testu jednostkowego

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 3, zmiana 3
- **Detail**: Reguła „jedno `prompt_leak` na turę ze strumienia albo z finalize” żyje w czystej funkcji bez testu; plan sprawdza ją tylko przez test serwisu.
- **Fix**: `tests/unit/api/turn-metrics.test.ts` z czterema przypadkami: brak wycieku, tylko strumień, tylko finalize, oba (jedno zdarzenie).
- **Decision**: FIXED

### F5 — Granice maskowania w trace'ach nie są zapisane

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 4, zmiana 3 (THREAT-MODEL)
- **Detail**: Anonimizator nie obejmuje tagów, `serialized`, `invocation_params` ani tekstu głębiej niż `maxDepth: 24` (`node_modules/langsmith/lib/client.js:1369-1391`). Wywołanie LLM bez `callbacks` i poza `traceable` przy `LANGSMITH_TRACING=true` dostaje domyślny tracer bez anonimizatora (`node_modules/@langchain/core/dist/callbacks/manager.js:523-538`). Dziś każda ścieżka podaje nasz tracer.
- **Fix**: Dopisać te granice jako ryzyko szczątkowe w wierszu „Wyciek promptu systemowego” w `docs/THREAT-MODEL.md`.
- **Decision**: FIXED
