# Wygasanie czekającego zatwierdzenia i outcome po błędzie biegu — plan implementacji

## Overview

Czekające zatwierdzenie zwrotu wygasa po `APPROVAL_TTL_HOURS` (domyślnie 168 h, T23 opcja 2). Decyzja dla wygasłego przerwania wznawia bieg z odrzuceniem, zapisuje `approval.decided` z `outcome: "expired"` i zwraca `409 APPROVAL_EXPIRED`. `GET /v1/conversations/:conversationId` pokazuje termin ważności każdego czekającego zatwierdzenia. Razem z tym poprawka uwagi `ai-review` z PR #22: gdy wznowiony bieg kończy się błędem, a zwrot o danym `refundId` jest już zapisany, `approval.decided` dostaje `outcome: "applied"` z `errorCode`, a nie `failed`.

Praca na gałęzi `approval-ttl`, do `main` przez PR.

## Current State Analysis

- `ApprovalsService.decide` (`src/api/conversations/approvals.service.ts`) sprawdza po kolei: rolę `support:agent`, przerwanie wśród czekających (`NO_PENDING_APPROVAL`), `canDecide` (`FORBIDDEN`), edycję pól spoza `editableArgs` (`INVALID_DECISION`), lease (`THREAD_BUSY`), przerwanie ponownie pod lease, potem wznowienie. `DecisionOutcome = "applied" | "invalid" | "failed"`. W `catch` każdy błąd inny niż `INVALID_DECISION` daje `failed` z `errorCode`, także wtedy, gdy narzędzie zdążyło zapisać zwrot.
- `PendingApproval` (`src/agents/support/approvals.ts`) ma `interruptId`, `toolName`, `args`, `description`, `allowedDecisions`. Nie ma `tool_call_id`, choć wartość przerwania `per_call` go niesie (`{ type: "tool_approval", tool_call_id, name, args, description }`). Bez niego `decide` nie wyliczy `refundIdFor(threadId, toolCallId)` (`src/tools/request-refund.tool.ts`).
- Wieku przerwania nikt nie liczy. `agent.graph.getState(...)` zwraca `StateSnapshot.createdAt?: string` (`node_modules/@langchain/langgraph/dist/pregel/types.d.ts:400`), czyli czas ostatniego checkpointu. Przy przerwaniu HITL to checkpoint sprzed kroku `tools`, zapisany zaraz po odpowiedzi modelu (`node_modules/@langchain/langgraph/dist/pregel/index.js:561`); samo przerwanie jest tylko zapisem oczekującym na tym checkpoincie, kilka milisekund później. Termin liczy się więc od odpowiedzi modelu, co jest bezpiecznym kierunkiem. Później `createdAt` się nie zmienia: `getState`, odrzucona edycja (ustalenie 3) i przerwane wznowienie nie zapisują checkpointu (sprawdzone w przeglądzie planu), a nowa wiadomość dostaje `409 APPROVAL_PENDING` przed biegiem.
- `getConversation` (`src/api/conversations/conversations.service.ts:172-198`) czyta snapshot sam i buduje `pendingApprovals` z `ticketNow` (`ConversationView` w `src/api/conversations/dto.ts:60-64`).
- Czas daje port `Clock` (`src/ports/clock.ts`), `core.ports.clock`, w testach `overrides.clock` i `tests/fakes/fixed-clock.ts`.
- Kody błędów są w `src/errors/app-error.ts` (`APPROVAL_PENDING` i `NO_PENDING_APPROVAL`: 409). `APPROVAL_EXPIRED` nie istnieje.
- Env (`src/config/env.ts`) ma `int(min, max)` i `variable(...)`. Zmienne `REFUND_*` są też w `.env.example` i w podsumowaniu startu (`src/config/startup-summary.ts`).
- Test `tests/unit/api/approvals.test.ts:328` („audits a resume that ends with an error as failed with errorCode; the refund stays”) utrwala dzisiejsze zachowanie, które ta zmiana poprawia.

## Desired End State

- `APPROVAL_TTL_HOURS` (int 1–8760, domyślnie `168`) w env, `.env.example`, podsumowaniu startu i README.
- Decyzja (`approve`, `edit` albo `reject`) dla przerwania, którego `createdAt` jest starszy niż `APPROVAL_TTL_HOURS`, wznawia bieg z `{ type: "reject", message: EXPIRED_REJECT_MESSAGE }`, zapisuje jedno `approval.decided` z `decision` z żądania i `outcome: "expired"` i odpowiada `409 APPROVAL_EXPIRED`. Zwrotu nie ma, a po tym przerwanie już nie czeka, więc kolejna wiadomość w rozmowie działa.
- `GET /v1/conversations/:conversationId` zwraca przy każdym czekającym zatwierdzeniu `expiresAt` (ISO 8601) i `expired: boolean`.
- Wznowiony bieg kończy się błędem, a ticket ma zwrot `refundIdFor(threadId, toolCallId)` → `approval.decided` z `outcome: "applied"` i `errorCode`. Bez zapisanego zwrotu zostaje `failed` z `errorCode`.
- Nowa wiadomość w rozmowie z wygasłym, nierozstrzygniętym zatwierdzeniem nadal dostaje `409 APPROVAL_PENDING` (bez zmian).

### Key Discoveries:

- `createdAt` snapshotu zapisuje LangGraph czasem systemowym, a nie przez `Clock`. Test wygaśnięcia ustawia `FixedClock` na chwilę późniejszą od rzeczywistego czasu przerwania o 169 h, liczoną od `createdAt` odczytanego w teście.
- `refundIdFor(threadId, toolCallId)` jest eksportowany z `src/tools/request-refund.tool.ts`. `src/api/` może go importować (warstwa API zależy od rdzenia).
- `toPendingApprovals` służy też w strumieniu SSE i w odpowiedzi `awaiting_approval`, gdzie snapshotu nie ma. Chwila przerwania nie może więc być polem `PendingApproval`. Odczyt ze snapshotu zwraca ją obok listy.

## What We're NOT Doing

- Bez audytu `expired` przy usuwaniu rozmów: to część zadania 11.17 (retencja), które jeszcze nie istnieje.
- Bez automatycznego wygaszania przy nowej wiadomości w SSE. Rozmowę z wygasłym zatwierdzeniem odblokowuje dowolna decyzja.
- Bez zadania w tle, które wygasza zatwierdzenia bez udziału człowieka, i bez metryki wieku najstarszego zatwierdzenia (opcja 3 z T23).
- Bez zmiany kolejności pozostałych kroków `decide` i bez zmian w HITL, narzędziu i workflow zwrotu.

## Implementation Approach

Jedna faza kodu z testami, potem dokumenty. Wygaśnięcie liczy jedna czysta funkcja z chwili przerwania, `now` z `Clock` i TTL. Używają jej `decide` i `GET`, więc oba miejsca mają tę samą definicję terminu. Wygasłe przerwanie przechodzi przez tę samą ścieżkę wznowienia co zwykła decyzja (lease, ponowne sprawdzenie, `ActiveRuns`, timeout), tylko z wymuszonym odrzuceniem.

## Critical Implementation Details

- **Kolejność w `decide`.** Wygaśnięcie sprawdzaj zaraz po znalezieniu przerwania (po `NO_PENDING_APPROVAL`), przed `canDecide` i `editableArgs`. Odrzucić może każdy z `support:agent`, więc wymuszone odrzucenie nie omija uprawnień. Dzięki temu osoba bez `refund:approve`, która wysyła `approve` dla wygasłego zatwierdzenia, dostaje `409 APPROVAL_EXPIRED` zamiast `403`. Pod lease sprawdzaj ponownie tylko istnienie przerwania, tak jak dziś.
- **Błąd biegu po wznowieniu z odrzuceniem wygasłego.** Wpis ma wtedy `outcome: "expired"` i `errorCode`, a odpowiedź to błąd biegu (np. `RUN_TIMEOUT`), nie `409 APPROVAL_EXPIRED`. Klient zobaczy przy kolejnym `GET`, czy przerwanie dalej czeka.
- **Sprawdzenie zapisu zwrotu po błędzie** dotyczy tylko `toolName === "request_refund"` z `args.ticketId` jako tekstem. Brak `toolCallId`, ticketu albo błąd odczytu ticketu → `failed`. Odczyt nie może zamienić pierwotnego błędu odpowiedzi.

## Phase 1: Wygaśnięcie i outcome po błędzie

### Overview

Env i kod błędu, chwila przerwania i `toolCallId` w odczycie czekających zatwierdzeń, wygaśnięcie w `decide`, termin w `GET`, poprawny `outcome` po błędzie biegu, testy.

### Changes Required:

#### 1. Konfiguracja i kod błędu

**File**: `src/config/env.ts`, `src/config/startup-summary.ts`, `.env.example`, `src/errors/app-error.ts`, `tests/unit/config/env.test.ts`

**Intent**: Termin ważności zatwierdzenia jest konfigurowalny, a wygaśnięcie ma własny kod 409.

**Contract**: `APPROVAL_TTL_HOURS: variable(int(1, 8760).default(168))`, w podsumowaniu startu obok `REFUND_*`. `AppErrorCode += "APPROVAL_EXPIRED"` ze statusem 409. Test env: domyślnie 168, 0 i 8761 odrzucone.

#### 2. Chwila przerwania, `toolCallId` i termin

**File**: `src/agents/support/approvals.ts`, `src/agents/support/approval-policy.ts` (albo nowy `src/agents/support/approval-ttl.ts`), `tests/unit/agents/approvals.test.ts`

**Intent**: Jedno źródło chwili przerwania i jedna definicja wygaśnięcia dla `decide` i `GET`.

**Contract**:
- `PendingApproval += toolCallId: string` (z `tool_call_id` wartości przerwania).
- Nowa `getPendingApprovalState(agent, config): Promise<{ approvals: PendingApproval[]; proposedAt: Date | null }>`, gdzie `proposedAt` to `snapshot.createdAt`. Używa jej tylko `decide`. `getPendingApprovals` zostaje bez zmian (używają jej `streamMessage` i testy: `tests/graph/support-agent.test.ts`, `tests/unit/agents/approvals.test.ts`, `tests/integration/refund-approval-postgres.test.ts`).
- `approvalExpiresAt(proposedAt: Date, ttlHours: number): Date` i `isApprovalExpired(proposedAt: Date | null, now: Date, ttlHours: number): boolean`. Brak `proposedAt` → nie wygasło. Granica: `now > expiresAt` wygasa, `now === expiresAt` jeszcze nie.
- `EXPIRED_REJECT_MESSAGE` = „Zatwierdzenie wygasło bez decyzji. Nie ponawiaj tego wywołania w tej turze. Powiedz pracownikowi, że sprawa wymaga ręcznej weryfikacji.”
- Testy: `toolCallId` w `toPendingApprovals`, `proposedAt` z `getPendingApprovalState`, granica wygaśnięcia (dokładnie 168 h nie wygasa, 168 h + 1 ms wygasa), `null` nie wygasa.

#### 3. Wygaśnięcie i outcome w `decide`

**File**: `src/api/conversations/approvals.service.ts`

**Intent**: Wygasłe przerwanie zamyka się odrzuceniem z audytem, a audyt po błędzie biegu mówi prawdę o zapisie zwrotu.

**Contract**:
- `DecisionOutcome += "expired"`.
- Przerwanie i `proposedAt` z `getPendingApprovalState`. Po znalezieniu przerwania: `isApprovalExpired(proposedAt, ports.clock.now(), env.APPROVAL_TTL_HOURS)` → dalej lease, ponowne sprawdzenie i wznowienie z `{ type: "reject", message: EXPIRED_REJECT_MESSAGE }`, wpis `approval.decided` z `outcome: "expired"` (bez `editedArgs`), potem `AppError("APPROVAL_EXPIRED", …)`. Kroki `canDecide` i `editableArgs` pomijane.
- W `catch` dla błędów innych niż `INVALID_DECISION`: `request_refund` i ticket ze zwrotem o `id === refundIdFor(threadId, resumed.toolCallId)` → `outcome: "applied"` z `errorCode`; w przeciwnym razie `failed` z `errorCode`. Dla wygasłego zostaje `expired` z `errorCode`.
- Komentarz nad `decide` i nad `DecisionOutcome` opisuje nowe wartości.

#### 4. Termin w `GET` rozmowy

**File**: `src/api/conversations/conversations.service.ts`, `src/api/conversations/dto.ts`

**Intent**: Osoba zatwierdzająca widzi termin, zanim wyśle decyzję.

**Contract**: `ConversationView.pendingApprovals: Array<PendingApproval & { ticketNow: TicketNow | null; expiresAt: string | null; expired: boolean }>`. `expiresAt` z `snapshot.createdAt` i `APPROVAL_TTL_HOURS` (ISO), `expired` przez `isApprovalExpired` z `ports.clock.now()`.

#### 5. Testy API

**File**: `tests/unit/api/approvals.test.ts`

**Intent**: Pełna ścieżka przez `startTestApp` z `fakeModel` i `FixedClock`.

**Contract**: Przypadki:
- decyzja `approve` z `refund:approve` po 169 h od `createdAt` → 409 `APPROVAL_EXPIRED`, brak zwrotu, jeden `approval.decided` z `outcome: "expired"` i `decision: "approve"`, `GET` bez czekających zatwierdzeń, `ToolMessage` z `EXPIRED_REJECT_MESSAGE`;
- `approve` bez `refund:approve` po 169 h → 409 `APPROVAL_EXPIRED` (nie 403);
- decyzja po 167 h → zwykła ścieżka (200, zwrot);
- `GET` przed i po terminie: `expiresAt` = `createdAt` + 168 h, `expired` odpowiednio `false` i `true`;
- **zmiana istniejącego testu** z linii 328: wznowienie kończy się błędem po zapisie zwrotu → oczekiwany `outcome: "applied"` z `errorCode` (było `failed`); nowy przypadek: błąd przed zapisem zwrotu → `failed` z `errorCode`. Wywołanie: `start({ tickets: wrapper })`, gdzie `findById` działa przy propozycji, a przy wznowieniu rzuca błąd (flaga w teście). Wynik: `failed` z `INTERNAL`, brak zwrotu, przerwanie nadal czeka. Timeout się nie nadaje (`RUN_TIMEOUT_MS` ma minimum 5000), a `reject` zużywa przerwanie.

### Success Criteria:

#### Automated Verification:

- Testy env, `approvals`, wygaśnięcia i API przechodzą: `npm test`
- Typy i lint: `npm run typecheck && npm run lint`
- Testy integracyjne bez regresji: `npm run test:integration`

#### Manual Verification:

- Z `APPROVAL_TTL_HOURS=1` i prawdziwym modelem: zwrot 250 zł czeka, `GET` pokazuje `expiresAt` za godzinę, a decyzja po terminie (albo z zegarem przestawionym w teście ręcznym) daje 409 `APPROVAL_EXPIRED` i odblokowuje rozmowę

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej przejdź dalej.

---

## Phase 2: Dokumenty

### Overview

Dokumentacja i decyzje zgodne z kodem.

### Changes Required:

#### 1. README i ADR

**File**: `README.md`, `docs/adr/0004-hitl-per-call.md`

**Intent**: Opis `APPROVAL_TTL_HOURS`, `409 APPROVAL_EXPIRED`, pól `expiresAt` i `expired` w `GET`, wartości `outcome` (`applied` także z `errorCode`, `invalid`, `failed`, `expired`). ADR 0004: wygaśnięcie zamiast „bez limitu”.

**Contract**: sekcja zwrotu z zatwierdzeniem w README (1.4) i sekcja konsekwencji w ADR 0004.

#### 2. Decyzje i ustalenia

**File**: `docs/TO-BE-DISCUSSED.md`, `docs/plan-implementacji/ustalenia.md`

**Intent**: T23 oznaczone jako zrealizowane w `approval-ttl`, z audytem przy usuwaniu rozmów nadal w zadaniu 11.17. Nowe ustalenie: `StateSnapshot.createdAt` przy przerwaniu HITL to czas checkpointu sprzed kroku `tools` (odpowiedź modelu), zapisany zegarem systemowym, nie przez `Clock`; nie zmieniają go `getState`, odrzucona edycja ani przerwane wznowienie.

**Contract**: wiersze T23 w tabeli podsumowania i w tabeli zmian w planie, sekcja **Wybór** w T23.

### Success Criteria:

#### Automated Verification:

- Lint przechodzi: `npm run lint`

#### Manual Verification:

- Nazwy env, kodów błędów i pól z README istnieją w kodzie

**Implementation Note**: Po fazie zatrzymaj się na ręczne potwierdzenie.

---

## Testing Strategy

### Unit Tests:

- Env: domyślna wartość i granice `APPROVAL_TTL_HOURS`.
- Wygaśnięcie: granica 168 h, brak `createdAt`.
- `toPendingApprovals`: `toolCallId`.
- API: wygasła decyzja (z rolą i bez), decyzja przed terminem, `GET` z `expiresAt` i `expired`, `applied` i `failed` po błędzie biegu.

### Integration Tests:

- Bez nowych. `npm run test:integration` pilnuje regresji, m.in. testu restartu z S-06.

### Manual Testing Steps:

1. `APPROVAL_TTL_HOURS=1`, start aplikacji z prawdziwym modelem.
2. Wiadomość ze zwrotem 250 zł → `approval_required`.
3. `GET` rozmowy → `expiresAt` za godzinę, `expired: false`.
4. Po terminie decyzja → 409 `APPROVAL_EXPIRED`, kolejna wiadomość działa.

## Performance Considerations

Sprawdzenie zapisu zwrotu po błędzie czyta jeden ticket i tylko na ścieżce błędu.

## Migration Notes

Bez migracji. Zatwierdzenia czekające dłużej niż 168 h w chwili wdrożenia wygasną przy pierwszej decyzji.

## References

- Decyzja: `docs/TO-BE-DISCUSSED.md` T23 (opcja 2)
- Uwaga `ai-review` z PR #22 (`approvals.service.ts:185`)
- Poprzednia zmiana: `context/archive/2026-12-06-refund-with-approval/plan.md`
- `src/api/conversations/approvals.service.ts`, `src/agents/support/approvals.ts`, `src/api/conversations/conversations.service.ts:172-198`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Wygaśnięcie i outcome po błędzie

#### Automated

- [x] 1.1 Testy env, `approvals`, wygaśnięcia i API przechodzą: `npm test` — 995296b
- [x] 1.2 Typy i lint: `npm run typecheck && npm run lint` — 995296b
- [x] 1.3 Testy integracyjne bez regresji: `npm run test:integration` — 995296b

#### Manual

- [x] 1.4 `APPROVAL_TTL_HOURS=1` z prawdziwym modelem: `expiresAt` w `GET`, 409 `APPROVAL_EXPIRED` po terminie, rozmowa odblokowana — ręcznie 2026-12-06, `reviews/manual-checks.md`

### Phase 2: Dokumenty

#### Automated

- [x] 2.1 Lint przechodzi: `npm run lint` — f94a33e

#### Manual

- [x] 2.2 Nazwy env, kodów błędów i pól z README istnieją w kodzie — ręcznie 2026-12-06, `reviews/manual-checks.md`
