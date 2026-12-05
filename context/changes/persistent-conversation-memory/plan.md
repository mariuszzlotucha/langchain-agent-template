# Pamięć rozmowy w Postgresie (S-04) — plan implementacji

## Overview

Rozmowa `POST /v1/conversations/:conversationId/messages` pamięta poprzednie tury. Agent rozmowy dostaje checkpointer, a bieg dostaje `configurable.thread_id` z `threadIds.conversation`. Najpierw działa to w procesie na `MemorySaver`. Potem w Postgresie: pula ze `statement_timeout`, migracja `001_app_tables`, `PostgresSaver` i `PostgresStore` oraz adaptery pg dla lease i idempotencji. Zmienna `PERSISTENCE=memory|postgres` wybiera tryb. Testy integracyjne idą na Testcontainers w `npm run test:integration`.

To wycinek S-04 `persistent-conversation-memory` (`context/foundation/roadmap.md`, sekcja S-04; `docs/PLAN-ALTERNATYWNY.md:94-101`). Składają się na niego zadania 4.1 i 4.3 (`docs/plan-implementacji/etap-04-postgres.md`), część `statement_timeout` zadania 11.27 (`etap-11-uzupelnienia-ogloszenia.md:1878-1910`) i `thread_id` z zadania 2.3. Ustalenia: `context/changes/persistent-conversation-memory/research.md`.

## Current State Analysis

- `createSupportAgent` przyjmuje `checkpointer?` (`src/agents/support/support.agent.ts:14-20,38`). `createCore` go nie podaje (`src/composition.ts:141-157`), a komentarz w `:53` zapowiada checkpointer w S-04.
- Ten sam `core.supportAgent` obsługuje `POST /v1/chat` (`src/agents/support/ask.ts:59`) i strumień rozmowy (`src/api/conversations/conversations.service.ts:72`).
- `buildSupportRunConfig` nie ustawia `configurable` (`src/agents/support/run-config.ts:21-35`).
- Strumień wysyła tylko nową wiadomość: `{ messages: [new HumanMessage(message)] }` (`src/agents/support/stream.ts:50`). Odpowiedź końcowa pochodzi ze strumienia, nie z `getState` (ustalenie 66).
- `threadIds.conversation` daje `conv:<tenantId>:<userIdHash>:<conversationId>` (`src/memory/thread-id.ts:15-24`). Lease już go używa (`conversations.service.ts:42-43`).
- `CorePorts` ma tylko `threadLease` z `InMemoryThreadLease` w `src/adapters/` (`src/composition.ts:33-36,140`). Kontrakt lease ma 5 przypadków (`tests/support/contracts/thread-lease.contract.ts:9-52`).
- Nie ma portu `IdempotencyStore`. `AppError` ma kod `IDEMPOTENCY_IN_PROGRESS: 409` (`src/errors/app-error.ts:31`).
- `close()` tylko opróżnia kolejkę tracingu (`src/composition.ts:170-185`). Nest najpierw przerywa biegi, a potem woła `core.close()` (`src/api/core.module.ts:25-31`).
- `GET /v1/ready` zawsze zwraca `ready`, a komentarz zapowiada `SELECT 1` w S-04 (`src/api/health/health.controller.ts:10,20-26`).
- Env:
  - `DATABASE_URL` jest wymagany (`src/config/env.ts:81`);
  - nie ma `PERSISTENCE` ani `DB_STATEMENT_TIMEOUT_MS`;
  - `testEnvSource` podaje `DATABASE_URL` na localhost (`tests/support/test-env.ts:10`).
- W `src/` nie ma importu `pg`. Brakuje `src/memory/postgres.ts`, migracji i `scripts/db-setup.ts`. Skrypt `db:setup` w `package.json` wskazuje plik, którego nie ma.
- Testy integracyjne:
  - `vitest.config.ts:25-33` ma projekt `integration`, ale `tests/integration/` jest pusty;
  - `@testcontainers/postgresql` nie jest zainstalowany;
  - CI nie ma joba integracyjnego (`.github/workflows/ci.yml`).
- `package.json` ma `engines.node: ">=22.12"`, a `testcontainers@12.2.2` wymaga `>= 22.22`.

## Desired End State

- Druga wiadomość w tej samej rozmowie tego samego użytkownika dostaje odpowiedź z kontekstem pierwszej. Działa to w trybie `memory` i w trybie `postgres`.
- W trybie `postgres` rozmowa trwa także po restarcie aplikacji.
- Inny użytkownik albo inny tenant z tym samym `conversationId` dostaje pusty wątek.
- `POST /v1/chat` działa jak dziś: bez wątku i bez checkpointera.
- Rozmowa przerwana zamknięciem karty w trakcie narzędzia daje się kontynuować następną wiadomością bez błędu dostawcy.
- `PERSISTENCE`:
  - przyjmuje `memory` albo `postgres`, domyślnie `postgres`;
  - `memory` przy `NODE_ENV=production` daje błąd `loadEnv`;
  - `DATABASE_URL` jest wymagany tylko przy `postgres`.
- `npm run db:up && npm run db:setup` wypisuje `applied: ["001_app_tables"]`, a drugie uruchomienie wypisuje `[]`.
- Zapytanie dłuższe niż `DB_STATEMENT_TIMEOUT_MS` (domyślnie `15000`) kończy się błędem `57014`.
- `GET /v1/ready`:
  - w trybie `postgres` wykonuje `SELECT 1` i przy błędzie zwraca `503 UPSTREAM_UNAVAILABLE`;
  - w trybie `memory` zwraca `ready`.
- Lease i magazyn idempotencji w Postgresie przechodzą te same kontrakty co adaptery w pamięci, łącznie z wyścigiem `Promise.all`.
- Bramka `npm run typecheck && npm run lint && npm test && npm run test:integration` jest zielona lokalnie i w CI.

### Key Discoveries:

- Checkpointer bez `configurable` rzuca błąd `Checkpointer requires one or more of the following "configurable" keys` (`node_modules/@langchain/langgraph/dist/pregel/index.js:1124`). Agent `/v1/chat` musi więc zostać bez checkpointera.
- `PostgresSaver.end()` wywołuje `this.pool.end()` (`node_modules/@langchain/langgraph-checkpoint-postgres/dist/index.js:489-490`). Rdzeń zamyka swoją pulę sam i nigdy nie woła `checkpointer.end()` (ustalenie 17).
- `PostgresSaver.fromConnString` tworzy własną pulę (`.../dist/index.d.ts:80`). Konstruktor `new PostgresSaver(pool)` (`:65`) przyjmuje wspólną pulę ze `statement_timeout`.
- `PostgresStore` robi `new Pool(config.connectionOptions)`, gdzie `connectionOptions: string | pg.PoolConfig` (`.../dist/store/index.js:28`, `store/modules/types.d.ts:175`). Dostaje więc `statement_timeout` w `PoolConfig`. Parametr `options=-c` w adresie z zadania 11.27 nie jest potrzebny.
- `statement_timeout` w `PoolConfig` (`@types/pg/index.d.ts:21`) `pg` wysyła jako parametr startowy (`pg/lib/client.js:558-559`). Serwer przerywa zapytanie kodem `57014`, a połączenie zostaje używalne.
- Stan wątku czyta się przez `agent.graph.getState(config)`, bo `agent.getState` ma typ `never` (`node_modules/langchain/dist/agents/ReactAgent.d.ts:61,297`).
- Vitest 5.1.2 pozwala na `globalSetup` i `provide` w projekcie (`vitest/dist/chunks/plugin.d.Bx2wJglX.d.ts:3884,1114`). Jeden kontener na przebieg przechodzi do testów przez `inject`.

## What We're NOT Doing

- Interceptor `Idempotency-Key` (zadanie 7.3). Wchodzi w S-06, a S-04 daje tylko port i magazyn.
- Pamięć dla `POST /v1/chat`. Endpoint zostaje bezstanowy.
- Przycinanie i streszczanie historii (`trimMessages`, `summarization`, zadania 5.3 i 11.23, T21).
- Retencja i usuwanie rozmów (`CONVERSATION_RETENTION_DAYS`, `erase-user`, zadanie 11.17, T7).
- `PgVectorIndex`, ingestion i konsument `PostgresStore` (`StorePreferencesRepository`). To zadanie 4.2 w S-05. Tabela `kb_chunks` powstaje teraz w migracji, ale bez kodu, który jej używa.
- Tickety w Postgresie. `InMemoryTicketRepository` i `SEED_TENANT_ID` zostają.
- `threadIds.triage` i eksport `assertIdSegment` (zadanie 2.3 dla triage). Przychodzą z S-07.
- Pozostałe części 11.27: schemat sędziego, `describeErrorForLog` w filtrze, Biome `noConsole`, opcje `tsconfig`, Docker.
- Nowa reguła w teście architektury ograniczająca `pg` do wybranych katalogów.

## Implementation Approach

Kolejność faz idzie od zachowania widocznego dla użytkownika do trwałości:

1. Pamięć działa w procesie i ma testy.
2. Powstaje infrastruktura Postgresa z pierwszymi testami integracyjnymi.
3. Lease i idempotencja dostają adaptery pg.
4. Przełącznik w env podłącza wszystko w rdzeniu.

Każda faza kończy się zieloną bramką, a aplikacja po każdej fazie startuje (do fazy 4 w trybie bez bazy, czyli jak dziś).

Rdzeń ma dwa agenty z tej samej fabryki:
- `supportAgent` bez checkpointera dla `/v1/chat`;
- `conversationAgent` z checkpointerem dla strumienia rozmowy.

Oba dzielą model, narzędzia i middleware, a różnią się tylko checkpointerem.

Testy jednostkowe zostają bez sieci: `testEnvSource` dostaje `PERSISTENCE=memory`, więc `createCore` w testach nie tworzy puli.

## Critical Implementation Details

- **Kolejność zamykania.** `close()`:
  1. opróżnia kolejkę tracingu;
  2. woła `store.stop()`;
  3. woła `pool.end()`.

  Każdy krok ma własny `try`, a błąd jednego nie blokuje następnych. Rdzeń zamyka tylko zasoby, które sam utworzył; nadpisania z testów zostają otwarte. Pula i store powstają po modelach (`src/composition.ts:132-133`), więc wyjątek przy tworzeniu modelu nie zostawia otwartej puli. Jeśli `store.start()` rzuci, `createCore` zamyka już utworzoną pulę przed rzuceniem dalej.
- **Niedomknięte `tool_calls`.** Bieg przerwany po zapisie `AIMessage` z `tool_calls`, a przed `ToolMessage`, zostawia je w checkpoincie. W `beforeAgent` nowa `HumanMessage` jest już w stanie. Naprawa (tylko jeśli test fazy 1 pokaże problem) wstawia brakujące `ToolMessage` od razu po tym `AIMessage`, nie na końcu listy.
- **Migracje i limit czasu.** `runMigrations` zaczyna transakcję od `SET LOCAL statement_timeout = 0` przed `pg_advisory_xact_lock`, bo budowa HNSW trwa dłużej niż limit puli.

## Phase 1: Pamięć rozmowy w procesie

### Overview

Agent rozmowy z `MemorySaver` i `configurable.thread_id`. Druga tura pamięta pierwszą, wątki użytkowników są rozdzielone, a przerwanie w trakcie narzędzia nie psuje rozmowy.

### Changes Required:

#### 1. `thread_id` w configu biegu

**File**: `src/agents/support/run-config.ts`, `src/agents/support/stream.ts`

**Intent**: Bieg rozmowy dostaje `configurable.thread_id`, a bieg `/v1/chat` dalej go nie ma (`zasady.md:14-21`: `thread_id` tylko przy checkpointerze).

**Contract**: `SupportRunConfigInput += { threadId?: string }`. Gdy `threadId` jest podane, config ma `configurable: { thread_id: threadId }`, a gdy nie jest, nie ma klucza `configurable`. `StreamSupportAgentOptions += { threadId: string }`. `thread_id` nie trafia do `tags` ani do top-level `metadata`.

#### 2. Agent rozmowy w rdzeniu

**File**: `src/composition.ts`

**Intent**: Strumień rozmowy używa agenta z checkpointerem, a `/v1/chat` agenta bez niego, bo checkpointer bez `configurable` rzuca błąd (`pregel/index.js:1124`).

**Contract**:
- `Core += { conversationAgent: SupportAgent; persistence: { pool: pg.Pool | null; checkpointer: BaseCheckpointSaver; store: BaseStore } }`.
- `CoreOverrides += { checkpointer?: BaseCheckpointSaver; store?: BaseStore }`.
- W tej fazie domyślnie `new MemorySaver()` i `new InMemoryStore()`, a `pool: null`.
- `conversationAgent = createSupportAgent({ ...te same zależności, checkpointer })`. `supportAgent` zostaje bez checkpointera.
- Komentarze `:34` i `:53` opisują nowy stan.

#### 3. Serwis rozmowy

**File**: `src/api/conversations/conversations.service.ts`

**Intent**: Strumień idzie przez `conversationAgent` z `threadId`, który już liczy serwis dla lease (`:42`), więc lease i checkpointer blokują i zapisują ten sam wątek.

**Contract**: `streamSupportAgent({ agent: conversationAgent, … }, message, { …, threadId })`. Log zakończenia dalej nie ma `thread_id` (test `tests/unit/api/conversations.service.test.ts:151`).

#### 4. Testy pamięci

**File**: `tests/graph/support-agent.test.ts`, `tests/unit/agents/run-config.test.ts`, `tests/unit/agents/support-stream.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/composition.test.ts`

**Intent**: Testy najpierw padają, potem przechodzą. Sprawdzają zachowanie, nie snapshot stanu (antywzorzec z `context/foundation/test-plan.md:63`).

**Contract**: testy:
- `buildSupportRunConfig` z `threadId` ma `configurable.thread_id`, a bez niego nie ma klucza `configurable`;
- dwie tury `streamSupportAgent` na jednym `threadId` z `MemorySaver`: model w drugiej turze dostaje obie wiadomości użytkownika, a `agent.graph.getState(cfg)` ma historię obu tur;
- HTTP: dwie wiadomości do `c1` od tego samego użytkownika: druga tura widzi pierwszą; inny `x-user-id` albo inny tenant z tym samym `c1` widzi pusty wątek;
- druga tura na tym samym wątku po pierwszej, która doszła do limitu wywołań modelu, nie kończy się od razu limitem (zerowanie z `src/middleware/run-limit-reset.ts:17`, ustalenie 30);
- `POST /v1/chat` dwa razy pod rząd działa bez błędu checkpointera;
- `createCore` z `testEnv()` ma `persistence.pool === null`, a `conversationAgent` ma checkpointer;
- przerwanie biegu w trakcie narzędzia (`AbortController` w narzędziu testowym, `MemorySaver`), potem druga tura na tym samym wątku: historia przekazana modelowi w drugiej turze ma dla każdego `tool_call_id` z `AIMessage` odpowiadający `ToolMessage`.

#### 5. Naprawa niedomkniętych `tool_calls` (warunkowo)

**File**: `src/middleware/dangling-tool-calls.ts` (nowy), `src/agents/support/support.agent.ts`, `tests/unit/middleware/dangling-tool-calls.test.ts`

**Intent**: Robimy tylko wtedy, gdy ostatni test z punktu 4 pada na obecnym kodzie. Middleware domyka niedokończone wywołania narzędzi, żeby dostawca nie odrzucił historii. Jeśli test przechodzi bez naprawy, zapisz to w ustaleniach (punkt 6) i pomiń ten punkt.

**Contract**: `danglingToolCallsMiddleware()` z `createMiddleware`, hak `beforeAgent`. Dla każdego `AIMessage` z `tool_calls`, którego `tool_call_id` nie ma `ToolMessage`, wstawia `ToolMessage({ tool_call_id, name, content: "Wywołanie przerwane przed wynikiem.", status: "error" })` zaraz po tym `AIMessage`. Stoi w stosie middleware przed limitami. Test jednostkowy sprawdza, że pełna historia zostaje bez zmian.

#### 6. Ustalenia

**File**: `docs/plan-implementacji/ustalenia.md`

**Intent**: Zapisać sprawdzone fakty, żeby kolejne wycinki ich nie odkrywały.

**Contract**: nowe wiersze:
- checkpointer bez `configurable` rzuca błąd (`pregel/index.js:1124`), stąd dwa agenty;
- wynik testu przerwania w narzędziu (czy historia zostaje niedomknięta i jak ją naprawiono).

Korekta wiersza 8: `ReactAgent.d.ts:297` zamiast `:299`.

### Success Criteria:

#### Automated Verification:

- Testy pamięci z punktu 4 najpierw padają, potem przechodzą: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run dev`, potem dwa `curl -N` do `/v1/conversations/c1/messages`: pierwszy mówi „mam na imię Ola”, drugi pyta „jak mam na imię?”. Druga odpowiedź zna imię. Wynik w `plan.md`.

**Implementation Note**: Po zielonej bramce zatrzymaj się na sprawdzenie ręczne przed fazą 2.

---

## Phase 2: Fundament Postgresa

### Overview

Pula ze `statement_timeout`, migracja `001_app_tables`, `setupDatabase` ze skryptem `db:setup`, Testcontainers i pierwsze testy integracyjne w CI. Rdzeń jeszcze z tego nie korzysta.

### Changes Required:

#### 1. Zależności i Node

**File**: `package.json`, `package-lock.json`, `docs/plan-implementacji/README.md`

**Intent**: Testcontainers do testów integracyjnych i dolna granica Node, której wymaga.

**Contract**:
- devDependency `"@testcontainers/postgresql": "12.2.2"` (dokładna wersja);
- `engines.node: ">=22.22"`;
- Tech Stack w `README.md:9`: `Node ≥ 22.22`.

`.nvmrc` zostaje `22`.

#### 2. Pula i trwałość

**File**: `src/memory/postgres.ts` (nowy)

**Intent**: Jedno miejsce tworzenia puli, checkpointera i store, z limitem czasu zapytań (zadania 4.1 i 11.27).

**Contract**:

```ts
function pgPoolConfig(databaseUrl: string, options: { statementTimeoutMs: number }): pg.PoolConfig;
// { connectionString, max: 10, application_name: "langchain-agent-template", idleTimeoutMillis: 30_000, statement_timeout }
function createPgPool(databaseUrl: string, options: { statementTimeoutMs: number }): pg.Pool;
function createPostgresCheckpointer(pool: pg.Pool): PostgresSaver; // new PostgresSaver(pool)
function createPostgresStore(databaseUrl: string, options: { statementTimeoutMs: number }): PostgresStore;
// new PostgresStore({ connectionOptions: pgPoolConfig(...), ensureTables: false })
function setupDatabase(env: { DATABASE_URL: string; EMBEDDING_DIMENSIONS: number; DB_STATEMENT_TIMEOUT_MS: number }): Promise<{ applied: string[] }>;
// runMigrations + checkpointer.setup() + store.setup(), then closes store and pool
```

#### 3. Migracje

**File**: `src/memory/migrations.ts` (nowy)

**Intent**: Pełna migracja `001_app_tables` z zadania 4.1 w jednej transakcji z blokadą doradczą.

**Contract**:
- `interface Migration { id: string; up(options: { embeddingDimensions: number }): string }`.
- `MIGRATIONS = ["001_app_tables"]`.
- `runMigrations(pool, { embeddingDimensions }): Promise<string[]>` zwraca nowo zastosowane id.
- Kolejność w transakcji: `SET LOCAL statement_timeout = 0`, potem `pg_advisory_xact_lock(724501)`, potem `schema_migrations`.
- SQL jak w `etap-04-postgres.md:28-41`.
- Wymiar wektora wstawiony po sprawdzeniu `Number.isInteger`.

#### 4. Skrypt `db:setup`

**File**: `scripts/db-setup.ts` (nowy)

**Intent**: `npm run db:setup` przygotowuje bazę i wypisuje zastosowane migracje.

**Contract**: wczytuje env przez `loadEnv`, woła `setupDatabase` i wypisuje `{ applied }` jako JSON. Przy błędzie kończy się kodem 1.

#### 5. Testcontainers i testy integracyjne

**File**: `tests/integration/support/postgres.ts`, `tests/integration/support/global-setup.ts` (nowe), `vitest.config.ts`, `tests/integration/migrations.test.ts`, `tests/integration/postgres-pool.test.ts`, `tests/integration/checkpointer.test.ts`

**Intent**: Jeden kontener `pgvector/pgvector:pg17` na przebieg, przekazany testom przez `provide`/`inject`. Testy sprawdzają migracje, limit czasu i trwałość checkpointu między pulami.

**Contract**:
- `startPostgres(): Promise<{ url: string; stop(): Promise<void> }>`.
- `globalSetup` w projekcie `integration` daje `provide("databaseUrl", url)` i zatrzymuje kontener w teardown. Deklaracja typu `ProvidedContext` dla `databaseUrl`.
- Testy:
  - `runMigrations` dwa razy: za drugim razem `[]`;
  - `atttypmod` kolumny `kb_chunks.embedding` równa się `1536`;
  - `runMigrations` przechodzi na puli z `statementTimeoutMs: 500`;
  - pula z `statementTimeoutMs: 500`: `SELECT pg_sleep(2)` kończy się błędem z `code: "57014"`, a następne `SELECT 1` na tej puli przechodzi;
  - `PostgresStore` z `pgPoolConfig(…, { statementTimeoutMs: 500 })`: `SHOW statement_timeout` na jego puli daje `500ms` (albo test `put`/`get` przechodzi, jeśli puli store nie da się odczytać; wybór zapisany w ustaleniach);
  - checkpointer, jak w 4.1 krok 2:
    1. agent z `fakeModel()` i `PostgresSaver` na puli A wykonuje turę;
    2. nowa pula B, nowy saver i nowy agent: `graph.getState(cfg)` ma 2 wiadomości;
    3. po `deleteThread` stan jest pusty;
  - `setupDatabase` dwa razy: za drugim razem `applied: []`.

#### 6. CI

**File**: `.github/workflows/ci.yml`

**Intent**: Testy integracyjne w każdym PR z kodem (zadanie 4.1 krok 6).

**Contract**: job `integration`:
- `needs: check`;
- ten sam warunek pominięcia dla zmian tylko w dokumentacji co `check`;
- `actions/setup-node` z `node-version-file: .nvmrc`;
- kroki `npm ci` i `npm run test:integration`.

Runner `ubuntu-latest` ma Dockera.

### Success Criteria:

#### Automated Verification:

- Testy integracyjne z punktu 5 najpierw padają, potem przechodzą: `npm run test:integration`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- `npm run db:up && npm run db:setup` wypisuje `applied: ["001_app_tables"]`, a drugi raz `[]`. Wynik w `plan.md`.
- Job `integration` jest zielony w PR.

**Implementation Note**: Po zielonej bramce zatrzymaj się na sprawdzenie ręczne przed fazą 3.

---

## Phase 3: Lease i idempotencja

### Overview

Port `IdempotencyStore`, adaptery pg dla lease i idempotencji, adapter idempotencji w pamięci oraz kontrakty uruchamiane na obu implementacjach.

### Changes Required:

#### 1. Port idempotencji

**File**: `src/ports/idempotency-store.ts` (nowy)

**Intent**: Kontrakt magazynu dla interceptora z S-06 (zadanie 4.3).

**Contract**:

```ts
type IdempotencyBegin =
  | { kind: "new" } | { kind: "in_progress" } | { kind: "mismatch" }
  | { kind: "completed"; statusCode: number; response: unknown };
interface IdempotencyStore {
  begin(tenantId: string, key: string, requestHash: string): Promise<IdempotencyBegin>;
  complete(tenantId: string, key: string, statusCode: number, response: unknown): Promise<void>;
  abandon(tenantId: string, key: string): Promise<void>; // deletes only in_progress
}
const IDEMPOTENCY_TTL_MS = 86_400_000;
```

#### 2. Adaptery

**File**: `src/adapters/in-memory-idempotency-store.ts`, `src/adapters/pg-thread-lease.ts`, `src/adapters/pg-idempotency-store.ts` (nowe)

**Intent**:
- Adapter w pamięci leży w `src/adapters/`, jak `InMemoryThreadLease`, bo tryb `memory` w `createCore` go używa, a `src/` nie importuje z `tests/` (decyzja z S-03, `context/archive/2026-12-05-streamed-conversation/plan.md:119-130`).
- Adaptery pg używają SQL z zadania 4.3.

**Contract**:
- `class InMemoryIdempotencyStore implements IdempotencyStore { constructor(now?: () => number) }`.
- `class PgThreadLease implements ThreadLease { constructor(pool: pg.Pool) }`:
  - `acquire`: `INSERT … ON CONFLICT (thread_id) DO UPDATE … WHERE thread_leases.expires_at < now() RETURNING owner`, z `owner = randomUUID()`;
  - `release`: `DELETE … WHERE thread_id = $1 AND owner = $2`; drugie wywołanie nic nie robi.
- `class PgIdempotencyStore implements IdempotencyStore { constructor(pool: pg.Pool) }`, `begin` w trzech krokach:
  1. usuń wpis starszy niż TTL;
  2. `INSERT … ON CONFLICT DO NOTHING RETURNING key` daje `new`;
  3. jeśli nic nie wstawiono, odczytaj wpis: inny `request_hash` daje `mismatch`, w przeciwnym razie `in_progress` albo `completed`.
- `response` zapisywane jako `jsonb`.

#### 3. Kontrakty i testy

**File**: `tests/support/contracts/thread-lease.contract.ts`, `tests/support/contracts/idempotency-store.contract.ts` (nowy), `tests/unit/adapters/in-memory-idempotency-store.test.ts` (nowy), `tests/integration/pg-lease-idempotency.test.ts` (nowy)

**Intent**: Te same przypadki na obu implementacjach. Wyścig sprawdza tylko test z `Promise.all`, nie wywołanie sekwencyjne (`context/foundation/test-plan.md:61`).

**Contract**:
- Kontrakt lease dostaje szósty przypadek: dwa równoległe `acquire` tego samego wątku dają dokładnie jeden uchwyt.
- `describeIdempotencyContract(name, factory)`:
  - `new`, potem `in_progress`;
  - po `complete(…, 200, { a: 1 })` wynik to `{ kind: "completed", statusCode: 200, response: { a: 1 } }`;
  - inny hash daje `mismatch`;
  - po `abandon` znowu `new`;
  - `abandon` po `complete` nie usuwa wpisu;
  - ten sam klucz u innego tenanta daje `new`;
  - dwa równoległe `begin` dają dokładnie jedno `new`.
- Test pg czyści tabele przed każdym przypadkiem.
- Wpis starszy niż TTL: w pamięci przez `now`, w pg przez `UPDATE created_at` w teście.

### Success Criteria:

#### Automated Verification:

- Kontrakty najpierw padają, potem przechodzą na obu implementacjach: `npm test && npm run test:integration`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

**Implementation Note**: Faza nie ma sprawdzenia ręcznego; po zielonej bramce przejdź do fazy 4.

---

## Phase 4: Przełącznik i trwałość w rdzeniu

### Overview

`PERSISTENCE` i `DB_STATEMENT_TIMEOUT_MS` w env. `createCore` w trybie `postgres` tworzy pulę, `PostgresSaver`, `PostgresStore` i adaptery pg. `close()` zamyka je w dobrej kolejności, a `/v1/ready` sprawdza bazę. Test pokazuje rozmowę po restarcie.

### Changes Required:

#### 1. Env

**File**: `src/config/env.ts`, `.env.example`, `tests/support/test-env.ts`, `tests/unit/config/env.test.ts`

**Intent**: Wybór trwałości bez możliwości przypadkowego trybu w pamięci na produkcji.

**Contract**:
- `PERSISTENCE: z.enum(["memory", "postgres"]).default("postgres")`.
- `DB_STATEMENT_TIMEOUT_MS: int(100).default(15000)`.
- `DATABASE_URL` opcjonalny w schemacie.
- `superRefine`:
  - `PERSISTENCE=postgres` bez `DATABASE_URL` daje błąd na ścieżce `DATABASE_URL`;
  - `PERSISTENCE=memory` przy `NODE_ENV=production` daje błąd na ścieżce `PERSISTENCE`.
- `testEnvSource` dostaje `PERSISTENCE: "memory"`.
- `.env.example` opisuje obie zmienne.
- Komentarz przy `SEED_TENANT_ID` nie mówi już „until S-04”.
- Testy:
  - domyślnie `postgres` i `15000`;
  - `DB_STATEMENT_TIMEOUT_MS=50` daje błąd;
  - `postgres` bez adresu daje błąd;
  - `memory` w produkcji daje błąd;
  - `memory` bez adresu w `development` przechodzi.

#### 2. Trwałość w `createCore`

**File**: `src/composition.ts`, `tests/unit/composition.test.ts`

**Intent**: Tryb `postgres` daje trwałą pamięć, lease i idempotencję. Tryb `memory` daje to samo w procesie.

**Contract**:
- `CorePorts += { idempotency: IdempotencyStore }`.
- `CoreOverrides += { idempotency?: IdempotencyStore }`.
- Tryb `postgres`, dla każdego zasobu bez nadpisania:
  - `pool = createPgPool(env.DATABASE_URL, { statementTimeoutMs })`;
  - `checkpointer = createPostgresCheckpointer(pool)`;
  - `store = createPostgresStore(…)` i `await store.start()`;
  - `threadLease = new PgThreadLease(pool)`;
  - `idempotency = new PgIdempotencyStore(pool)`.
- Tryb `memory`: `MemorySaver`, `InMemoryStore`, `InMemoryThreadLease`, `InMemoryIdempotencyStore`, a `pool: null`.
- `close()` jak w Critical Implementation Details.
- Testy jednostkowe:
  - `memory` daje `pool === null` i adaptery w pamięci;
  - `close()` woła `stop()` i `end()` tylko na zasobach rdzenia (podstawione obiekty z licznikiem wywołań);
  - drugi `close()` nic nie robi.

#### 3. Gotowość

**File**: `src/api/health/health.controller.ts`, `tests/unit/api/health.test.ts`

**Intent**: Sonda gotowości widzi niedostępną bazę (obietnica z `context/archive/2026-12-03-nest-app-skeleton/plan.md:42,218`).

**Contract**:
- `GET /v1/ready`, gdy `core.persistence.pool !== null`: `SELECT 1`, a przy błędzie `AppError("UPSTREAM_UNAVAILABLE")` (503).
- Gdy `pool === null`, zwraca `{ status: "ready" }`.
- Usuń `biome-ignore` z `:10`.
- Testy:
  - tryb `memory` daje `200`;
  - pula, której `query` rzuca, daje `503` z kodem `UPSTREAM_UNAVAILABLE`.

#### 4. Testy integracyjne rdzenia

**File**: `tests/integration/core-persistence.test.ts` (nowy)

**Intent**: Dowód z ryzyka #6 (`context/foundation/test-plan.md:51,63`): nowy proces, ten sam checkpointer.

**Contract**:
- `createCore(env z PERSISTENCE=postgres i adresem kontenera, { models: { agent: fakeModel() … } })`:
  1. pierwsza tura `streamSupportAgent` na `conversationAgent`;
  2. `close()`;
  3. nowy `createCore`, druga tura na tym samym `threadId`;
  4. model w drugiej turze dostaje obie wiadomości użytkownika.
- `core.ports.threadLease` to `PgThreadLease`: dwa `acquire` z dwóch rdzeni na jednej bazie dają jeden uchwyt.
- Po `close()` pula jest zamknięta (`pool.ended === true`).
- Przed testami `setupDatabase`.

#### 5. Ustalenia i dokumentacja

**File**: `docs/plan-implementacji/ustalenia.md`, `context/foundation/test-plan.md`

**Intent**: Zapisać korektę 11.27 i uzupełnić przepis testu z S-04.

**Contract**:
- Wiersz w `ustalenia.md`: `PostgresStore` przyjmuje `PoolConfig` (`store/index.js:28`), więc `statement_timeout` idzie w konfiguracji, nie w `options=-c` adresu.
- `test-plan.md`:
  - przepis 6.4 (`:130-132`, dziś „TBD”) opisuje test restartu z punktu 4;
  - status warstwy integracyjnej przestaje być „none yet” (`:88`).

### Success Criteria:

#### Automated Verification:

- Testy env, rdzenia, gotowości i integracyjne z punktów 1–4 najpierw padają, potem przechodzą: `npm test && npm run test:integration`
- Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- `npm run db:up && npm run db:setup && npm run dev` z `PERSISTENCE=postgres`: wiadomość „mam na imię Ola”, restart aplikacji, potem „jak mam na imię?”. Odpowiedź zna imię. Wynik w `plan.md`.
- `docker compose stop postgres`, potem `curl localhost:3000/v1/ready` daje `503`. Wynik w `plan.md`.
- `NODE_ENV=production PERSISTENCE=memory npm run dev` kończy się błędem konfiguracji na `PERSISTENCE`.

**Implementation Note**: Po zielonej bramce zatrzymaj się na sprawdzenie ręczne.

---

## Testing Strategy

### Unit Tests:

- Config biegu z `threadId` i bez niego.
- Dwie tury na `MemorySaver` w grafie i przez HTTP.
- Izolacja użytkowników i tenantów.
- Zerowanie liczników limitów w drugiej turze.
- Przerwanie w trakcie narzędzia i druga tura.
- `/v1/chat` bez checkpointera.
- Reguły env (`PERSISTENCE`, `DB_STATEMENT_TIMEOUT_MS`, `DATABASE_URL`).
- Tryby `createCore` i kolejność `close()`.
- `/v1/ready` z pulą i bez niej.
- Kontrakty lease i idempotencji na adapterach w pamięci, z wyścigiem `Promise.all`.

### Integration Tests:

- Migracje: drugie uruchomienie daje `[]`, wymiar wektora równa się `1536`, migracje przechodzą przy `statement_timeout`.
- `57014` przy `pg_sleep` dłuższym niż limit, a potem pula dalej działa.
- `PostgresSaver` między dwiema pulami i `deleteThread`.
- Kontrakty lease i idempotencji na adapterach pg, z wyścigiem.
- Rozmowa po restarcie rdzenia i lease między dwoma rdzeniami.

### Manual Testing Steps:

1. Dwie wiadomości w trybie `memory` (faza 1).
2. `db:up` i dwa razy `db:setup` (faza 2).
3. Rozmowa przez restart w trybie `postgres`, `/v1/ready` przy zatrzymanej bazie i błąd `memory` na produkcji (faza 4).

## Performance Considerations

- Pula ma `max: 10`. `PostgresStore` ma własną pulę, więc aplikacja trzyma do dwóch pul na proces.
- Historia rośnie bez limitu do czasu przycinania (zadania 5.3, 11.23). To świadome ograniczenie wycinka.

## Migration Notes

- Nowa baza: `npm run db:up && npm run db:setup`. Migracja jest idempotentna.
- Istniejące środowiska lokalne bez bazy ustawiają `PERSISTENCE=memory` w `.env`. Domyślny `postgres` wymaga `DATABASE_URL` i bazy po `db:setup`.
- Wycofanie: `PERSISTENCE=memory` poza produkcją. Tabele zostają, nic ich nie usuwa.

## References

- Research: `context/changes/persistent-conversation-memory/research.md`
- Zadania: `docs/plan-implementacji/etap-04-postgres.md` (4.1, 4.3), `etap-11-uzupelnienia-ogloszenia.md:1865-1915` (11.27), `etap-02-domena-porty-watki.md:99-123` (2.3)
- Etap 6: `docs/PLAN-ALTERNATYWNY.md:94-101`; wycinek S-04: `context/foundation/roadmap.md`
- Wzorzec portu, adaptera i kontraktu: `context/archive/2026-12-05-streamed-conversation/plan.md:111-164`
- Ryzyka testów: `context/foundation/test-plan.md:51,61,63`
- Ustalenia 8, 17, 30, 66: `docs/plan-implementacji/ustalenia.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Pamięć rozmowy w procesie

#### Automated

- [x] 1.1 Testy pamięci z punktu 4 najpierw padają, potem przechodzą: `npm test` — e0729ab
- [x] 1.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — e0729ab

#### Manual

- [ ] 1.3 `npm run dev`, potem dwa `curl -N` do `/v1/conversations/c1/messages`: druga odpowiedź zna imię z pierwszej

### Phase 2: Fundament Postgresa

#### Automated

- [x] 2.1 Testy integracyjne z punktu 5 najpierw padają, potem przechodzą: `npm run test:integration` — bb2db4f
- [x] 2.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — bb2db4f

#### Manual

- [ ] 2.3 `npm run db:up && npm run db:setup` wypisuje `applied: ["001_app_tables"]`, a drugi raz `[]`
- [ ] 2.4 Job `integration` jest zielony w PR

### Phase 3: Lease i idempotencja

#### Automated

- [x] 3.1 Kontrakty najpierw padają, potem przechodzą na obu implementacjach: `npm test && npm run test:integration` — 4c0f74a
- [x] 3.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 4c0f74a

### Phase 4: Przełącznik i trwałość w rdzeniu

#### Automated

- [x] 4.1 Testy env, rdzenia, gotowości i integracyjne z punktów 1–4 najpierw padają, potem przechodzą: `npm test && npm run test:integration` — 96cc0a6
- [x] 4.2 Bramka zielona: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 96cc0a6

#### Manual

- [ ] 4.3 Rozmowa przez restart aplikacji w trybie `postgres` pamięta imię
- [ ] 4.4 `docker compose stop postgres`, potem `/v1/ready` daje `503`
- [ ] 4.5 `NODE_ENV=production PERSISTENCE=memory` kończy się błędem konfiguracji na `PERSISTENCE`
