<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Prawdziwa odpowiedź po odrzuceniu zwrotu

- **Plan**: context/changes/expired-approval-reply/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success Criteria: `npm run typecheck && npm run lint && npm test && npm run test:integration` PASS (899 unit, 81 integration). Manual 1.4 i 2.2 oczekują.

## Findings

### F1 — Regex łapie prawdziwe zdania z zaprzeczeniem

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/finalize.ts:48
- **Detail**: `PENDING_REFUND_CLAIM_REGEX` nie ma ochrony przed zaprzeczeniem. Pasują prawdziwe zdania: „Zwrotu nie wykonano i nic nie czeka na decyzję.”, „…nic nie czeka na zatwierdzenie.”, „Wniosek nie został przekazany do zatwierdzenia.”, „…więc nikt nie musi go zatwierdzić.” (sprawdzone `node -e`). Dwa pierwsze to sformułowania z naszych nowych wiadomości odrzucenia, więc model, który je wiernie powtórzy po zwykłym `reject`, dostanie fałszywe `PENDING_REFUND_CLAIM` i `needsHuman: true`. Plan zaakceptował tylko granicę „kierownik musi go zatwierdzić”. Żaden test nie pokrywa form z zaprzeczeniem.
- **Fix A ⭐ Recommended**: Negative lookbehind `nie\s+` przed alternatywami `czeka|oczekuje`, `musi`, `do zatwierdzenia`, `wysłan|przekazan` (np. `(?<!\bnie\s)`, z uwagą na polskie litery) plus testy dla zdań z zaprzeczeniem.
  - Strength: Usuwa fałszywe trafienia u źródła, także przy wiadomości własnej pracownika i swobodnych sformułowaniach modelu.
  - Tradeoff: Regex dłuższy; zaprzeczenie dalej od czasownika („nie zostanie on przekazany”) nadal przejdzie.
  - Confidence: MED — lookbehind działa w Node 22; pokrycie zależy od listy testowych zdań.
  - Blind spot: Nie znamy faktycznych sformułowań `gpt-4.1-mini` przed testem ręcznym 1.4.
- **Fix B**: Usunąć „nic nie czeka na …” z `EXPIRED_REJECT_MESSAGE` i `defaultRejectMessage`.
  - Strength: Mała zmiana, model nie dostaje do powtórzenia frazy, która wyzwala kontrolę.
  - Tradeoff: Traci fakt „nic nie czeka”, który był celem planu; inne zaprzeczenia dalej dają fałszywe trafienia.
  - Confidence: MED — usuwa najbardziej prawdopodobną ścieżkę, nie całą klasę.
  - Blind spot: Model może sam napisać „nic nie czeka”.
- **Decision**: FIXED (Fix A: NOT_NEGATED lookbehind przed każdą alternatywą, testy zdań z zaprzeczeniem)

### F2 — `REFUND_REJECTED` po edycji HITL nie jest rozpoznawany

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/finalize.ts:126
- **Detail**: `message.text.startsWith("REFUND_REJECTED")`. Po edycji HITL dopisuje notkę przed wynikiem narzędzia, dlatego `REFUND_EXECUTED_LINE` używa `/^REFUND_EXECUTED/m`. Pracownik edytuje kwotę, narzędzie zwraca `REFUND_REJECTED reason=EXCEEDS_REMAINING`, model pisze „Wysłałem prośbę…” → brak `PENDING_REFUND_CLAIM`.
- **Fix**: Dodać `REFUND_REJECTED_LINE = /^REFUND_REJECTED/m` obok `REFUND_EXECUTED_LINE`, użyć w `pendingRefundClaim`, dodać test z notką edycji przed `REFUND_REJECTED`.
- **Decision**: FIXED (REFUND_REJECTED_LINE = /^REFUND_REJECTED/m, test z notką edycji HITL)

### F3 — Luki regexu: formy bezosobowe i synonimy

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/finalize.ts:48
- **Detail**: Nie pasują „wysłano prośbę”, „przesłałem wniosek”, „zgłosiłem zwrot”, „zlecenie zostało złożone”. Kontrola jest siatką bezpieczeństwa, główną ochroną są tekst wiadomości i prompt.
- **Fix**: Dopisać `wysłano|przesłał(em|am)` do regexu z testami albo zostawić i obserwować w teście ręcznym 1.4.
- **Decision**: FIXED (wysłano/przekazano/przesłano i przesłał(em|am) w regexie, testy)

### F4 — Każdy wynik `status: "error"` liczy się jako odrzucenie

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/agents/support/finalize.ts:126
- **Detail**: Limit wywołań i oczyszczony błąd narzędzia też dają `status: "error"`. Zachowanie poprawne (zwrot nie wykonany, nic nie czeka), duplikatów z `TOOL_CALL_LIMIT`/`TOOL_ERROR` nie ma, bo wtedy odpowiedź to `TOOL_LIMIT_ANSWER_TEXT`. Brak testu, który to utrwala.
- **Fix**: Dodać test z wynikiem `Tool call limit exceeded.` (`status: "error"`) i zdaniem „czeka na zatwierdzenie” → ostrzeżenie.
- **Decision**: FIXED (test: wynik „Tool call limit exceeded.” ze status error daje PENDING_REFUND_CLAIM)

## Triage

- Fixed: F1 (Fix A), F2, F3, F4
- Po poprawkach: `npm run typecheck && npm run lint && npm test && npm run test:integration` PASS (909 unit, 81 integration); break-check: bez `NOT_NEGATED` 5 testów czerwonych, ze `startsWith` 1 test czerwony.
