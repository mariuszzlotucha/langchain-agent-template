<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Zwrot z zatwierdzeniem, dokładnie raz, z trwałym audytem

- **Plan**: context/changes/refund-with-approval/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: REVISE → SOUND po poprawkach
- **Findings**: 1 critical, 3 warnings, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | FAIL |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding
Grounding: 14/14 paths ✓, 6/6 symbols ✓, brief↔plan ✓. Weryfikacja na `node_modules` (langchain 1.6.10, @langchain/langgraph 1.7.7): potwierdzone `when` z `req.state`, asynchroniczna fabryka `description`, format `interruptId` `^[0-9a-f]{32}$`, `runtime.state`/`toolCallId`/`signal` w narzędziu, `entrypoint` i retry `task` bez checkpointera, `agent.getState`.

## Findings

### F1 — SSE approval_required nie wyjdzie dla przerwań per_call

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: End-State Alignment
- **Location**: Faza 4, zmiana 4
- **Detail**: `stream-events.ts:13-23` parsuje tylko kształt `batched`. Wartość `per_call` to `{ type: "tool_approval", tool_call_id, name, args, description }` (`hitl.js:572-578`), więc `stream-events.ts:64-65` nic nie wyśle, a istniejący test na kształcie `batched` dalej przejdzie.
- **Fix**: `mapStreamChunk` przez `toPendingApprovals`, test `stream-events` na kształt `per_call`, test API na `approval_required` z `interruptId`.
- **Decision**: FIXED

### F2 — approvedBy po edycji może wyjść "auto"

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Faza 3, zmiana 4
- **Detail**: Narzędzie liczyło predykat na argumentach po edycji. HITL nie zostawia znacznika decyzji (`hitl.js:581`), a edycja na kwotę z polecenia pracownika dawała `auto`.
- **Fix**: `refundNeedsApproval` na oryginalnych argumentach z `AIMessage` w `runtime.state.messages` (per_call go nie przepisuje); brak wywołania → `human`; test grafu z edycją 25000 → 5000.
  - Strength: Bez nowego kanału, na stanie, który narzędzie już ma.
  - Tradeoff: Zależność od braku przepisywania `AIMessage` w `per_call`, przypięta testem.
  - Confidence: HIGH — potwierdzone w `hitl.js` i `ToolNode.js`.
  - Blind spot: Stan po podsumowaniu rozmowy (obsłużony jako `human`).
- **Decision**: FIXED

### F3 — Pole edycji to edited_action i pełne argumenty

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 5, zmiana 1, krok 7
- **Detail**: Plan podawał `editedAction` z dopiskiem „pole sprawdź”. W `per_call` jest `edited_action` (`hitl.js:133, 584`), z pełnym schematem argumentów.
- **Fix**: `{ type: "edit", edited_action: { name, args: { ...original, ...edited } } }`, opis błędu i `DEFAULT_EDIT_NOTICE`.
- **Decision**: FIXED

### F4 — Błędne uzasadnienie „Pozycja HITL w stosie”

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Critical Implementation Details
- **Detail**: `toolCallLimitMiddleware` działa w `afterModel` (`toolCallLimit.js:224-356`), HITL `per_call` pomija `afterModel` (`hitl.js:596`); kolejność nie ma znaczenia, licznik żyje do `afterAgent`.
- **Fix**: Punkt przepisany zgodnie z faktycznym mechanizmem.
- **Decision**: FIXED

### F5 — Niepełny zasięg zmian w planie

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1, Faza 2, Critical Implementation Details
- **Detail**: Fałszywe repozytoria inline w `tool-error-sanitizer.test.ts:54, 107` potrzebują `recordRefund`; `InMemoryAuditLog` kopiuje `details` płytko; punkt o testach z T-1001 na Postgresie był nieprawdziwy.
- **Fix**: Dopisane do faz 1 i 2; punkt zawężony do nowych testów.
- **Decision**: FIXED
