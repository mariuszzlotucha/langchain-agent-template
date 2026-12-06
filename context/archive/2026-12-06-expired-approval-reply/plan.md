# Prawdziwa odpowiedź po odrzuceniu zwrotu — plan implementacji

## Overview

Po każdym odrzuceniu wywołania `request_refund` (wygaśnięcie zatwierdzenia, odrzucenie przez pracownika z domyślną wiadomością albo z własnym `message`) model mówi pracownikowi, że zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji. Odpowiedź, która mimo to mówi, że prośba została wysłana, czeka albo musi zostać zatwierdzona, dostaje ostrzeżenie `PENDING_REFUND_CLAIM` i `needsHuman: true`.

Źródło: test ręczny 1.4 zmiany `approval-ttl` (`context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md`). Po wygaśnięciu `gpt-4.1-mini` odpisał: „Wysłałem prośbę o zwrot 250 zł … zwrot wymaga ręcznej weryfikacji, więc musi go zatwierdzić pracownik obsługi klienta”.

Praca na gałęzi `expired-approval-reply`, do `main` przez PR.

## Current State Analysis

- HITL (`langchain` 1.6.10, `node_modules/langchain/dist/agents/middleware/hitl.js:582`, `:202-212`) zamienia `reject` w `ToolMessage` z `content` = `decision.message`, `name` narzędzia i `status: "error"`, bez żadnego dopisku. Model dostaje dosłownie tekst wiadomości odrzucenia.
- `EXPIRED_REJECT_MESSAGE` (`src/agents/support/approval-ttl.ts:7-8`): „Zatwierdzenie wygasło bez decyzji. Nie ponawiaj tego wywołania w tej turze. Powiedz pracownikowi, że sprawa wymaga ręcznej weryfikacji.” Nie mówi, że zwrotu nie wykonano. „Bez decyzji” jest nieprawdą, gdy decyzja przyszła po terminie.
- `defaultRejectMessage(toolName)` (`src/agents/support/approval-policy.ts:51-53`) ma tę samą lukę. Wiadomość własna pracownika (`message` w `ApprovalDecisionBody`, 1–500 znaków) trafia do modelu bez zmian i bez żadnej wskazówki.
- `SUPPORT_SYSTEM_PROMPT` (`src/agents/support/support.prompt.ts:12-13`) mówi tylko: po odrzuceniu przez pracownika nie wołaj ponownie `request_refund` i powiedz, że sprawa wymaga ręcznej weryfikacji. Nie mówi o wygaśnięciu ani o tym, czego nie wolno twierdzić.
- `finalize.ts` ma kontrolę `UNBACKED_REFUND_CLAIM` (`REFUND_CLAIM_REGEX`, `:39-40`; `withTurnChecks`, `:111-117`). Łapie tylko twierdzenie, że zwrot wykonano. „Wysłałem prośbę” i „czeka na zatwierdzenie” przechodzą.
- `finalizeSupportAnswer` liczy bieżącą turę od ostatniej wiadomości pracownika (`currentTurn`, `:43-45`), więc po wznowieniu tura zawiera wywołanie `request_refund` i odrzucający `ToolMessage`. Wynik idzie do klienta tylko wtedy, gdy nic nie czeka na decyzję (`approvals.service.ts:234-237`; strumień kończy się bez `final` przy `approval_required`).
- Framework evali nie istnieje: brak `evals/run-evals.ts`, a job `evals` w CI (`.github/workflows/ci.yml:103-109`) tylko wypisuje komunikat. Planowany dataset 11.19 nie umie wznowić biegu po przerwaniu.
- Teksty są przypięte w testach: `tests/unit/agents/approval-policy.test.ts:36-41` (dokładny tekst `defaultRejectMessage`), `tests/unit/api/approvals.test.ts` (porównanie z `EXPIRED_REJECT_MESSAGE` przez stałą). Promptu nie sprawdza żaden test.

## Desired End State

- `EXPIRED_REJECT_MESSAGE` mówi, że zatwierdzenie wygasło przed decyzją, zwrotu nie wykonano, nic nie czeka na zatwierdzenie, i co powiedzieć pracownikowi.
- `defaultRejectMessage(toolName)` mówi, że wywołania nie wykonano i nic nie czeka na decyzję. Zostaje ogólny dla każdego narzędzia z HITL.
- `SUPPORT_SYSTEM_PROMPT` ma regułę dla każdego odrzuconego `request_refund` (przez pracownika albo po wygaśnięciu): nie ponawiaj w tej turze, powiedz, że zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji, nigdy nie mów, że prośbę wysłano, że czeka albo że ktoś musi ją jeszcze zatwierdzić.
- `finalizeSupportAnswer` dodaje `PENDING_REFUND_CLAIM` i `needsHuman: true`, gdy odpowiedź pasuje do `PENDING_REFUND_CLAIM_REGEX`, a w bieżącej turze jest odrzucony `request_refund` (`ToolMessage` tego narzędzia ze `status: "error"` albo z wynikiem `REFUND_REJECTED`) i nie ma `REFUND_EXECUTED`. Odpowiedź zostaje bez zmian. Kontrola działa tylko tam, gdzie powstaje `final`: przy zwykłym odrzuceniu (`200`). Przy wygaśnięciu `decide` rzuca `409 APPROVAL_EXPIRED` przed `finalizeSupportAnswer` (`approvals.service.ts:230-231`), więc tam chronią tylko tekst `EXPIRED_REJECT_MESSAGE` i reguła w prompcie, a odpowiedź modelu zostaje w historii rozmowy (`GET`) bez flagi.
- Weryfikacja: testy Vitest bez sieci, potem ręczny test z `gpt-4.1-mini` dla wygaśnięcia i dla zwykłego odrzucenia.

### Key Discoveries:

- `ToolMessage` odrzucenia ma `name` narzędzia i `status: "error"` (`hitl.js:202-212`), więc kontrola rozpoznaje go tak samo jak `unbackedRefundClaim` rozpoznaje wynik (`finalize.ts:96-104`).
- Wzorzec ostrzeżenia: typ `AnswerWarning` (`finalize.ts:14-21`), stała regex obok `REFUND_CLAIM_REGEX`, dopisek w `withTurnChecks` i w komentarzu nad `finalizeSupportAnswer`.
- Test grafu z `fakeModel` i `refundSetup` (`tests/graph/support-agent.test.ts:741-787`) pokazuje, jak odrzucić wywołanie (`resume(interruptId, { type: "reject" })`) i sprawdzić `finalizeSupportAnswer(result)`.

## What We're NOT Doing

- Bez frameworka evali i bez skryptu z prawdziwym modelem. To zadania 8.x i 11.19; zachowanie modelu sprawdza ręczny test.
- Bez podmiany odpowiedzi modelu na stały tekst po trafieniu kontroli: tylko ostrzeżenie i `needsHuman: true`, jak przy `UNBACKED_REFUND_CLAIM`.
- Bez kontroli odpowiedzi przy wygaśnięciu: `409 APPROVAL_EXPIRED` nie niesie `final`, a `finalizeSupportAnswer` nie jest tam wołane.
- Bez kontroli „czeka na zatwierdzenie” w turze bez odrzuconego `request_refund` (np. objaśnienie polityki zwrotów z bazy wiedzy).
- Bez zmiany wiadomości własnej pracownika: idzie do modelu dosłownie (zadanie 11.24); prawdę zapewniają prompt i kontrola.
- Bez rejestru promptów i `prompts:lock` (zadanie 11.5 nie istnieje).

## Implementation Approach

Trzy warstwy, każda z testem: fakt w wiadomości odrzucenia (model dostaje gotowe zdanie), reguła w prompcie (obejmuje też własny `message` pracownika), kontrola w kodzie (pilnuje wyniku niezależnie od modelu). Kontrola jest wąska: działa tylko po odrzuconym `request_refund`, gdzie każde „czeka” albo „wysłałem” jest nieprawdą, bo odpowiedź końcowa nie powstaje, gdy coś naprawdę czeka.

## Critical Implementation Details

- **Regex `PENDING_REFUND_CLAIM_REGEX`** łapie polskie formy z testu i ich bliskie warianty, bez wielkości liter: „wysłałem/wysłałam/przekazałem/przekazałam (prośbę|wniosek)”, „(prośba|wniosek) (został/została) wysłan…/przekazan…”, „czeka/oczekuje na (zatwierdzenie|akceptację|decyzję)”, „musi (go|ją|to)? zatwierdzić”, „do zatwierdzenia”. Test pokrywa dokładne zdanie z testu 1.4 i co najmniej jedno zdanie prawdziwe, które nie może pasować („Zatwierdzenie wygasło, zwrotu nie wykonano. Sprawa wymaga ręcznej weryfikacji.”). Granica przyjęta świadomie: rada „Jeśli zwrot jest nadal potrzebny, poproś ponownie; kierownik musi go zatwierdzić.” po odrzuceniu pasuje i daje `needsHuman: true`; test utrwala to trafienie.

## Phase 1: Teksty, prompt i bezpiecznik

### Overview

Nowe teksty obu wiadomości odrzucenia, reguła w prompcie i kontrola `PENDING_REFUND_CLAIM`, z testami.

### Changes Required:

#### 1. Wiadomości odrzucenia

**File**: `src/agents/support/approval-ttl.ts`, `src/agents/support/approval-policy.ts`, `tests/unit/agents/approval-policy.test.ts`, `tests/unit/agents/approvals.test.ts`

**Intent**: Model dostaje fakt (nic nie wykonano, nic nie czeka) i zdanie dla pracownika, zamiast samego „wymaga ręcznej weryfikacji”.

**Contract**:
- `EXPIRED_REJECT_MESSAGE` = „Zatwierdzenie wygasło przed decyzją. Zwrot nie został wykonany i nic nie czeka na zatwierdzenie. Nie ponawiaj tego wywołania w tej turze. Powiedz pracownikowi, że zatwierdzenie wygasło, zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji.”
- `defaultRejectMessage(toolName)` = „Pracownik odrzucił wywołanie \`<toolName>\`. Wywołanie nie zostało wykonane i nic nie czeka na decyzję. Nie ponawiaj go w tej turze. Powiedz pracownikowi, że operacji nie wykonano i sprawa wymaga ręcznej weryfikacji.”
- Test `defaultRejectMessage` (`approval-policy.test.ts:36-41`) dostaje nowy tekst: **zmiana istniejącego testu**. Nowy test w `tests/unit/agents/approvals.test.ts` (sekcja wygaśnięcia) sprawdza dokładny tekst `EXPIRED_REJECT_MESSAGE`.

#### 2. Reguła w prompcie

**File**: `src/agents/support/support.prompt.ts`, nowy `tests/unit/agents/support-prompt.test.ts`

**Intent**: Reguła obejmuje każde odrzucenie `request_refund`, także z własną wiadomością pracownika, której treści nie kontrolujemy.

**Contract**: wiersz 13 (`If a refund is rejected by the employee…`) zastąpiony regułą: gdy `request_refund` zostało odrzucone (przez pracownika albo bo zatwierdzenie wygasło), nie wołaj go ponownie w tej turze; powiedz, że zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji; nigdy nie mów, że prośbę wysłano, że czeka ani że ktoś musi ją jeszcze zatwierdzić. Prompt zostaje po angielsku z „Respond in Polish”. Test sprawdza, że `SUPPORT_SYSTEM_PROMPT` zawiera tę regułę (fragmenty „was not made” i „never say”), żeby nie zniknęła przy edycji.

#### 3. Kontrola `PENDING_REFUND_CLAIM`

**File**: `src/agents/support/finalize.ts`, `tests/unit/agents/finalize.test.ts`, `tests/graph/support-agent.test.ts`

**Intent**: Odpowiedź po odrzuconym zwrocie, która mówi, że coś czeka albo zostało wysłane, trafia do człowieka.

**Contract**:
- `AnswerWarning += "PENDING_REFUND_CLAIM"`; eksportowana `PENDING_REFUND_CLAIM_REGEX` (zob. Critical Implementation Details).
- Nowa funkcja `pendingRefundClaim(answer, turn)`: `true`, gdy regex pasuje, w turze jest `ToolMessage` z `name === TOOL_NAMES.requestRefund` i (`status === "error"` albo tekst zaczyna się od `REFUND_REJECTED`), i żaden `ToolMessage` tego narzędzia nie ma linii `REFUND_EXECUTED`.
- `withTurnChecks` dopisuje `PENDING_REFUND_CLAIM` po `UNBACKED_REFUND_CLAIM`, z `needsHuman: true`. Komentarze nad `withTurnChecks` i `finalizeSupportAnswer` wymieniają nowe ostrzeżenie.
- Testy jednostkowe (`finalize.test.ts`): zdanie z testu 1.4 po odrzuconym `request_refund` → `PENDING_REFUND_CLAIM` i `needsHuman: true`; to samo zdanie bez odrzuconego wywołania w turze → brak ostrzeżenia; zdanie prawdziwe po odrzuceniu → brak ostrzeżenia; po `REFUND_REJECTED` → ostrzeżenie; po `REFUND_EXECUTED` → brak; odrzucenie w poprzedniej turze → brak; rada „Jeśli zwrot jest nadal potrzebny, poproś ponownie; kierownik musi go zatwierdzić.” po odrzuceniu → ostrzeżenie (świadoma granica).
- Test grafu (`support-agent.test.ts`, obok „blocks a second refund after a rejection”): `fakeModel` proponuje zwrot, `resume(..., { type: "reject" })`, model odpowiada `answerWith("Wysłałem prośbę o zwrot 250 zł … musi go zatwierdzić pracownik.")` → `finalizeSupportAnswer(result)` ma `warnings: ["PENDING_REFUND_CLAIM"]` i `needsHuman: true`; `ToolMessage` odrzucenia ma nowy tekst `defaultRejectMessage`.

### Success Criteria:

#### Automated Verification:

- Testy jednostkowe i grafu przechodzą: `npm test`
- Typy i lint: `npm run typecheck && npm run lint`
- Testy integracyjne bez regresji: `npm run test:integration`

#### Manual Verification:

- Z `gpt-4.1-mini`: po wygaśnięciu (powtórka testu 1.4) i po zwykłym `reject` odpowiedź mówi, że zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji, bez „wysłałem prośbę” ani „czeka na zatwierdzenie”

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej przejdź dalej.

---

## Phase 2: Dokumenty

### Overview

README i ADR zgodne z nowymi tekstami i ostrzeżeniem.

### Changes Required:

#### 1. README i ADR 0004

**File**: `README.md`, `docs/adr/0004-hitl-per-call.md`

**Intent**: Opis `PENDING_REFUND_CLAIM` obok `UNBACKED_REFUND_CLAIM` (sekcja 1.4 i opis `finalize.ts` w drzewie) oraz nowej treści obu wiadomości odrzucenia.

**Contract**: README sekcja 1.4 (akapit o `UNBACKED_REFUND_CLAIM` i opis odrzucenia), wiersz `finalize.ts` w drzewie; ADR 0004 punkty o wiadomości odrzucenia i wygaśnięciu.

### Success Criteria:

#### Automated Verification:

- Lint przechodzi: `npm run lint`

#### Manual Verification:

- Teksty wiadomości i nazwa ostrzeżenia w README i ADR zgadzają się z kodem

**Implementation Note**: Po fazie zatrzymaj się na ręczne potwierdzenie.

---

## Testing Strategy

### Unit Tests:

- `defaultRejectMessage` i `EXPIRED_REJECT_MESSAGE`: dokładny tekst.
- `SUPPORT_SYSTEM_PROMPT`: reguła odrzucenia obecna.
- `pendingRefundClaim` przez `finalizeSupportAnswer`: trafienie po odrzuceniu, po `REFUND_REJECTED`; brak trafienia bez odrzucenia, po `REFUND_EXECUTED`, dla zdania prawdziwego, dla odrzucenia z poprzedniej tury.
- Graf: odrzucenie przez HITL, potem odpowiedź z „wysłałem prośbę” → `PENDING_REFUND_CLAIM`.

### Integration Tests:

- Bez nowych. `npm run test:integration` pilnuje regresji.

### Manual Testing Steps:

1. `npm run build`, aplikacja z `APPROVAL_TTL_HOURS=1`, `PERSISTENCE=postgres`, `MODEL=openai:gpt-4.1-mini`.
2. Wiadomość „Zwróć 250 zł dla T-1001, podwójne obciążenie” → `approval_required`.
3. Druga instancja z zegarem +61 min (jak w `context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md`), `approve` → `409 APPROVAL_EXPIRED`; `GET` rozmowy: ostatnia odpowiedź mówi, że zwrotu nie wykonano, bez „wysłałem”/„czeka”.
4. Nowa rozmowa, ten sam zwrot, `reject` bez `message` → odpowiedź `final` mówi, że zwrotu nie wykonano; `warnings` bez `PENDING_REFUND_CLAIM`.

## Performance Considerations

Jeden regex i przejście po wiadomościach tury, tylko przy odpowiedzi końcowej.

## Migration Notes

Bez migracji. Nowy tekst odrzucenia dotyczy tylko decyzji wysłanych po wdrożeniu.

## References

- Test ręczny: `context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md`
- Poprzednia zmiana: `context/archive/2026-12-06-approval-ttl/plan.md`
- `src/agents/support/finalize.ts:39-117`, `src/agents/support/support.prompt.ts:12-13`, `src/agents/support/approval-policy.ts:51-53`, `src/agents/support/approval-ttl.ts:7-8`
- HITL: `node_modules/langchain/dist/agents/middleware/hitl.js:202-212`, `:582`
- Zadania: 11.24 (wiadomość odrzucenia), 11.26 (`UNBACKED_REFUND_CLAIM`), 11.19 (evale zachowania)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Teksty, prompt i bezpiecznik

#### Automated

- [x] 1.1 Testy jednostkowe i grafu przechodzą: `npm test` — 8864497
- [x] 1.2 Typy i lint: `npm run typecheck && npm run lint` — 8864497
- [x] 1.3 Testy integracyjne bez regresji: `npm run test:integration` — 8864497

#### Manual

- [x] 1.4 Z `gpt-4.1-mini`: po wygaśnięciu i po zwykłym `reject` odpowiedź mówi, że zwrotu nie wykonano, bez „wysłałem prośbę” ani „czeka na zatwierdzenie” — wyniki: `reviews/manual-checks.md`

### Phase 2: Dokumenty

#### Automated

- [x] 2.1 Lint przechodzi: `npm run lint` — 4c0c113

#### Manual

- [x] 2.2 Teksty wiadomości i nazwa ostrzeżenia w README i ADR zgadzają się z kodem — wyniki: `reviews/manual-checks.md`
