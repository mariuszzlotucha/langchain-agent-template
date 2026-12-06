<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Wygasanie czekającego zatwierdzenia i outcome po błędzie biegu

- **Plan**: context/changes/approval-ttl/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-06
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

Kryteria automatyczne: `npm test` (874/874), `npm run typecheck`, `npm run lint`, `npm run test:integration` (81/81): PASS. Wiersze Manual 1.4 i 2.2 czekają na człowieka (nie są odhaczone).

Zmiana poza listą plików planu: `tests/unit/errors/app-error.test.ts` (wymagana przez typecheck, bo tabela `HTTP_STATUS` jest typu `Record<AppErrorCode, number>`). Dodatek `proposedAtOf` w `src/agents/support/approvals.ts` jest nieszkodliwy i używany w obu miejscach. `src/config/startup-summary.ts` bez zmian, bo iteruje po `envSchema.shape`.

## Findings

### F1 — Ścieżka wygasła całkiem pomija `canDecide`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/approvals.service.ts:158
- **Detail**: Warunek `!expired && !canDecide(identity, approval.toolName, body.type)` pomija politykę dla wygasłego przerwania. Komentarz nad `decide` mówi, że wymuszone odrzucenie nie omija żadnego uprawnienia, bo odrzucić może każdy `support:agent`. To prawda tylko, dopóki każde narzędzie z HITL jest w `APPROVAL_POLICY` i ma `reject` w `allowedDecisions`. Dla nieznanego narzędzia `canDecide` zwraca `false` (`approval-policy.ts:42`), a ścieżka wygasła wznowiłaby bieg z odrzuceniem. Dziś bez skutku: w `interruptOn` jest tylko `request_refund`.
- **Fix**: `if (!canDecide(identity, approval.toolName, expired ? "reject" : body.type))`. Niezmiennik z komentarza pilnuje wtedy kod, a nie konwencja.
- **Decision**: FIXED — `canDecide` z `"reject"` dla wygasłego; komentarz `decide` i ADR 0004 poprawione

### F2 — Brak testów kilku ścieżek wygaśnięcia i outcome

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: tests/unit/api/approvals.test.ts
- **Detail**: Plan opisuje te zachowania w Critical Implementation Details i Desired End State, a kod je ma, ale żaden test ich nie pilnuje: (a) wygasła decyzja, której wznowienie kończy się błędem → wpis `expired` z `errorCode`, odpowiedź z błędem biegu (`approvals.service.ts:244-250`); (b) wygasły `edit` ze zmienionymi polami spoza `editableArgs` → `409 APPROVAL_EXPIRED`, nie `INVALID_DECISION`, bez `editedArgs`; (c) wygasły `reject` z własnym `message` → `ToolMessage` z `EXPIRED_REJECT_MESSAGE`; (d) błąd wznowienia, odczyt ticketu działa, zwrotu brak → `failed` (dziś `failed` pokrywa tylko ścieżka błędu odczytu); (e) nowa wiadomość po wygasłej decyzji działa.
- **Fix**: Dopisać pięć przypadków w `tests/unit/api/approvals.test.ts` według wzoru istniejących testów wygaśnięcia (`FixedClock` zakotwiczony w `createdAt`).
  - Strength: Zamyka ścieżki, które plan nazywa, a break-check ich nie dotknął; (b) pilnuje kolejności kroków `decide`.
  - Tradeoff: Ok. 100 linii testów; (a) wymaga wrappera magazynu albo modelu, który rzuca przy wznowieniu.
  - Confidence: HIGH — istniejące testy mają gotowe wzorce (`start({ tickets: wrapper })`).
  - Blind spot: Nie sprawdzono, jak najprościej wymusić błąd wznowienia przy wygasłym odrzuceniu (narzędzie nie jest wtedy wołane, więc wrapper `findById` nie wystarczy).
- **Decision**: FIXED — 5 nowych testów (a–e) w `tests/unit/api/approvals.test.ts`; break-check: (b), (c), (d) czerwone na zepsutym kodzie

### F3 — Nieaktualny JSDoc `getPendingApprovals` i duplikat odczytu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/agents/support/approvals.ts:59
- **Detail**: Komentarz nazywa `getPendingApprovals` jedynym źródłem dla `GET`, endpointu decyzji i `APPROVAL_PENDING`. `decide` czyta teraz przez `getPendingApprovalState`, a `GET` czyta snapshot sam. Obie funkcje powtarzają ten sam odczyt.
- **Fix**: `getPendingApprovals` deleguje do `(await getPendingApprovalState(agent, config)).approvals`, komentarz opisuje obecny podział.
- **Decision**: FIXED — `getPendingApprovals` deleguje do `getPendingApprovalState`, JSDoc poprawiony

### F4 — README: „przed rolami” zamiast „przed polityką”

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: README.md:307
- **Detail**: README mówi, że wygaśnięcie sprawdza `decide` „przed rolami i edycją”. `assertRole(support:agent)` dalej działa pierwsze; wygaśnięcie wyprzedza tylko `canDecide` (`APPROVAL_POLICY`) i `editableArgs`. ADR 0004 ma to poprawnie.
- **Fix**: „przed polityką zatwierdzeń (`APPROVAL_POLICY`) i sprawdzeniem edycji”.
- **Decision**: FIXED — README: „przed polityką zatwierdzeń (`APPROVAL_POLICY`) i sprawdzeniem edycji”

### F5 — Sprawdzenie zwrotu po błędzie: fałszywy `failed` i odczyt bez limitu czasu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/approvals.service.ts:293-314
- **Detail**: Gdy odczyt ticketu w `refundRecorded` się nie uda, wpis dostaje `failed`, choć zwrot mógł się zapisać (obok jest wtedy prawdziwe `refund.executed`). Odczyt nie ma też sygnału ani limitu czasu i biegnie pod lease, także po `RUN_TIMEOUT`; zawieszony magazyn opóźnia odpowiedź i może przeciągnąć lease poza `LEASE_MARGIN_MS`. Plan świadomie wybrał `failed` przy błędzie odczytu.
- **Fix A ⭐ Recommended**: Zostawić zachowanie, opisać w komentarzu `refundRecorded` oba ograniczenia.
  - Strength: Zgodne z planem („Brak … albo błąd odczytu ticketu → `failed`”), zero ryzyka.
  - Tradeoff: Audyt może rzadko mówić `failed` przy zapisanym zwrocie.
  - Confidence: HIGH — ścieżka tylko przy błędzie biegu i awarii magazynu jednocześnie.
  - Blind spot: Nie sprawdzono realnych czasów odczytu w Postgresie przy przeciążeniu.
- **Fix B**: Ograniczyć odczyt `Promise.race` z krótkim timerem i oznaczać wynik (`refundCheck: "unavailable"`).
  - Strength: Audyt odróżnia „brak zwrotu” od „nie wiadomo”; lease nie wisi.
  - Tradeoff: Nowe pole audytu i nowa stała; wychodzi poza plan.
  - Confidence: MED — wymaga decyzji o kształcie audytu.
  - Blind spot: Wpływ na konsumentów audytu.
- **Decision**: FIXED via Fix A — ograniczenia opisane w komentarzu `refundRecorded`

### F6 — `awaiting_approval` po decyzji bez `expiresAt` i `expired`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Pattern Consistency
- **Location**: src/api/conversations/approvals.service.ts:236
- **Detail**: `GET` zwraca przy czekającym zatwierdzeniu `expiresAt` i `expired`, a odpowiedź `awaiting_approval` z decyzji (i SSE) zwraca `PendingApproval` bez nich. Klient widzi dwa kształty. Plan to przewidział (chwila przerwania nie jest polem `PendingApproval`, bo strumień nie ma snapshotu), ale README tego nie mówi.
- **Fix**: Jedno zdanie w README 1.4: termin ważności podaje tylko `GET` rozmowy.
- **Decision**: FIXED — README: termin ważności tylko w `GET`

### F7 — Audyt `expired` zapisuje `decision` z żądania, nie faktyczne odrzucenie

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/approvals.service.ts:336
- **Detail**: Zgodne z planem i README („`decision` z żądania”): wpis `decision: "approve"`, `outcome: "expired"`, choć bieg dostał `reject`. Kto filtruje audyt po `decision`, musi patrzeć też na `outcome`. Ustalenie 85 opisuje już mieszanie zegara LangGraph i `Clock`, więc tego nie zgłaszam osobno.
- **Fix**: Bez zmiany; ewentualnie dopisać w README, że przy `expired` faktyczną decyzją jest odrzucenie.
- **Decision**: FIXED — notka w README przy `"expired"`
