# Pamięć rozmowy w Postgresie (S-04) — Plan Brief

> Full plan: `context/changes/persistent-conversation-memory/plan.md`
> Research: `context/changes/persistent-conversation-memory/research.md`

## What & Why

Rozmowa przez `POST /v1/conversations/:conversationId/messages` ma pamiętać poprzednie tury, także po restarcie aplikacji. To wycinek S-04 roadmapy: pierwszy z Postgresem. Kładzie bazę, na której S-05 (baza wiedzy) i S-06 (zwroty z idempotencją) budują dalej.

## Starting Point

Agent przyjmuje już opcjonalny checkpointer, a lease używa `threadIds.conversation`. Rdzeń nie podaje jednak checkpointera, config biegu nie ma `thread_id`, a w `src/` nie ma żadnego kodu Postgresa. Projekt `integration` w Vitest istnieje, ale nie ma ani jednego testu.

## Desired End State

Druga wiadomość w rozmowie zna pierwszą. W trybie `postgres` działa to także po restarcie, a inny użytkownik z tym samym `conversationId` widzi pusty wątek. `npm run db:setup` przygotowuje bazę. Zawieszone zapytanie kończy się błędem `57014` po `DB_STATEMENT_TIMEOUT_MS`, a `/v1/ready` zgłasza niedostępną bazę jako `503`. Lease i magazyn idempotencji w Postgresie przechodzą te same kontrakty co adaptery w pamięci, łącznie z wyścigiem. Testy integracyjne działają lokalnie i w CI.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| `PostgresStore` | Wchodzi teraz, jak w zadaniu 4.1 | Rdzeń jest kompletny od razu, a S-05 dostaje gotowy store. | Plan |
| Migracja `001_app_tables` | Pełna, z `kb_chunks` i HNSW | Wierność zadaniu 4.1; wymiar wektora sprawdzany testem od razu. | Plan |
| Domyślna trwałość | `PERSISTENCE=memory\|postgres`, domyślnie `postgres` | Start bez Dockera przy nauce, produkcja domyślnie trwała. | Plan |
| `memory` na produkcji | `loadEnv` odrzuca przy `NODE_ENV=production` | Pamięć w procesie gubi rozmowy i nie dzieli lease między instancjami. | Plan |
| `DATABASE_URL` | Wymagany tylko przy `postgres` | Tryb `memory` startuje bez bazy. | Plan |
| Niedomknięte `tool_calls` po przerwaniu | Test w fazie 1; middleware tylko gdy test pada | Pierwsza trwała pamięć nie może zostawiać rozmów nie do kontynuowania. | Plan |
| Dwa agenty w rdzeniu | `supportAgent` bez checkpointera, `conversationAgent` z nim | Checkpointer bez `configurable` rzuca błąd (`pregel/index.js:1124`), a `/v1/chat` jest bezstanowy. | Plan |
| `InMemoryIdempotencyStore` | W `src/adapters/` | Tryb `memory` w `createCore` go używa; wzorzec lease z S-03. | Research |
| `statement_timeout` w store | W `PoolConfig`, nie w `options=-c` adresu | `PostgresStore` buduje pulę z `PoolConfig` (`store/index.js:28`). | Research |
| Zamykanie puli | Rdzeń woła `pool.end()`, nigdy `checkpointer.end()` | `PostgresSaver.end()` zamyka wspólną pulę (ustalenie 17). | Research |
| `/v1/ready` | `SELECT 1` i `503` w tym wycinku | Obietnica z F-01, zapowiedziana w kodzie kontrolera. | Research |
| Node | `engines >=22.22` | Wymaga go `testcontainers@12.2.2`. | Research |
| Interceptor `Idempotency-Key` | Poza S-04, w S-06 | Roadmapa daje S-04 tylko port i magazyn. | Research |

## Scope

**In scope:**
- `configurable.thread_id` w biegu rozmowy i agent rozmowy z checkpointerem
- Pula ze `statement_timeout`, migracja `001_app_tables`, `scripts/db-setup.ts`
- `PostgresSaver`, `PostgresStore`, kolejność `close()`
- Port `IdempotencyStore`; adaptery pg dla lease i idempotencji; adapter idempotencji w pamięci
- `PERSISTENCE`, `DB_STATEMENT_TIMEOUT_MS`, `/v1/ready` z `SELECT 1`
- Testcontainers, testy integracyjne, job `integration` w CI

**Out of scope:**
- Interceptor `Idempotency-Key` (S-06), pamięć dla `/v1/chat`
- Przycinanie i streszczanie historii, retencja rozmów
- `PgVectorIndex`, ingestion, konsument store (S-05), tickety w Postgresie
- `threadIds.triage` (S-07), reszta zadania 11.27

## Architecture / Approach

`createCore` wybiera trwałość według `PERSISTENCE`. W trybie `postgres` tworzy jedną pulę ze `statement_timeout`, która zasila `PostgresSaver`, `PgThreadLease` i `PgIdempotencyStore`. `PostgresStore` ma osobną pulę z tym samym `PoolConfig`. W trybie `memory` rdzeń używa `MemorySaver`, `InMemoryStore` i adapterów w pamięci. Serwis rozmowy liczy jeden `threadId` dla lease i dla checkpointera. Adaptery w pamięci i pg przechodzą te same testy kontraktowe; pg w projekcie `integration` na jednym kontenerze z `globalSetup`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Pamięć rozmowy w procesie | Druga tura pamięta pierwszą na `MemorySaver`; test przerwania w narzędziu | Niedomknięte `tool_calls` mogą wymagać nowego middleware |
| 2. Fundament Postgresa | Pula, migracja, `db:setup`, Testcontainers, CI | Docker w CI i dolna granica Node |
| 3. Lease i idempotencja | Adaptery pg i kontrakty z wyścigiem | Test TTL 50 ms na zegarze serwera |
| 4. Przełącznik i trwałość w rdzeniu | `PERSISTENCE`, trwałość w `createCore`, `close()`, `/v1/ready`, test po restarcie | Kolejność zamykania i wyciek puli przy błędzie startu |

**Prerequisites:** S-03 zrobione; Docker lokalnie dla `npm run test:integration` i `npm run db:up`; Node ≥ 22.22.
**Estimated effort:** ~3–4 sesje w 4 fazach.

## Open Risks & Assumptions

- Zakładamy, że przerwanie w trakcie narzędzia zostawia `AIMessage` z `tool_calls` w checkpoincie; test fazy 1 to rozstrzyga.
- Test wygaśnięcia lease (50 ms) w pg zależy od `now()` liczonego na transakcję; niesprawdzone próbą.
- Domyślny `postgres` zmienia start lokalny: kto nie ma bazy, ustawia `PERSISTENCE=memory`.
- Historia rośnie bez limitu do zadań 5.3 i 11.23.

## Success Criteria (Summary)

- Rozmowa pamięta wcześniejsze tury, także po restarcie w trybie `postgres`, i nie miesza użytkowników.
- `npm run typecheck && npm run lint && npm test && npm run test:integration` jest zielone lokalnie i w CI.
- Baza przygotowuje się jednym `npm run db:setup`, a awaria bazy jest widoczna w `/v1/ready`.
