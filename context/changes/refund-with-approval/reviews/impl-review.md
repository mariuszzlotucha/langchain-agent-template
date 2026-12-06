<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Zwrot z zatwierdzeniem, dokładnie raz, z trwałym audytem

- **Plan**: context/changes/refund-with-approval/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success Criteria: wszystkie wiersze Automated przechodzą (`typecheck`, `lint`, unit 833/833, integration 77/77). Wiersze Manual 1.4, 2.4, 5.4, 5.5 i 6.2 czekają na człowieka. Żaden nie jest zaznaczony bez dowodu.

Zgodność z planem: wszystkie „Critical Implementation Details” i granice „What We're NOT Doing” są zachowane. Pliki spoza list planu (`src/graphs/ticket-triage/schemas.ts`, `src/api/tickets/triage.service.ts`, `src/agents/support/stream.ts`, testy z fałszywymi repozytoriami) mają uzasadnienie i są opisane w ustaleniach 80 i 82.

## Findings

### F1 — Wykonany zwrot raportowany jako niewykonany, gdy audyt trwale zawodzi

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: src/workflows/refund.workflow.ts:74-99
- **Detail**: `executed()` czeka na `audit_refund` już po zatwierdzeniu `recordRefund`. Gdy zapis audytu zawiedzie po 3 próbach, narzędzie rzuca wyjątek. `toolErrorSanitizerMiddleware` zamienia go w `TOOL_ERROR` ze `status: "error"`, a `finalizeSupportAnswer` odpowiada `TOOL_LIMIT_ANSWER_TEXT` („Ta operacja nie została wykonana…”). Pieniądze jednak wyszły, a w audycie nie ma `refund.executed`. Ponowna prośba w następnej turze ma nowy `toolCallId`, więc zapisze drugi zwrot. Ogranicza go tylko `EXCEEDS_REMAINING`. Test `FlakyAuditLog` sprawdza tylko jeden przejściowy błąd.
- **Fix A ⭐ Recommended**: Zapisz `refund.executed` w tej samej transakcji co INSERT do `ticket_refunds` (audyt jako część `recordRefund` albo port transakcyjny).
  - Strength: zwrot i jego audyt powstają razem albo wcale, czyli „dokładnie raz” obejmuje też audyt.
  - Tradeoff: `TicketRepository` zaczyna znać audyt albo potrzebuje wspólnej transakcji, więc zmienia się kształt portu i obu adapterów.
  - Confidence: MED — wzorzec jest znany, ale dotyka kontraktu z fazy 1.
  - Blind spot: replay (`alreadyRecorded`) dziś dopisuje `refund.executed` z `replay: true`, więc trzeba ustalić, gdzie powstaje ten wpis.
- **Fix B**: Złap błąd audytu po commicie, zaloguj go na poziomie `error` i nadal zwróć `REFUND_EXECUTED`. Dodaj test z audytem, który zawsze zawodzi.
  - Strength: mała zmiana w jednym pliku, a pracownik i model widzą prawdę o zwrocie.
  - Tradeoff: zwrot może zostać bez wpisu w `audit_events`, a lukę widać tylko w logu.
  - Confidence: HIGH — zmiana jest lokalna i łatwa do przetestowania.
  - Blind spot: brak mechanizmu, który później uzupełni brakujący wpis.
- **Decision**: FIXED (Fix A): refund.executed w transakcji recordRefund; replay audytowany osobno z ponowieniem

### F2 — Surowe argumenty edycji bez limitu trafiają do trwałego audytu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/dto.ts:25, src/api/conversations/approvals.service.ts:67-71, 114-121
- **Detail**: `edit.args` to `z.record(z.string(), z.unknown())` bez listy kluczy i bez limitu rozmiaru (działa tylko limit body 64 kB). Edycja klucza spoza `editableArgs` zapisuje `approval.decided` z `outcome: "invalid"` jeszcze przed lease, a `editedArgs` zawiera cały połączony obiekt. `auditArgs` redaguje tylko `reason` i tylko wtedy, gdy jest tekstem. Każdy inny klucz z danymi osobowymi zostaje w `audit_events` na zawsze, a zapytania można powtarzać bez limitu.
- **Fix**: W DTO waliduj `edit.args` jako ścisły obiekt (`amountMinor: z.number().int().positive()`, `reason: z.string().max(300)`, oba opcjonalne, `.strict()`). Zmiana niedozwolonego klucza da wtedy 400 przed audytem. W audycie zapisuj tylko nazwy odrzuconych kluczy.
  - Strength: zamyka wyciek danych osobowych i rozrost tabeli w jednym miejscu, na granicy API.
  - Tradeoff: edycja `ticketId` daje 400 zamiast 422 `INVALID_DECISION`, chyba że DTO dopuści `ticketId` i zostawi sprawdzenie w serwisie. Testy 422 trzeba do tego dopasować.
  - Confidence: HIGH — schemat narzędzia już definiuje te pola.
  - Blind spot: README opisuje 422 przy edycji `ticketId`.
- **Decision**: FIXED: ścisły schemat edit.args, w audycie invalid tylko rejectedArgs

### F3 — `refundId = toolCallId` nie zależy od wątku, a replay nie porównuje kwoty

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/tools/request-refund.tool.ts:87, src/workflows/refund.workflow.ts:165, src/adapters/pg-ticket-repository.ts:64-66
- **Detail**: Identyfikator wywołania nadaje dostawca modelu (OpenRouter). Niektóre modele zwracają identyfikatory, które się powtarzają (np. `call_0`). Powtórzony identyfikator na tym samym tickecie, także z innej rozmowy, jest traktowany jak replay. Narzędzie zwraca wtedy `REFUND_EXECUTED` z liczbami starego zwrotu, choć nic nie zapisało. Ani workflow, ani `recordRefund` nie porównują zapisanej kwoty z żądaną.
- **Fix**: Wyprowadź `refundId` z identyfikatora wątku i `toolCallId` (np. HMAC albo hash obu). Gdy przy replayu zapisana `amountMinor` różni się od żądanej, odrzuć zwrot z osobnym powodem.
  - Strength: identyfikator zwrotu jest unikalny niezależnie od dostawcy, a niezgodny replay nie udaje sukcesu.
  - Tradeoff: zmienia się format `refundId` w danych, a testy sprawdzające `id === "call_test"` trzeba dopasować.
  - Confidence: MED — wątek jest dostępny w `runtime.configurable.thread_id`, ale tego nie sprawdzono w narzędziu.
  - Blind spot: nie sprawdzono, które modele z OpenRouter faktycznie powtarzają identyfikatory.
- **Decision**: FIXED: refundId = refundIdFor(thread_id, toolCallId), REFUND_ID_CONFLICT

### F4 — `approval.decided` z `outcome: "applied"` przy błędzie biegu

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/api/conversations/approvals.service.ts:142-196, 249
- **Detail**: Gdy wznowienie rzuci `RUN_TIMEOUT`, `RUN_ABORTED` albo błąd modelu, audyt zapisuje `outcome: "applied"` i dodatkowe pole `errorCode`, którego nie ma w planie. Plan zna tylko `applied` i `invalid`. W efekcie `applied` może opisywać decyzję, której narzędzie nie wykonało.
- **Fix**: Dodaj `outcome: "failed"` z `errorCode` dla błędów innych niż `INVALID_DECISION` i opisz to w README oraz ADR 0004.
- **Decision**: FIXED: outcome failed z errorCode

### F5 — API zwraca niezredagowany `args.reason`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/conversations.service.ts:180-193, src/api/conversations/approvals.service.ts:182
- **Detail**: `GET` rozmowy i odpowiedź `awaiting_approval` zwracają `PendingApproval.args` bez zmian. Gdzie indziej kod traktuje ten tekst jako wrażliwy: SSE pomija `args`, opis i audyt redagują powód, a komentarz w `approvals.ts` mówi, że argumenty nie są pokazywane bez reguł redakcji.
- **Fix**: Przy budowaniu widoków API przepuść `args.reason` przez `redactText`.
- **Decision**: FIXED: redactApprovalForView w GET i awaiting_approval

### F6 — Wywołanie workflow bez `tags` i `metadata` z CODE_REVIEW

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/tools/request-refund.tool.ts:83-94
- **Detail**: `refundWorkflow.invoke(…, { callbacks, runName })` nie przekazuje `tags` ani `metadata` (`tenantId`, `userIdHash`, `requestId`), których wymaga sekcja CODE_REVIEW „Wywołania agentów, grafów i workflow”. Wzorzec jest w `src/agents/support/run-config.ts:36-38`. Brak `signal` może być celowy, żeby nie przerwać zapisu w połowie, ale nikt tego nie opisał.
- **Fix**: Dodaj `tags` i `metadata` z kontekstu narzędzia i komentarz o celowym braku `signal`.
- **Decision**: FIXED: tags i metadata, komentarz o braku signal

### F7 — `TOOL_CALL_LIMIT` przy każdym błędzie narzędzia

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/agents/support/finalize.ts:149-155
- **Detail**: `endedOnToolError` reaguje na każdy `ToolMessage` ze `status: "error"`, nie tylko na blokadę limitu. Błąd `get_ticket` po sanitizacji też daje ostrzeżenie `TOOL_CALL_LIMIT`. To dosłowna reguła z planu, ale nazwa ostrzeżenia myli.
- **Fix**: Zawęź regułę do wiadomości z węzła limitu albo zmień nazwę ostrzeżenia (decyzja w planie).
- **Decision**: FIXED: TOOL_CALL_LIMIT tylko przy limicie, nowe TOOL_ERROR

### F8 — `REFUND_MAX_AMOUNT_MINOR` bez górnej granicy wobec kolumn `integer`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/config/env.ts:129, src/memory/migrations.ts (004)
- **Detail**: Wartość powyżej 2147483647 przechodzi przez `evaluateRefund`, a INSERT kończy się błędem przepełnienia w Postgresie zamiast odrzucenia w domenie.
- **Fix**: Ogranicz schemat env do `2_147_483_647`.
- **Decision**: FIXED: limit PG_INT_MAX w env

### F9 — `findById` w Postgresie to dwa odczyty poza transakcją

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/adapters/pg-ticket-repository.ts:37-44
- **Detail**: Ticket i jego zwroty są czytane dwoma zapytaniami do puli. Równoległy `recordRefund` może się zatwierdzić między nimi, więc `load_ticket`, opis i `ticketNow` mogą pokazać nieaktualną pozostałą kwotę. Dziś to nieszkodliwe, bo o zapisie decyduje `recordRefund` pod `FOR UPDATE`.
- **Fix**: Czytaj ticket i zwroty jednym zapytaniem (`json_agg`).
- **Decision**: FIXED: findById jednym zapytaniem z json_agg
