# Zwrot z zatwierdzeniem, dokładnie raz, z trwałym audytem — Plan Brief

> Full plan: `context/changes/refund-with-approval/plan.md`

## What & Why

Agent rozmowy dostaje narzędzie `request_refund`. Zwrot powyżej limitu albo bez polecenia pracownika czeka na decyzję człowieka. Zwrot wykonuje się dokładnie raz, także przy ponowieniach, równoległych rozmowach i restarcie. Każda decyzja i każdy skutek trafia do audytu w Postgresie. To jedyna nieodwracalna akcja w projekcie. Wszystkie oceny z `docs/oceny/` wskazały, że nie może działać bez tożsamości, audytu i idempotencji (S-06, MS-08).

## Starting Point

W kodzie nie ma niczego ze zwrotów: brak narzędzia, workflow, HITL, endpointu decyzji i audytu w Postgresie. Tickety istnieją tylko jako seed w pamięci. Gotowe są wzorce z triage (przerwanie, `resume`, lease, `IdempotencyInterceptor`, audyt w pamięci), env `REFUND_*`, mapowanie przerwania na SSE `approval_required` i role `support:agent`/`refund:approve`.

## Desired End State

Pracownik prosi o zwrot. Do 100 zł z kwotą i ticketem w swojej wiadomości zwrot wykonuje się od razu. Powyżej limitu dostaje `approval_required`, a `GET` rozmowy pokazuje pakiet decyzji (kwota, stan ticketu wtedy i teraz, powód od modelu, źródło polecenia). Osoba z `refund:approve` zatwierdza albo zmienia kwotę, a każdy z `support:agent` może odrzucić. Ponowne kliknięcie, drugi klucz idempotencji, dwie rozmowy na jednym tickecie i restart nie dają drugiego zwrotu. Tabela `audit_events` ma `approval.decided` i `refund.executed`/`refund.rejected`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Kto zatwierdza | `refund:approve` zatwierdza i edytuje, `support:agent` widzi i odrzuca | ADR 0004 i `canDecide`: pracownik bez dodatkowej roli nie zatwierdza sam swojej prośby |
| Zakres | Pełny zakres S-06 z roadmapy (10.2, 10.3, 7.3, 11.15 część, 11.22 redakcja, 11.24, 11.25, 11.26 część) | Zamyka okno, w którym zwrot działał bez tożsamości, audytu i idempotencji |
| Zapis zwrotów | Tabele `tickets` i `ticket_refunds` w Postgresie, `recordRefund` z `SELECT … FOR UPDATE` | „Dokładnie raz” przeżywa restart i działa przy wielu instancjach |
| Odpowiedź decyzji | JSON z `Idempotency-Key` | Powtórzenie zwraca to samo body, wzorzec jak w triage |
| Decyzje | approve, edit, reject | Edycja obniża kwotę bez nowej tury modelu |
| Zakres edycji | Tylko `amountMinor` i `reason`, inny `ticketId` → 422 | Zatwierdzenie dotyczy ticketu z propozycji i z pakietu decyzji |
| Wiadomość przy czekającym zatwierdzeniu | `409 APPROVAL_PENDING` | Brak wiszącego wywołania i jedna deterministyczna ścieżka |
| Nieaktualne zatwierdzenie (T24) | Bez unieważniania, reguły przy zapisie i `ticketNow` | Rekomendacja T24, bez tabeli snapshotów |
| Odpowiedź bez wyniku `get_ticket` (T26) | Ostrzeżenie `ANSWER_WITHOUT_TOOL_RESULT` i `needsHuman` | Bramka T26 „przed S-06” |
| Seed ticketów | Osobny `npm run db:seed` | Migracje bez danych demo, produkcja ich nie dostaje |
| Zdarzenia audytu | `approval.decided` oraz `refund.executed`/`refund.rejected` | Każda decyzja człowieka i każdy skutek są śledzone |
| `/v1/chat` | Bez `request_refund` | Agent bez checkpointera nie może czekać na zatwierdzenie |

## Scope

**In scope:**
- reguły zwrotu w domenie, `recordRefund` z regułami w chwili zapisu, `PgTicketRepository`, `db:seed`;
- `PgAuditLog` z `details` w JSON i idempotentną eskalacją triage;
- workflow zwrotu w Functional API z replay, narzędzie `request_refund` z rolą, redakcją i poleceniem pracownika;
- HITL `per_call` w `conversationAgent`, pakiet decyzji, limit jednego zwrotu na bieg, ostrzeżenia w `finalizeSupportAnswer`, fixture'y zgodności, ADR 0004;
- `POST …/approvals/:interruptId`, `GET` rozmowy z `ticketNow`, `409 APPROVAL_PENDING`, testy RF2, RF19, RF20 i restartu.

**Out of scope:** `DELETE` rozmowy, unieważnianie zatwierdzeń (T24), zatwierdzanie przez kogoś innego niż właściciel rozmowy, MCP i niezaufane narzędzia, `AGENTS.md` i reszta 11.22, eval `refund_claim_consistent`, wpis `refund.proposed`, strumieniowanie po decyzji, prawdziwe płatności.

## Architecture / Approach

Warstwy od dołu: domena (`evaluateRefund`, `requiresHumanApproval`) → port `recordRefund` (sekcja krytyczna, najpierw replay po `refundId`, potem reguły) → workflow `refund_workflow` (`load_ticket`, `execute_refund`, `audit_refund`) → narzędzie `request_refund` (rola, sygnał, redakcja, `approvedBy` z `refundNeedsApproval`) → `humanInTheLoopMiddleware` z tym samym predykatem w `when` i fabryką opisu → `ApprovalsService.decide` (przerwanie, `canDecide`, zakres edycji, lease, ponowne sprawdzenie pod lease, `Command({ resume })`, audyt w `finally`). Idempotencja działa na trzech poziomach: `Idempotency-Key`, przerwanie sprawdzone pod lease i `refundId = toolCallId`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Domena i trwałe zwroty | `recordRefund`, `PgTicketRepository`, migracja `004`, `db:seed`, RF20 w repozytorium | Istniejące testy integracyjne muszą same wstawiać tickety |
| 2. Trwały audyt | `PgAuditLog`, migracja `005`, `details` w JSON | Zmiana typu `details` dotyka triage |
| 3. Workflow i narzędzie | Replay, RF19, RF20, rola, redakcja, polecenie pracownika | Kolejność replay przed regułami |
| 4. HITL w agencie | Przerwanie, pakiet decyzji, limit, ostrzeżenia, ADR 0004 | Typy konfiguracji HITL pod `exactOptionalPropertyTypes` |
| 5. API decyzji | Endpoint decyzji, `GET`, 409, RF2, test restartu | Wyścig dwóch zatwierdzeń: wymagane ponowne sprawdzenie pod lease |
| 6. Dokumenty | README, roadmapa, T24/T26, ustalenia | — |

**Prerequisites:** S-04 i S-09 zrobione (rozmowa z pamięcią, uwierzytelnianie); Docker dla `npm run test:integration`; gałąź `refund-with-approval`.
**Estimated effort:** ~4–6 sesji w 6 fazach; fazy 3–5 są największe.

## Open Risks & Assumptions

- Kształty `per_call` sprawdzone w przeglądzie planu: pole edycji `edited_action`, przerwanie `{ type: "tool_approval", … }` (wymaga zmiany parsera SSE), brak znacznika decyzji w narzędziu (`approvedBy` z oryginalnych argumentów). Rzutowanie konfiguracji HITL pod `exactOptionalPropertyTypes` sprawdzić przy implementacji.
- Gdy zapis `approval.decided` się nie uda po wykonanym zwrocie, klient dostaje błąd. Ponowienie daje `NO_PENDING_APPROVAL`. Zwrot ma wtedy `refund.executed` z `approvedBy: "human"`, ale brak wpisu decyzji.
- Stare zatwierdzenie może wykonać zwrot po zmianie ticketu w granicach reguł (T24, opcja 1, świadomie).
- Rozpoznanie polecenia pracownika opiera się na parsowaniu kwot w tekście. Nietypowy zapis kwoty wymusi zatwierdzenie, ale nie wykona zwrotu bez zgody.

## Success Criteria (Summary)

- Zwrot powyżej limitu nigdy nie wykonuje się bez decyzji osoby z `refund:approve`, a odrzucenie kończy się odpowiedzią o ręcznej weryfikacji.
- Żadna kombinacja powtórzeń, równoległych żądań i restartu nie daje drugiego zwrotu (testy RF2, RF19, RF20 i test restartu są zielone).
- Każda decyzja i każdy skutek są w `audit_events` z kwotą, decyzją i zredagowanym powodem.
