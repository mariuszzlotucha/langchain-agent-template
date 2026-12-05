---
date: 2026-12-05T18:51:11+01:00
researcher: Claude (Opus 5.5)
git_commit: 6f429d35b0ab7927635622fcb86c63c368f064cc
branch: persistent-conversation-memory
repository: langchain-agent-template
topic: "Jak dodać pamięć rozmowy (MemorySaver, potem PostgresSaver z configurable.thread_id), lease i magazyn idempotencji w Postgresie (zadanie 4.3), statement_timeout (część 11.27) i pierwsze testy integracyjne (npm run test:integration)?"
tags: [research, checkpointer, postgres, thread-lease, idempotency, statement-timeout, testcontainers, s-04]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (Opus 5.5)
---

# Research: pamięć rozmowy, lease i idempotencja w Postgresie, `statement_timeout`, testy integracyjne (S-04)

**Date**: 2026-12-05T18:51:11+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 6f429d35b0ab7927635622fcb86c63c368f064cc
**Branch**: persistent-conversation-memory
**Repository**: langchain-agent-template

## Research Question

Jak dodać pamięć rozmowy (`MemorySaver`, potem `PostgresSaver` z `configurable.thread_id`), lease i magazyn idempotencji w Postgresie (zadanie 4.3), `statement_timeout` (część 11.27) i pierwsze testy integracyjne (`npm run test:integration`)?

## Summary

Wycinek S-04 (`context/foundation/roadmap.md`, sekcja S-04) i etap 6 planu alternatywnego (`docs/PLAN-ALTERNATYWNY.md:94-101`) składają się z czterech części: checkpointer z `thread_id`, Postgres z migracjami i `PostgresSaver` (zadanie 4.1), adaptery pg dla lease i idempotencji (zadanie 4.3) oraz `statement_timeout` w puli (część 11.27). Testy integracyjne idą na Testcontainers.

Kod z commitu `6f429d3` ma już większość szwów:

- `createSupportAgent` przyjmuje opcjonalny `checkpointer` (`src/agents/support/support.agent.ts:14-20,38`), ale `createCore` go nie podaje (`src/composition.ts:141-157`).
- `threadIds.conversation` daje `conv:<tenantId>:<userIdHash>:<conversationId>` i lease już go używa (`src/memory/thread-id.ts:15-24`, `src/api/conversations/conversations.service.ts:42-43`).
- `buildSupportRunConfig` nie ustawia `configurable.thread_id` (`src/agents/support/run-config.ts:21-35`).
- Port `ThreadLease` z adapterem w pamięci i kontraktem na 5 przypadków istnieje (`src/ports/thread-lease.ts`, `src/adapters/in-memory-thread-lease.ts:10-32`, `tests/support/contracts/thread-lease.contract.ts:9-52`).
- `vitest.config.ts:25-33` ma projekt `integration`, ale `tests/integration/` jest pusty.
- `@langchain/langgraph-checkpoint-postgres` 1.2.0 i `pg` 8.23.1 są zainstalowane. W `src/` nie ma żadnego importu `pg`.

Brakuje: modułu `src/memory/postgres.ts` i migracji, `scripts/db-setup.ts` (skrypt `db:setup` w `package.json` na niego wskazuje), portu `IdempotencyStore`, adapterów pg, zmiennej `DB_STATEMENT_TIMEOUT_MS`, pakietu `@testcontainers/postgresql` oraz joba integracyjnego w CI.

Trzy ustalenia z typów i kodu bibliotek zmieniają szczegóły planu:

1. `PostgresSaver.end()` wywołuje `this.pool.end()` (`node_modules/@langchain/langgraph-checkpoint-postgres/dist/index.js:489-490`). `Core.close()` zamyka więc pulę sam i nie woła `checkpointer.end()`. To potwierdza ustalenie 17.
2. `PostgresStore` przyjmuje `connectionOptions: string | pg.PoolConfig` i robi `new Pool(config.connectionOptions)` (`.../dist/store/index.js:28`). `statement_timeout` można mu więc podać w `PoolConfig`. Parametr `options=-c statement_timeout=…` w adresie, który proponuje 11.27 (`etap-11-uzupelnienia-ogloszenia.md:1897`), nie jest potrzebny.
3. `testcontainers@12.2.2` wymaga Node `>= 22.22`, a repozytorium deklaruje `engines >=22.12` (`package.json`). CI bierze najnowsze 22.x z `.nvmrc`, więc tam działa. Dolną granicę `engines` trzeba podnieść albo zaakceptować ostrzeżenie `EBADENGINE`.

## Detailed Findings

### 1. Checkpointer i `thread_id`

- `createAgent` z `langchain` 1.6.10 przyjmuje `checkpointer?: BaseCheckpointSaver | boolean` i `store?: BaseStore` (`node_modules/langchain/dist/agents/types.d.ts:603,608`). Nazwa `checkpointSaver` należy do starego `createReactAgent`. Przykład JSDoc w `checkpoint-postgres/dist/index.d.ts:20-58` wciąż jej używa.
- `thread_id` idzie w `config.configurable.thread_id`. `InvokeConfiguration` zawiera `configurable` (`langchain/dist/agents/runtime.d.ts:75,83-91`). JSDoc dla `invoke`, `stream` i `streamEvents`: `ReactAgent.d.ts:105,151,197`.
- `agent.getState` ma typ `never` i jest `@internal` (`ReactAgent.d.ts:297`). Stan czyta się przez `agent.graph.getState(config)` (`ReactAgent.d.ts:61`, `@langchain/langgraph/dist/pregel/index.d.ts:399`). Ustalenie 8 cytuje linię 299; dziś to 297.
- `MemorySaver` eksportuje `@langchain/langgraph` (`dist/index.d.ts:50`). `deleteThread(threadId)` jest abstrakcyjną metodą `BaseCheckpointSaver` (`@langchain/langgraph-checkpoint/dist/base.d.ts:113`).
- Ścieżka strumienia wysyła tylko nową wiadomość: `deps.agent.stream({ messages: [new HumanMessage(message)] }, …)` (`src/agents/support/stream.ts:50`). Z checkpointerem reducer `messages` dopisze ją do historii wątku. Klient dziś wysyła tylko `body.message`, a serwer historii nie trzyma.
- Odpowiedź końcowa pochodzi ze strumienia (`stream.ts:62-68`), nie z `getState`. Ustalenie 66 wyjaśnia powód: `structuredResponse` to `UntrackedValue` i nie trafia do checkpointu. Krok 6 zadania 7.4 (`getState` dla `final`) jest przez to nieaktualny.
- `POST /v1/chat` (`src/api/chat/chat.service.ts:17`) idzie przez `askSupportAgent` (`src/agents/support/ask.ts:59`) bez lease i bez wątku. W zakresie S-04 nie ma pamięci dla tej ścieżki.
- Reguła `zasady.md:14-21`: `configurable.thread_id` z `threadIds.*` ustawia się tylko przy checkpointerze, a w `thread_id` jest tylko `userIdHash`. Log usługi celowo pomija `thread_id` (`conversations.service.ts:108`, test `tests/unit/api/conversations.service.test.ts:151`).
- Liczniki limitów zostają w checkpoincie po `jumpTo: "end"` (ustalenie 30, `etap-11…md:26`). Kod zeruje je w `beforeAgent` (`src/middleware/run-limit-reset.ts:17`). Przy trwałym checkpointerze to zerowanie pierwszy raz ma znaczenie, więc warto sprawdzić je testem na drugiej turze tego samego wątku.

### 2. Postgres: pula, migracje, `PostgresSaver` (zadanie 4.1)

- Plan 4.1 (`docs/plan-implementacji/etap-04-postgres.md:1-66`) definiuje `src/memory/migrations.ts`, `src/memory/postgres.ts`, `scripts/db-setup.ts`, `tests/integration/support/postgres.ts` z `startPostgres()` na obrazie `pgvector/pgvector:pg17`, testy migracji i checkpointera oraz job CI `integration`.
- Migracja `001_app_tables` w 4.1 tworzy naraz `kb_chunks` z indeksem HNSW (dla S-05), `thread_leases` i `idempotency_keys` (`etap-04-postgres.md:28-41`). Wymiar wektora bierze z `EMBEDDING_DIMENSIONS`.
- `PostgresSaver`: `constructor(pool: pg.Pool, serde?, options?: Partial<{ schema }>)` (`checkpoint-postgres/dist/index.d.ts:65`), `setup()` (`:88`), `end()` (`:166`), `deleteThread` (`:167`). `fromConnString` (`:80`) tworzy własną pulę, więc nie da się mu podać `statement_timeout`. Właściwa droga to konstruktor ze wspólną pulą.
- `end()` zamyka wstrzykniętą pulę (`dist/index.js:489-490`). Rdzeń woła `pool.end()` sam i tylko dla puli, którą utworzył (`etap-04-postgres.md:51`, ustalenie 17).
- `PostgresStore` (`.../dist/store/index.d.ts:18,46,50,60,64`): `setup`, `start`, `stop`. W 4.1 rdzeń go tworzy i startuje. Etap 6 planu alternatywnego i zakres S-04 w roadmapie o nim nie mówią. To decyzja do planu (zob. Open Questions).
- `createCore` dziś nie ma zasobów do zamknięcia poza tracingiem. `close()` jest idempotentny i ma komentarz o kolejności „tracing, potem `store.stop()` i `pool.end()`” (`src/composition.ts:170-185`, `:173`). Komentarz `:132-133` każe tworzyć zasoby z `close()` po modelach, żeby wyjątek nie zostawił otwartej puli.
- Zamknięcie w Nest: `CoreLifecycle.beforeApplicationShutdown()` przerywa biegi (`src/api/core.module.ts:25-27`), a `onApplicationShutdown()` woła `core.close()` (`:29-31`). Kolejność jest dobra dla puli: najpierw koniec biegów, potem `pool.end()`.
- `DATABASE_URL` jest już wymagany (`src/config/env.ts:81`), a `.env.example:57-58` i `docker-compose.yml:1-19` (`pgvector/pgvector:pg17`, port 5432, healthcheck) są gotowe.
- `scripts/db-setup.ts` nie istnieje, choć `package.json` ma `db:setup: tsx --env-file=.env scripts/db-setup.ts`.

### 3. Lease i idempotencja w Postgresie (zadanie 4.3)

- Plan 4.3 (`etap-04-postgres.md:124-185`) daje SQL lease (`INSERT … ON CONFLICT … WHERE expires_at < now() RETURNING owner`, `release` przez `DELETE … AND owner = $2`) i algorytm `begin` idempotencji (usuń starsze niż `IDEMPOTENCY_TTL_MS = 86_400_000`, `INSERT … ON CONFLICT DO NOTHING`, odczyt: `mismatch`, `in_progress` albo `completed`).
- Port lease w kodzie ma sygnatury z 4.3 (`src/ports/thread-lease.ts:2-13`). Adapter pg wpina się za `CorePorts.threadLease` (`src/composition.ts:33-36,140`). Konsument nie zmienia się: `acquire(threadId, env.RUN_TIMEOUT_MS + 30_000)` i `release()` w `finally` (`conversations.service.ts:16,43-44,106`).
- Kontrakt lease ma 5 przypadków (`tests/support/contracts/thread-lease.contract.ts:9-52`), plan 4.3 ma 4. Adapter pg powinien przejść wersję z kodu, czyli 5.
- Przypadek „po wygaśnięciu” używa `ttlMs: 50` i odczekania 80 ms. W pg czas wygaśnięcia liczy `now()` serwera, a `now()` to czas początku transakcji. Każde zapytanie przez `pool.query` to osobna transakcja, więc test powinien przejść. To wniosek, niesprawdzony próbą.
- Port `IdempotencyStore` nie istnieje. `AppError` ma już kod `IDEMPOTENCY_IN_PROGRESS: 409` (`src/errors/app-error.ts:31`).
- Konsument idempotencji to interceptor `Idempotency-Key` z zadania 7.3 (`etap-07-api-nestjs.md:124-154`). Roadmapa daje go S-06 (`roadmap.md`, S-06 i S-09: „idempotencja do S-06”), a archiwum S-03 potwierdza: S-04 robi port i magazyn pg, interceptor idzie do S-06 (`context/archive/2026-12-05-streamed-conversation/plan.md:69-70,477`).
- Sprzeczność miejsca adaptera w pamięci: 4.3 każe `tests/fakes/in-memory-*.ts` (`etap-04-postgres.md:129`). S-03 świadomie położyło `InMemoryThreadLease` w `src/adapters/`, bo używa go `createCore`, a `src/` nie importuje z `tests/` (`streamed-conversation/plan.md:119-130`). Dla `InMemoryIdempotencyStore` obowiązuje ta sama logika, jeśli ma być domyślny w rdzeniu bez bazy.
- Wycinek S-03 zostawił do S-04 przegląd F8: wygasłe lease w pamięci nie są usuwane (`streamed-conversation/reviews/impl-review.md:109-116`). W pg wygasły wiersz nadpisuje następny `acquire` (`ON CONFLICT … WHERE expires_at < now()`), więc tabela rośnie tylko o liczbę wątków. Wniosek ze SQL planu.

### 4. `statement_timeout` (część zadania 11.27)

- Zakres z `etap-11-uzupelnienia-ogloszenia.md:1878-1910`:
  - `DB_STATEMENT_TIMEOUT_MS`, domyślnie `15000`, minimum `100`;
  - `createPgPool(databaseUrl, { statementTimeoutMs })` ustawia `statement_timeout` w konfiguracji puli, reszta jak w 4.1 (`max 10`, `application_name`, `idleTimeoutMillis 30000`);
  - `runMigrations` zaczyna transakcję od `SET LOCAL statement_timeout = 0`, bo budowa HNSW trwa długo;
  - testy: `loadEnv` bez zmiennej daje `15000`, `"50"` daje błąd na ścieżce `DB_STATEMENT_TIMEOUT_MS`; integracyjny `SELECT pg_sleep(2)` przy `500` ms kończy się `code: "57014"`, a `runMigrations` na tej puli przechodzi.
- Pozostałe części 11.27 (schemat sędziego, `describeErrorForLog` w filtrze, Biome `noConsole`, opcje `tsconfig`, Docker cache) są poza S-04 (`etap-11…md:1897-1905`).
- `@types/pg`: `statement_timeout?: false | number` (`index.d.ts:21`), `query_timeout` (`:25`), `idle_in_transaction_session_timeout` (`:28`), `application_name` (`:29`), `connectionTimeoutMillis` (`:31`). `PoolConfig extends ClientConfig` (`:49`).
- `statement_timeout` działa po stronie serwera: `pg` wysyła go jako parametr startowy (`pg/lib/client.js:558-559`), a serwer przerywa zapytanie błędem `57014` i połączenie zostaje używalne. `query_timeout` działa po stronie klienta (`client.js:702`): klient przestaje czekać, a zapytanie biegnie dalej na serwerze.
- `PostgresStore` buduje pulę z `PoolConfig` (`store/index.js:28`), więc dostaje `{ connectionString, statement_timeout }` bez zmiany adresu.

### 5. Testy integracyjne

- `vitest.config.ts:25-33`: projekt `integration` (`tests/integration/**/*.test.ts`, `testTimeout 120_000`, `hookTimeout 180_000`), a `unit` go wyklucza (`:17-24`). Vitest 5.1.2 pozwala na `globalSetup` i `provide` w projekcie (`vitest/dist/chunks/plugin.d.Bx2wJglX.d.ts:3884,1114`), więc jeden kontener na przebieg da się przekazać testom przez `inject`.
- `@testcontainers/postgresql@12.2.2`: `new PostgreSqlContainer(image)` z wymaganym obrazem, `start()`, `getConnectionUri()`, `stop()`. Pakietu nie ma w `package.json`. Plan przypina `12.2.2` (`etap-04-postgres.md:6`, `docs/plan-implementacji/README.md:9`).
- CI (`.github/workflows/ci.yml`) ma joby `changes`, `check` (bez testów integracyjnych) i zaślepkę `evals`. Plan 4.1 krok 6 dodaje job `integration` z `needs: check`; `ubuntu-latest` ma Dockera.
- `test-plan.md` ryzyko #6 (`context/foundation/test-plan.md:51,63`): dowód to rozmowa po restarcie (nowy proces, ten sam checkpointer) i 409 przy równoległym zapisie. Antywzorzec: mock checkpointera i założenie, że checkpointer w pamięci zachowuje się jak Postgres. Ryzyko #4 (`:61`): wyścigi idempotencji przez `Promise.all` w integracji, bez mocka magazynu. Przepis 6.4 to „TBD” do uzupełnienia w S-04 (`:130-132`).
- `createTestCore` z planów 4.1 i 4.3 nie istnieje. Testy HTTP używają `startTestApp({ controllers, env, core: CoreOverrides })` (`tests/support/http-app.ts:23`), a `testEnv` ustawia `DATABASE_URL` na localhost (`tests/support/test-env.ts:10`). Gdy `createCore` zacznie domyślnie tworzyć pulę i `store.start()`, testy jednostkowe muszą podawać `MemorySaver` i adaptery w pamięci w nadpisaniach (tak każe krok 5 zadania 4.1).

### 6. Ryzyko: przerwany bieg zostawia checkpoint w połowie

Wniosek, niesprawdzony próbą. Przerwanie po zamknięciu karty (`conversations.service.ts:56-68`) może przyjść po zapisie `AIMessage` z `tool_calls`, a przed `ToolMessage`. Wtedy następna tura dopisze `HumanMessage` za niedomkniętym wywołaniem narzędzia. Część dostawców odrzuca taką historię. Plany i ustalenia tego nie opisują (sprawdzone wyszukiwaniem `tool_calls`, „osierocon”, „niedokończon” w `docs/plan-implementacji/*.md`). Warto to sprawdzić testem: przerwanie w trakcie narzędzia na `MemorySaver`, potem druga tura.

## Code References

- `src/composition.ts:33-36` — `CorePorts { threadLease }`, komentarz „in memory until S-04”
- `src/composition.ts:140-157` — porty i `createSupportAgent` bez checkpointera
- `src/composition.ts:170-185` — `close()`, dziś tylko flush tracingu
- `src/agents/support/support.agent.ts:14-20,38` — `checkpointer?` w zależnościach agenta
- `src/agents/support/run-config.ts:21-35` — config biegu bez `configurable.thread_id`
- `src/agents/support/stream.ts:50-68` — strumień z jedną nową wiadomością, `final` ze strumienia
- `src/memory/thread-id.ts:5,15-24` — `ID_SEGMENT`, `threadIds.conversation`
- `src/api/conversations/conversations.service.ts:16,42-44,56-68,106` — lease, 409, przerwanie, `release`
- `src/ports/thread-lease.ts`, `src/adapters/in-memory-thread-lease.ts:10-32` — port i adapter w pamięci
- `tests/support/contracts/thread-lease.contract.ts:9-52` — kontrakt lease (5 przypadków)
- `src/config/env.ts:74,81` — `RUN_TIMEOUT_MS`, `DATABASE_URL`
- `src/api/core.module.ts:25-31` — przerwanie biegów, potem `core.close()`
- `vitest.config.ts:17-33` — projekty `unit` i `integration`
- `node_modules/@langchain/langgraph-checkpoint-postgres/dist/index.d.ts:65,80,88,166,167` — API `PostgresSaver`
- `node_modules/@langchain/langgraph-checkpoint-postgres/dist/index.js:489-490` — `end()` zamyka pulę
- `node_modules/@langchain/langgraph-checkpoint-postgres/dist/store/index.js:28` — `PostgresStore` buduje pulę z `PoolConfig`
- `node_modules/langchain/dist/agents/types.d.ts:603,608` — `checkpointer`, `store`
- `node_modules/langchain/dist/agents/ReactAgent.d.ts:61,297` — `graph`, `getState: never`
- `node_modules/@types/pg/index.d.ts:21,25,49` — `statement_timeout`, `query_timeout`, `PoolConfig`

## Architecture Insights

- Rdzeń bez frameworka składa zasoby w `createCore` (ADR 0002). Pula, checkpointer i adaptery pg należą tam, a Nest tylko zamyka rdzeń w `onApplicationShutdown`.
- `pg` może być importowany wszędzie poza `src/domain` (`tests/support/import-graph.ts:15-38`). Test architektury nie ogranicza `pg` do `src/adapters`/`src/memory`. Plan może dodać taką regułę albo zostawić obecną.
- Wzorzec z S-03: port w `src/ports/`, adapter w pamięci w `src/adapters/` (domyślny w rdzeniu), kontrakt w `tests/support/contracts/` uruchamiany na każdej implementacji. Adapter pg dostaje ten sam kontrakt w projekcie `integration`.
- Jedno źródło kształtu `thread_id` (`threadIds.conversation`) służy lease i checkpointerowi, więc lease blokuje dokładnie ten wątek, do którego pisze checkpointer (Review Focus 1, `zasady.md:34-36`).

## Historical Context (from prior changes)

- `context/archive/2026-12-05-streamed-conversation/plan.md:69-70,477` — checkpointer, `thread_id`, lease pg i `IdempotencyStore` przesunięte do S-04; interceptor 7.3 do S-06. Poparte stanem kodu.
- `context/archive/2026-12-05-streamed-conversation/plan.md:119-130` — adapter lease w pamięci w `src/adapters/`, nie w `tests/fakes/`. Poparte kodem.
- `context/archive/2026-12-05-streamed-conversation/reviews/impl-review.md:109-116` — F8: brak sprzątania wygasłych lease w pamięci, „revisit in S-04”.
- `context/archive/2026-12-03-nest-app-skeleton/plan.md:42,218` — `/v1/ready` z `SELECT 1` i `503 UPSTREAM_UNAVAILABLE` obiecane na moment, gdy rdzeń dostanie pulę. Roadmapa S-04 tego nie wymienia, a S-05 bierze `GET /v1/ready` z wersją indeksu (zadanie 11.4).
- `context/archive/2026-12-05-agent-ticket-lookup/plan.md:25,39,105` — `SupportAgentDeps.checkpointer?` dodany z myślą o S-04; `assertIdSegment` „przychodzi w S-04” (dziś prywatny w `thread-id.ts`).
- `context/archive/2026-12-05-api-auth/plan.md:44,176` — tickety w pamięci z `SEED_TENANT_ID` „do S-04”. Etap 6 nie przenosi ticketów do Postgresa.

## Related Research

- `context/archive/2026-12-05-streamed-conversation/research.md` — strumień, przerwanie i `ThreadLease` w pamięci.

## Open Questions

1. **`PostgresStore` w S-04?** Plan 4.1 tworzy i startuje go w `createCore`, ale etap 6 i roadmapa go nie wymieniają, a pierwszy konsument (`StorePreferencesRepository`) przychodzi z zadaniem 4.2. Bez niego S-04 ma jedną pulę i prostsze `close()`.
2. **Migracja `001_app_tables` w całości czy tylko tabele S-04?** Pełna wersja tworzy `kb_chunks` z HNSW i rozszerzeniem `vector` już teraz. Wersja węższa (`thread_leases`, `idempotency_keys`) zostawia `kb_chunks` na S-05 jako `002`.
3. **Kolejność `MemorySaver` → `PostgresSaver`.** Czy `MemorySaver` ma być osobną fazą z domyślnym checkpointerem w rdzeniu, czy tylko checkpointerem testów (`createCore` od razu na Postgresie)? Od tego zależy, czy `createCore` bez bazy dalej startuje.
4. **Domyślne adaptery bez bazy.** Czy `InMemoryIdempotencyStore` idzie do `src/adapters/` jak lease (spójnie z S-03), czy do `tests/fakes/` jak w 4.3?
5. **`engines`**: podnieść do `>=22.22` dla Testcontainers?
6. **`/v1/ready` z `SELECT 1`**: brać do S-04 (obietnica z F-01) czy zostawić na 11.4 w S-05?
7. **Niedomknięte wywołanie narzędzia po przerwaniu** (sekcja 6): sprawdzić testem w S-04, czy odłożyć z wpisem do `TO-BE-DISCUSSED.md`.
8. **Test kontraktu lease na pg z TTL 50 ms**: działa w teorii (`now()` na transakcję), do potwierdzenia pierwszym przebiegiem.
