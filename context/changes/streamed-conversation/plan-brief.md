# Rozmowa ze strumieniem SSE (S-03) — Plan Brief

> Full plan: `context/changes/streamed-conversation/plan.md`
> Research: `context/changes/streamed-conversation/research.md`

## What & Why

Pracownik wsparcia ma widzieć bieg agenta na żywo: wywołania narzędzi, ich wyniki i odpowiedź końcową. Zamknięcie karty ma przerywać bieg modelu, żeby nie płacić za odpowiedź, której nikt nie przeczyta. Druga wiadomość do tej samej rozmowy w trakcie biegu dostaje `409 THREAD_BUSY`, żeby dwa biegi nie pisały do jednego wątku. To wycinek S-03 roadmapy: zadanie 7.4 przycięte do dzisiejszego kodu oraz port `ThreadLease` z zadania 4.3.

## Starting Point

Agent działa tylko synchronicznie przez `POST /v1/chat` (`askSupportAgent` z `invoke`). Nie ma checkpointera, `threadIds`, lease ani HITL. Jest gotowa warstwa błędów (`THREAD_BUSY`, `RUN_ABORTED`, `RUN_TIMEOUT`), guard tożsamości, `assertRole` i filtr, który obsługuje już wysłane nagłówki.

## Desired End State

`POST /v1/conversations/:conversationId/messages` sprawdza rolę i bierze lease, a potem odpowiada strumieniem SSE: `tool_call` → `tool_result` → `final` → `done`. Zamknięcie połączenia albo aplikacji przerywa bieg przez `signal` i zwalnia lease. Błędy przychodzą jako zdarzenie `error` z kodem. `/v1/chat` działa jak dziś.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Checkpointer | Brak w S-03; `final` ze strumienia (`updates.model_request.structuredResponse`) | `structuredResponse` i tak nie trafia do checkpointu, a `MemorySaver` roadmapa daje S-04. | Research + Plan |
| HITL | Tylko mapowanie `__interrupt__` → `approval_required`, bez `APPROVAL_PENDING` | Kontrakt SSE gotowy na 5.4 bez wciągania zwrotów. | Plan |
| `/v1/chat` | Zostaje bez zmian | Brak regresji; usunięcie to osobna decyzja. | Plan |
| Rola | `assertRole(support:agent)` przed lease (zadanie 10.3) | Nowy endpoint nie powstaje bez autoryzacji. | Plan |
| Miejsce pętli strumienia | `streamSupportAgent` w rdzeniu, SSE w `src/api` | Koszt i timeout w jednym miejscu obok `askSupportAgent`; zgodne z ADR 0002. | Plan |
| Adapter lease | `src/adapters/in-memory-thread-lease.ts`, nie `tests/fakes/` | `src` nie importuje z `tests`; `createCore` go używa. | Research |
| Zdarzenie `token` | Tylko z `AIMessageChunk` | Całe `AIMessage` z `toolStrategy` przeniosłoby „Returning structured response” do klienta. | Research |
| Przerwanie | `DOMException(…, "AbortError")` i normalizacja w rdzeniu | Powód-napis daje dziś `INTERNAL` zamiast `RUN_ABORTED`. | Research |
| Testy | `startTestApp` + `fetch`, testy w `tests/unit/api/` | Zgodne z istniejącymi testami; bez supertest. | Research |

## Scope

**In scope:**
- port `ThreadLease`, adapter w pamięci, kontrakt testów do ponownego użycia w S-04;
- `threadIds.conversation`, `core.ports.threadLease` z override;
- `streamSupportAgent` z kosztem, timeoutem i mapowaniem przerwania;
- `mapStreamChunk`, `SseWriter`, `ActiveRuns`;
- endpoint, `beforeApplicationShutdown` → `abortAll`;
- testy RF1, RF3 i RF4, nowe wiersze w `ustalenia.md`.

**Out of scope:**
- checkpointer i pamięć rozmowy, lease w Postgresie, idempotencja (S-04, S-06);
- HITL i zwroty (5.4), baza wiedzy i `citations`, guardraile;
- `GET`/`DELETE` rozmowy (7.5), rate limit (S-10);
- zmiany w `/v1/chat`, przeniesienie `tickets` do `ports`.

## Architecture / Approach

Rdzeń (`src/`, bez Nest) daje port lease i `streamSupportAgent(deps, message, { signal, onChunk })`, która zwraca `SupportTurn`. Warstwa Nest mapuje każdy element przez `mapStreamChunk` na `SseEvent`, a `SseWriter` zapisuje go w odpowiedzi.

`ConversationsService` pilnuje kolejności: rola → lease → `writer.open()` → bieg z `AbortSignal.any([klient/shutdown, timeout])` → `final` albo `error` → `done` → zwolnienie lease w `finally`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Lease i identyfikatory wątków | Port, adapter w pamięci, kontrakt, `threadIds`, `core.ports` | Kontrakt musi pasować też do pg w S-04 |
| 2. Strumień agenta w rdzeniu | `streamSupportAgent` z odpowiedzią ze strumienia i kodami przerwań | `AbortSignal.any` musi zachować `TimeoutError` (dziś niesprawdzone) |
| 3. Warstwa SSE | `mapStreamChunk`, `SseWriter`, `ActiveRuns` | Kształty elementów u innych dostawców (ustalenie 19) |
| 4. Endpoint rozmowy | Serwis, kontroler, cykl życia, e2e, RF1/RF3/RF4, `ustalenia.md` | Sprzątanie lease w każdej ścieżce błędu |

**Prerequisites:** S-02 i S-09 zrobione (`roadmap.md:206`); bez Postgresa i Dockera.
**Estimated effort:** ~2-3 sesje, 4 fazy, każda z własnym commitem.

## Open Risks & Assumptions

- Po przerwaniu narzędzie może dalej działać w tle z przerwanym `runtime.signal`, a lease jest już zwolniony. Dziś `get_ticket` tylko czyta, ale narzędzia ze skutkami ubocznymi (5.4) muszą sprawdzać sygnał.
- Bez checkpointera każda wiadomość zaczyna rozmowę bez historii. Lease chroni tylko przed równoległymi biegami do czasu S-04.
- `fakeModel()` nie strumieniuje tokenów, więc `token` sprawdza tylko test jednostkowy `mapStreamChunk` i ręczny `curl`.
- Lease w pamięci działa w jednym procesie. Kilka instancji wymaga adaptera pg z S-04.

## Success Criteria (Summary)

- `curl -N` pokazuje na żywo `tool_call`, `tool_result`, `final` i `done`. `Ctrl+C` daje w logu `RUN_ABORTED`, a kolejna wiadomość nie dostaje `409`.
- Równoległa druga wiadomość tej samej rozmowy dostaje `409 THREAD_BUSY` jako JSON (test).
- Bramka `npm run typecheck && npm run lint && npm test` zielona po każdej fazie.
