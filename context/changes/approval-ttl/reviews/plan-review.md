<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Wygasanie czekającego zatwierdzenia i outcome po błędzie biegu

- **Plan**: context/changes/approval-ttl/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: SOUND
- **Findings**: 0 critical, 2 warnings, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

12/12 paths ✓, 3/3 symbols ✓, brief↔plan ✓, Progress↔fazy ✓. Weryfikacja podagenta (skrypty z `MemorySaver` i `fakeModel`): `createdAt` nie zmienia się przy `getState`, odrzuconej edycji ani przerwanym wznowieniu; `thread_id` i `tool_call_id` przy wznowieniu zgadzają się z narzędziem; `FixedClock.set()` przesuwa czas, a `overrides.clock` trafia do `core.ports.clock`.

## Findings

### F1 — Zmiana typu `getPendingApprovals` łamie trzy istniejące testy

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Phase 1, zmiana 2
- **Detail**: plan zmienia typ zwracany przez `getPendingApprovals` na `{ approvals, proposedAt }`. Używają jej też `tests/graph/support-agent.test.ts:572`, `tests/unit/agents/approvals.test.ts:64`, `tests/integration/refund-approval-postgres.test.ts:98` i `streamMessage` (`src/api/conversations/conversations.service.ts:68`), których plan nie wymienia.
- **Fix**: zostawić `getPendingApprovals` bez zmian i dodać `getPendingApprovalState(agent, config): Promise<{ approvals; proposedAt: Date | null }>`, używaną tylko w `decide`.
- **Decision**: FIXED

### F2 — Nierealny sposób wywołania przypadku `failed` w teście

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1, zmiana 5
- **Detail**: timeout wymaga co najmniej 5 s (`RUN_TIMEOUT_MS` min 5000), a `reject` z błędem modelu zużywa przerwanie i nie jest przypadkiem „zwrot niezapisany po `approve`”. Sprawdzona droga: `start({ tickets: wrapper })`, gdzie `findById` rzuca błąd przy wznowieniu → `failed` z `INTERNAL`, 0 zwrotów, przerwanie czeka.
- **Fix**: zapisać w zmianie 5 wariant z repozytorium ticketów rzucającym przy wznowieniu.
- **Decision**: FIXED

### F3 — `createdAt` to chwila odpowiedzi modelu, nie samego przerwania

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Current State Analysis, Key Discoveries
- **Detail**: `createdAt` to czas checkpointu sprzed kroku `tools` (`pregel/index.js:561`, `checkpoint.ts`). Przerwanie następuje kilka ms później, po odczycie ticketu do opisu. Termin liczy się od odpowiedzi modelu (bezpieczny kierunek).
- **Fix**: doprecyzować sformułowanie w planie i w ustaleniu z fazy 2.
- **Decision**: FIXED
