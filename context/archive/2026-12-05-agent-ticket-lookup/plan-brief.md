# Agent odpowiada z narzędzia (S-02) — Plan Brief

> Full plan: `context/changes/agent-ticket-lookup/plan.md`

## What & Why

Pracownik pyta „Jaki jest status T-1001?” przez `POST /v1/chat` i dostaje odpowiedź agenta opartą na wyniku narzędzia `get_ticket`. To pierwszy moment, w którym Nest, wymienny model i `createAgent` działają razem (north star roadmapy, MS-04). Limity biegu są od pierwszego narzędzia, żeby przekroczenie limitu nie blokowało rozmowy na stałe (ustalenia 30–31).

## Starting Point

`/v1/chat` z S-01 woła sam model przez `replyOnce` i loguje koszt. Katalogi domeny, portów, adapterów, narzędzi i middleware są puste; kontrakty czekają w etapach 2, 5 i 11 planu implementacji.

## Desired End State

`/v1/chat` zwraca `{ reply, needsHuman }` od agenta, który czyta tickety tenanta demo z pamięci. Log `chat reply` ma sumę kosztu wszystkich wywołań modelu i ich liczbę. Przekroczony limit daje `422 RUN_LIMIT_EXCEEDED`, a test z `MemorySaver` dowodzi, że następny bieg w tej samej rozmowie działa.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Kontekst narzędzia przed S-09 | `DEMO_TENANT_ID` w env i stały `userIdHash` | `ToolContextSchema` ma od razu docelowy kształt, a S-09 podmienia tylko źródło kontekstu. |
| Prompt systemowy | Statyczny, uproszczony | Opisuje tylko istniejące narzędzia; baza wiedzy i preferencje przychodzą w S-05 i ze store. |
| Model agenta | `models.agent` bez ponowień | Docelowe okablowanie; `modelRetryMiddleware` dokłada S-10. |
| „Ta sama rozmowa” | Tylko test z `MemorySaver` | Zgodne z etapem 4 i 11.1, nie ciągnie S-03/S-04. |
| Odpowiedź HTTP | `{ reply, needsHuman }` | Zgodne wstecz z S-01, klient widzi eskalację. |
| Zakres domeny | Odczyt ticketu | Tyle, ile potrzebuje `get_ticket`; polityka zwrotów w S-06. |
| Limity | `RunLimitReset` → limit modelu (`"error"`) → limit narzędzi (`"continue"`) | Zadanie 11.1 nadpisuje 5.3. |
| Koszt biegu | Suma po wszystkich `AIMessage` tury | Agent woła model kilka razy; `costUsd: null`, gdy brakuje użycia. |

## Scope

**In scope:**
- `Ticket`, `TicketRepository`, `InMemoryTicketRepository`, `seedTickets` (T-1001..T-1003).
- `ToolContextSchema`, `get_ticket`, `runToolViaAgent` w testach.
- `RunLimitReset`, `SUPPORT_LIMITS`, stos 3 middleware, `SupportAnswerSchema`, `finalizeSupportAnswer` bez cytowań.
- `createSupportAgent`, `askSupportAgent` zamiast `replyOnce`, `ModelCallLimitMiddlewareError` w `toAppError`.

**Out of scope:**
- Tożsamość (S-09), pamięć rozmowy i SSE (S-03, S-04), cytowania (S-05), zwroty (S-06), LangSmith (S-08), retry, fallback i PII (S-10).

## Architecture / Approach

`ChatService` → `askSupportAgent` (rdzeń) → `core.supportAgent` (`createAgent` z `models.agent`, `get_ticket`, stosem limitów, `toolStrategy(SupportAnswerSchema)`) → `finalizeSupportAnswer`. Narzędzie czyta `TicketRepository` z kontekstem `{ tenantId, userIdHash }`. Nest tylko woła rdzeń (ADR 0001, 0002).

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Domena ticketów i `get_ticket` | Narzędzie z izolacją tenanta, test przez prawdziwego agenta | `runToolViaAgent` wymaga dokładnego API `createAgent` i `fakeModel` |
| 2. Agent, limity i odpowiedź końcowa | `createSupportAgent`, [RF11] z `MemorySaver`, mapowanie limitu modelu | `RECURSION_LIMIT=25` może przerwać bieg przed `modelRunLimit: 8` |
| 3. Endpoint woła agenta | `/v1/chat` z agentem, suma kosztu, przeniesione testy S-01 | Zmiana trzech istniejących plików testów |

**Prerequisites:** S-01 zmergowany (jest). Klucz dostawcy tylko do ręcznego `curl`.
**Estimated effort:** ~1 sesja `/goal`, 3 fazy.

## Open Risks & Assumptions

- Agent bez ponowień do S-10: chwilowy 429/5xx daje 503.
- Limit narzędzi z `"continue"` może skończyć bieg tekstem zapasowym (ustalenie 50, naprawa w 11.24, S-06).
- `subject` ticketu to tekst klienta w kontekście modelu (T3); prompt mówi, że to dane, nie polecenia.
- Model używany ręcznie musi obsługiwać wywołania narzędzi.

## Success Criteria (Summary)

- „Jaki jest status T-1001?” przez `curl` daje odpowiedź ze statusem ticketu.
- Przekroczony limit daje 422, a następny bieg w tym samym wątku działa (test).
- Bramka zielona, testy bez sieci i kluczy.
