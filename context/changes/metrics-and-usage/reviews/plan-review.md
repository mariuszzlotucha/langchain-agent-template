<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Metryki modelu w `/metrics` i zdarzenie `usage` w strumieniu rozmowy

- **Plan**: context/changes/metrics-and-usage/plan.md
- **Mode**: Deep
- **Date**: 2026-12-07
- **Verdict**: REVISE → SOUND po poprawkach
- **Findings**: 1 critical, 3 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | FAIL |
| Plan Completeness | WARNING |

## Grounding
10/10 paths ✓, 5/5 symbols ✓, brief↔plan ✗ (F5)

## Findings

### F1 — Nieznana trasa pod `/v1` nie jest `unmatched`

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 1 — #8 middleware HTTP, #10 testy
- **Detail**: Handler 404 Nesta to trasa `router.all('*path')` pod `/v1` (`@nestjs/platform-express` `express-adapter.js:194-198`), więc `GET /v1/nope` ma `req.route.path === "*path"`, a test oczekiwał `route="unmatched"`. Wykluczone `/metrics` dostaje `all("/metrics")` (`:207-209`).
- **Fix**: `"unmatched"`, gdy ścieżka nie jest stringiem albo równa się `"*path"`; testy `GET /v1/nope` i `POST /v1/health`.
- **Decision**: FIXED

### F2 — Wymagane zależności łamią około 60 wywołań niewymienionych w planie

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architectural Fitness
- **Location**: Fazy 2, 3, 4
- **Detail**: Wymagane `metrics` w `AskSupportAgentDeps`/`RetrieverDeps` i `maxContextTokens` przez `createSupportAgent` łamią wywołania w `ask.test.ts`, `support-stream.test.ts`, `tests/graph/support-agent.test.ts`, `retriever.test.ts`, `search-knowledge-base.test.ts`, `provider-timeouts.test.ts` i `tests/integration/*`. Ograniczenie `/goal` zabrania zmian testów spoza planu.
- **Fix A ⭐ Recommended**: `metrics` wymagane, plan wymienia pliki testów do uzupełnienia o samą zależność; `maxContextTokens` opcjonalne z `DEFAULT_RETRIEVAL_MAX_CONTEXT_TOKENS`.
  - Strength: produkcja nie zgubi metryk; testy agenta bez zmian.
  - Tradeoff: mechaniczne edycje około 40 wywołań.
  - Confidence: HIGH — lista wywołań z grep.
  - Blind spot: None significant.
- **Fix B**: wszystko opcjonalne, `metrics` domyślnie no-op.
  - Strength: prawie bez edycji testów.
  - Tradeoff: nowe miejsce bez metryk gubi dane po cichu.
  - Confidence: HIGH.
  - Blind spot: wymaga testu kompozycji.
- **Decision**: FIXED (Fix A)

### F3 — Istniejące asercje `toEqual` pękną po dodaniu `usage`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 5 — #4, #6
- **Detail**: `tests/unit/api/chat.test.ts:81` i `:175`, `tests/unit/api/approvals.test.ts:203` porównują całe ciało odpowiedzi.
- **Fix**: wymienić te asercje w fazie 5 jako miejsca do uzupełnienia o `usage`.
- **Decision**: FIXED

### F4 — Wiadomości ze strumienia mają całą historię po poprawnej odpowiedzi

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 3 — #1 `structuredOutputOutcome`
- **Detail**: Aktualizacja `model_request` przy poprawnym structured response zwraca `[...state.messages, ...new]` (`AgentNode.js:87-92`), a `stream.ts:86` dokłada całość. Wynik jest poprawny tylko dzięki cięciu po ostatnim `HumanMessage`. Poprawny `ToolMessage` ma `status` `undefined`.
- **Fix**: zapisać to w kontrakcie i dodać test z historią wcześniejszej tury.
- **Decision**: FIXED

### F5 — Brief mówi „jeden PR”

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: plan-brief.md — Estimated effort
- **Detail**: Sprzeczne z nową regułą o osobnym PR planu (`context/foundation/lessons.md`).
- **Fix**: „PR planu + PR implementacji”.
- **Decision**: FIXED

### F6 — Scrape `/metrics` zaśmieca log i metrykę HTTP

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1 — #8
- **Detail**: `pino-http` loguje każdy scrape, a middleware liczy go w `http_request_duration_seconds`.
- **Fix**: pomijać trasę `/metrics` w middleware i w `autoLogging.ignore`.
- **Decision**: FIXED
