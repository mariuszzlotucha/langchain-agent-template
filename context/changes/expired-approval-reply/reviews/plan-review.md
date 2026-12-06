<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Prawdziwa odpowiedź po odrzuceniu zwrotu

- **Plan**: context/changes/expired-approval-reply/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: SOUND
- **Findings**: 0 critical, 1 warning, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | PASS |
| Plan Completeness | PASS |

## Grounding

9/9 paths ✓ (`tests/unit/agents/support-prompt.test.ts` nowy), 5/5 symbols ✓ (`defaultRejectMessage`, `EXPIRED_REJECT_MESSAGE`, `withTurnChecks`, `refundSetup`, `answerWith`), brief↔plan ✓, Progress↔Phase ✓. `tests/graph` należy do `npm test` (`vitest.config.ts:21`).

## Findings

### F1 — Bezpiecznik nie działa przy wygaśnięciu, czyli w przypadku z testu 1.4

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Desired End State, Phase 1 §3, brief „Success Criteria”
- **Detail**: Przy wygaśnięciu `decide` wznawia bieg, a potem rzuca `409 APPROVAL_EXPIRED` (`approvals.service.ts:230-231`), zanim zawoła `finalizeSupportAnswer`. Odpowiedź modelu trafia tylko do checkpointu i do `GET` rozmowy, bez `warnings`. `PENDING_REFUND_CLAIM` chroni więc tylko zwykłe odrzucenie (`200` z `final`). Brief obiecywał, że fałszywe „wysłałem prośbę” po każdym odrzuceniu trafi do człowieka.
- **Fix A ⭐ Recommended**: opisać zakres w planie i briefie.
  - Strength: plan mówi prawdę i nie wymaga nowej ścieżki w API.
  - Tradeoff: fałszywy tekst może zostać w historii `GET` bez flagi.
  - Confidence: HIGH — kod wprost pomija `finalize` na tej ścieżce.
  - Blind spot: nie sprawdzono, czy jakiś klient pokazuje `messages` z `GET` jako odpowiedź agenta.
- **Fix B**: przy wygaśnięciu zawołać `finalizeSupportAnswer(result)` przed `409` i przy `PENDING_REFUND_CLAIM` zapisać `logger.warn`, z testem API.
  - Strength: wykrywa przypadek z testu 1.4.
  - Tradeoff: nowy krok w `approvals.service.ts`, a log to nie człowiek.
  - Confidence: MED — wartość zależy od tego, czy ktoś czyta logi `warn`.
  - Blind spot: brak alertów na logi (zadanie 11.20).
- **Decision**: FIXED via Fix A — ograniczenie dopisane w Desired End State, What We're NOT Doing i w briefie (Open Risks, Success Criteria)

### F2 — Regex może trafić w prawdziwą radę

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details
- **Detail**: Alternatywy „musi (go) zatwierdzić” i „do zatwierdzenia” mogą trafić w prawdziwe zdanie po odrzuceniu, np. „Jeśli zwrot jest nadal potrzebny, poproś ponownie; kierownik musi go zatwierdzić.” Skutek to tylko `needsHuman`.
- **Fix**: dopisać to zdanie do testów z jawnie wybranym wynikiem (trafienie) i zapisać granicę w planie.
- **Decision**: FIXED — granica opisana w Critical Implementation Details, przypadek dopisany do testów `finalize.test.ts` w Phase 1 §3
