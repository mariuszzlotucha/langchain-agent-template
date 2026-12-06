# Triage ticketu ze szkicem odpowiedzi albo eskalacją — Plan Brief

> Full plan: `context/changes/ticket-triage/plan.md`

## What & Why

Pracownik uruchamia triage ticketu i dostaje albo szkic odpowiedzi oparty na bazie wiedzy, z cytowaniami sprawdzonymi w kodzie, albo eskalację, w której osoba z rolą `support:lead` przydziela ticket. To wycinek S-07 roadmapy (etap 9) i pierwszy jawny graf LangGraph w projekcie: `StateSchema`, `Command`, `interrupt` i wznowienie.

## Starting Point

Jest agent rozmowy na `createAgent` z bazą wiedzy (S-05), checkpointer, `ThreadLease`, port `IdempotencyStore`, role `support:agent` i `support:lead`. Nie ma grafów, portów `AuditLog` i `Clock` ani interceptora idempotencji. Wszystkie trzy przychodziły dopiero z S-06.

## Desired End State

`POST /v1/tickets/:ticketId/triage` zwraca `auto_replied` ze szkicem i `sources`, `awaiting_input` z `interruptId` i powodem eskalacji, `skipped` dla ticketu zamkniętego albo `not_found`. `POST …/triage/resume` z rolą `support:lead` i `idempotency-key` kończy eskalację wynikiem `escalated` i wpisem `triage.escalated` w audycie. Regułę eskalacji ustawia `.env`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Zakres | 6.1, 7.6, 10.5, część triage z 10.7; bez time travel 6.2 | Dokładnie etap 9 i poprawki, które dotyczą tylko triage. |
| Audyt | Minimalny port `AuditLog` z adapterem w pamięci | Graf ma docelowy kontrakt teraz; S-06 dopisze adapter Postgres. |
| Idempotencja wznowienia | Pełne zadanie 7.3: `IdempotencyInterceptor` i sprzątanie kluczy | Wspólne rozwiązanie raz, użyte potem przez zwroty. |
| Współbieżność | `ThreadLease` na `triage:<tenant>:<ticket>`, `409 THREAD_BUSY` | Ten sam wzorzec co rozmowy, prosty test wyścigu. |
| Brak kontekstu z bazy wiedzy | Eskalacja, `reason: "no_relevant_context"` | Bez źródła nie ma szkicu. |
| Szkic bez poprawnego cytowania | Eskalacja, `reason: "unverified_citations"` | Ta sama zasada co wyżej. |
| Reguła eskalacji | Env: `TRIAGE_ESCALATE_CATEGORIES` (`refund`), `TRIAGE_ESCALATE_PRIORITIES` (`high,urgent`) | Zmiana reguły bez zmiany kodu; wartości domyślne jak w planie. |
| Cytowania szkicu | Structured output `{ draftReply, citedSourceIds }`, filtr w kodzie, `sources` w wyniku | Pracownik widzi, na czym opiera się szkic, tak jak w S-05. |
| Ticket `closed`/`resolved` | Nowy `outcome: "skipped"`, bez modelu | Widoczne w wyniku, bez kosztu modelu. |

## Scope

**In scope:**
- Porty `Clock` i `AuditLog` (w pamięci), `threadIds.triage`, typy domeny triage, dwie zmienne env.
- Graf `ticket-triage` z czterema węzłami, resetem pól jednego biegu i `buildTriageRunConfig`.
- `IdempotencyInterceptor`, `purgeExpired`, migracja `003_idempotency_created_at`.
- `TicketsModule` z dwoma endpointami, testy API z wyścigiem, README.

**Out of scope:**
- Time travel (6.2), audyt w Postgresie (10.2), limit żądań (10.4), rejestr promptów (11.5), evale.
- Zmiana statusu ticketu i zapis `assignee` w repozytorium; wysłanie szkicu klientowi; SSE; Studio.

## Architecture / Approach

```
POST /triage ─► TriageService (rola, lease, timeout) ─► triageGraph.invoke
  load_ticket ─┬─ not_found / skipped ─► END
               └─► classify ─► routeAfterClassify(env)
                      ├─► draft_reply ─┬─ szkic z cytowaniami ─► END (auto_replied)
                      │                └─ brak kontekstu / złe cytowania ─► escalate
                      └─► escalate ─► interrupt ⏸ ─► (resume: support:lead) ─► audyt ─► END (escalated)
```

Graf i porty są w rdzeniu (`src/graphs/`, `src/ports/`), API tylko w `src/api/tickets/`. Checkpointer z rdzenia trzyma stan przerwania między żądaniami.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Porty, wątek, konfiguracja | `Clock`, `AuditLog`, `threadIds.triage`, env reguły | Parsowanie list w env przy Zod 4 |
| 2. Graf triage | Cztery węzły, cytowania, `interrupt`, reset pól, `Core.triageGraph` | Efekty przed `interrupt` powtarzają się przy wznowieniu |
| 3. Interceptor idempotencji | Zadanie 7.3 i sprzątanie kluczy | Hash body musi być stabilny |
| 4. Endpointy triage | Dwie trasy, role, lease, testy API | Wyścig dwóch triage i powtórzone wznowienie |

**Prerequisites:** S-05 zrobione; Docker dla `npm run test:integration`; do sprawdzenia ręcznego klucz modelu i zaindeksowana baza wiedzy.
**Estimated effort:** ~2–3 sesje, 4 fazy, jeden przebieg `/goal`.

## Open Risks & Assumptions

- Do S-06 audyt eskalacji ginie przy restarcie (adapter w pamięci także przy `PERSISTENCE=postgres`).
- `fakeModel().structuredResponse` zwraca jedną stałą wartość i ignoruje `includeRaw` (sprawdzone w przeglądzie): stąd osobny model dla klasyfikacji i szkicu, a koszt z callbacku `handleLLMEnd`.
- Reguła z env pozwala wyłączyć eskalację zwrotów (lista bez `refund`); to świadome, bo zwroty i tak wymagają zgody w S-06.

## Success Criteria (Summary)

- Ticket ze zwykłym pytaniem daje szkic z cytowaniem, a ticket o zwrot daje eskalację, którą lead kończy przydziałem.
- Ponowne wznowienie nie powtarza efektu, a dwa równoczesne triage nie psują stanu.
- Zielona bramka z testami integracyjnymi i wynik `curl` zapisany w planie.
