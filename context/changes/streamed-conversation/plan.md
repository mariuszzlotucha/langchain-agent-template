# Rozmowa ze strumieniem SSE (S-03) — plan implementacji

## Overview

Nowy endpoint `POST /v1/conversations/:conversationId/messages` uruchamia agenta wsparcia i strumieniuje przez SSE zdarzenia `tool_call`, `tool_result`, `token`, `progress`, `final`, `error` i `done`.

Przed otwarciem strumienia endpoint:
- sprawdza rolę `support:agent`;
- bierze lease wątku rozmowy.

Bez lease klient dostaje zwykłe `409 THREAD_BUSY` jako JSON. Zamknięcie połączenia przez klienta przerywa bieg przez `signal` i zwalnia lease. Zamknięcie aplikacji przerywa wszystkie aktywne biegi.

To wycinek S-03 `streamed-conversation` (`context/foundation/roadmap.md:201-213`): zadanie 7.4 (`docs/plan-implementacji/etap-07-api-nestjs.md:156-241`) przycięte do dzisiejszego kodu oraz z zadania 4.3 port `ThreadLease` z adapterem w pamięci. Ustalenia: `context/changes/streamed-conversation/research.md`.

## Current State Analysis

- `askSupportAgent` uruchamia agenta przez `invoke` (`src/agents/support/ask.ts:45-93`).
  - Koszt liczy `RunUsageCollector`; timeout mapuje `runTimeoutError`.
  - Przy błędzie loguje `chat run failed`.
  - Komentarz w `:43` zapowiada strumień w S-03.
- `buildSupportRunConfig` nie ustawia `configurable.thread_id` (`src/agents/support/run-config.ts:21-36`). Agent nie ma checkpointera (`src/composition.ts:44`).
- `finalizeSupportAnswer` bierze `structuredResponse`, a bez niego ostatni `AIMessage` tury z ostrzeżeniem `NO_STRUCTURED_RESPONSE` (`src/agents/support/finalize.ts:20-33`).
- `Core` nie ma `ports`; `tickets` leży bezpośrednio na `Core` (`src/composition.ts:34-58`). `CoreOverrides` ma `tickets`, ale nie ma lease.
- `src/memory/thread-id.ts:1-2` ma tylko `ID_SEGMENT`. Nie ma `threadIds`.
- Kody błędów:
  - `AppErrorCode` ma `THREAD_BUSY` (409), `RUN_ABORTED` (499), `RUN_TIMEOUT` (504), `FORBIDDEN` (403) i `VALIDATION_FAILED` (`src/errors/app-error.ts:5-40`).
  - `toAppError` mapuje tylko `name === "AbortError"` na `RUN_ABORTED` (`:126`).
- `assertRole(identity, role)` istnieje (`src/api/common/auth/assert-role.ts:5`), ale nikt go nie woła. `ROLES.supportAgent = "support:agent"` jest w `src/domain/identity.ts:2-6`.
- `TEST_IDENTITY.roles` jest puste (`tests/support/test-identity.ts:10-15`), więc domyślne `authHeaders()` nie wysyła roli.
- `AppExceptionFilter` po wysłaniu nagłówków tylko loguje i woła `res.end()` (`src/api/common/filters/app-exception.filter.ts:49-57`).
- `CoreLifecycle` ma tylko `onApplicationShutdown` → `core.close()` (`src/api/core.module.ts:12-19`).
- Testy API:
  - Leżą w `tests/unit/api/`.
  - Używają `startTestApp({ core?: CoreOverrides })` i natywnego `fetch` (`tests/support/http-app.ts:23`).
  - Nie ma supertest ani `tests/fakes/` z kodem.

## Desired End State

- `curl -N -X POST localhost:3000/v1/conversations/c1/messages` z poprawnymi nagłówkami i rolą `support:agent` dostaje `200 text/event-stream`. Dla pytania o ticket przychodzą kolejno `tool_call` (`get_ticket`), `tool_result` (`ok: true`), `final` i `done`.
  - `final.data` to `{ answer, needsHuman, warnings }` z `structuredResponse`, bez ostrzeżenia `NO_STRUCTURED_RESPONSE`.
  - W zdarzeniach nie ma tekstu „Returning structured response”.
- Druga wiadomość do tej samej rozmowy tego samego użytkownika w trakcie biegu dostaje `409 { error: { code: "THREAD_BUSY" } }` jako JSON. Strumień się nie otwiera.
- Brak roli `support:agent` daje `403 FORBIDDEN` jako JSON. Model nie jest wołany, a lease zostaje wolny.
- Pusta wiadomość, wiadomość dłuższa niż `MAX_INPUT_CHARS` albo `conversationId` spoza `ID_SEGMENT` dają `400 VALIDATION_FAILED`.
- Zamknięcie połączenia przez klienta:
  - przerywa bieg (`signal.aborted`);
  - zwalnia lease;
  - nie powoduje kolejnych zapisów do odpowiedzi;
  - zostawia log zakończenia z `outcome: "RUN_ABORTED"`.
- Zamknięcie aplikacji kończy aktywny strumień zdarzeniem `error` z kodem `RUN_ABORTED`, a potem `done`.
- Przekroczenie `RUN_TIMEOUT_MS` kończy strumień zdarzeniem `error` z kodem `RUN_TIMEOUT`.
- Błąd dostawcy kończy strumień zdarzeniem `error` z kodem i `requestId`, a potem `done`. Nie ma stałej formułki przeprosin (R13).
- `POST /v1/chat` działa jak dziś.
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona.

### Key Discoveries:

- `structuredResponse` to kanał `UntrackedValue`, który nigdy nie trafia do checkpointu (`node_modules/langchain/dist/agents/annotation.js:71`). Odpowiedź końcową trzeba brać z elementu `["updates", { model_request: { structuredResponse } }]` strumienia, nie z `getState`.
- Przy `toolStrategy` węzeł `model_request` dokłada `AIMessage` „Returning structured response: {…}” (`node_modules/langchain/dist/agents/nodes/AgentNode.js:405`). Tryb `messages` emituje go jako całą wiadomość. `token` powstaje więc tylko z `AIMessageChunk`.
- Przerwany strumień rzuca `signal.reason`, gdy to `Error`, a dla napisu `new Error(reason)` (`node_modules/@langchain/core/dist/utils/signal.js:10-33`). Przerwania trzeba więc robić z `new DOMException(…, "AbortError")`, a rdzeń i tak normalizuje błąd po `signal.aborted`.
- `agent.stream(…)` zwraca `Promise<IterableReadableStream>` (`node_modules/langchain/dist/agents/ReactAgent.d.ts:176`): `for await (const chunk of await agent.stream(…))`.
- Rozłączenie klienta wykrywa tylko `res.on("close")` z `res.writableFinished === false` (ustalenie 13, `docs/plan-implementacji/ustalenia.md:21`). Potwierdzone próbą na Express 5.3.0; `res.write` po zamknięciu zwraca `false` i nie rzuca.
- W `updates` są też klucze węzłów middleware, np. `"ModelCallLimitMiddleware.after_model"`. Mapują się na `[]`.
- Nest wywołuje `beforeApplicationShutdown` przed zamknięciem serwera HTTP (`node_modules/@nestjs/core/nest-application-context.js:164-167`).
- `fakeModel()` nie strumieniuje: emituje całe `AIMessage` (`@langchain/core/dist/testing/fake_model_builder.js`). Testy na `fakeModel()` nie dostaną zdarzeń `token`.

## What We're NOT Doing

- Checkpointer, `configurable.thread_id`, pamięć rozmowy, `MemorySaver` i `PostgresSaver`: S-04.
- Lease w Postgresie i `IdempotencyStore` z zadania 4.3: S-04. Interceptor idempotencji (7.3): S-06.
- HITL, `request_refund`, `toPendingApprovals` i `getPendingApprovals` (5.4). Nie ma też kroku `APPROVAL_PENDING` w serwisie. Zostaje tylko mapowanie `__interrupt__` → `approval_required` w `mapStreamChunk`, sprawdzone testem jednostkowym na kształcie z próby.
- Narzędzie bazy wiedzy, `citations` w `final`, `GUARDRAIL_TEXTS`. Testy z planu 7.4 na `zwroty.md` i `tooLong` zastępują testy na `get_ticket` i walidacji długości.
- Zmiany w `POST /v1/chat`, w tym przerywanie go po rozłączeniu (F7 z `first-model-reply`).
- `GET` i `DELETE` rozmowy, zatwierdzenia (7.5).
- Rate limit (10.4, S-10), zdarzenie `usage`, metryki HTTP, canary (etap 11).
- Przeniesienie `tickets` do `core.ports`. `ports` dostaje tylko `threadLease`.
- supertest. Testy zostają na `fetch`.

## Implementation Approach

Rdzeń bez frameworka dostaje port lease, `threadIds` i funkcję `streamSupportAgent` obok `askSupportAgent`. Funkcja oddaje surowe elementy strumienia przez callback i zwraca `SupportTurn`; koszt i mapowanie timeoutu działają jak w `askSupportAgent`.

Warstwa Nest dostaje trzy klocki bez stanu biznesowego, testowane osobno:
- `mapStreamChunk`: element strumienia → zdarzenia SSE;
- `SseWriter`: nagłówki, heartbeat, wykrywanie rozłączenia;
- `ActiveRuns`: rejestr biegów do przerwania przy zamknięciu aplikacji.

`ConversationsService` składa je w kolejności: rola → lease → SSE → bieg → `final` albo `error` → `done` → zwolnienie lease.

Każda faza kończy się zieloną bramką i commitem. Testy powstają przed kodem (krok „najpierw FAIL”).

## Critical Implementation Details

- **Kolejność w `streamMessage`.**
  - Wszystko, co ma dać kod HTTP inny niż 200 (`FORBIDDEN`, `VALIDATION_FAILED`, `THREAD_BUSY`), dzieje się przed `writer.open()`. Po wysłaniu nagłówków filtr wyjątków umie już tylko zamknąć odpowiedź.
  - Blok `try/finally`, który zwalnia lease, zaczyna się zaraz po udanym `acquire`. Wyjątek z `writer.open()` też zwalnia lease.
- **Przerwanie a narzędzie w tle.** Strumień rzuca ok. 100 ms po przerwaniu, ale narzędzie może biec dalej z przerwanym `runtime.signal`. Lease zwalnia się wcześniej. Dziś jedyne narzędzie (`get_ticket`) tylko czyta. Zanotuj to w komentarzu przy zwalnianiu lease, bo narzędzia ze skutkami ubocznymi (5.4) muszą sprawdzać `runtime.signal`.

## Phase 1: Lease i identyfikatory wątków

### Overview

Rdzeń dostaje port `ThreadLease`, adapter w pamięci, wspólny kontrakt testów (do użycia przez adapter pg w S-04), `threadIds.conversation` i `core.ports.threadLease`.

### Changes Required:

#### 1. Port lease

**File**: `src/ports/thread-lease.ts`

**Intent**: Interfejs wyłącznej dzierżawy wątku z TTL, wspólny dla adaptera w pamięci (S-03) i Postgres (S-04).

**Contract**: Sygnatury z zadania 4.3 (`etap-04-postgres.md:138-139`):
```ts
export interface LeaseHandle { release(): Promise<void> }
export interface ThreadLease { acquire(threadId: string, ttlMs: number): Promise<LeaseHandle | null> }
```

#### 2. Adapter w pamięci

**File**: `src/adapters/in-memory-thread-lease.ts`

**Intent**: Produkcyjny adapter dla jednego procesu. Leży w `src/adapters/`, a nie w `tests/fakes/` jak w 4.3, bo używa go `createCore`, a `src` nie może importować z `tests` (`tests/unit/architecture.test.ts:68-75`).

**Contract**:
- `class InMemoryThreadLease implements ThreadLease`, z opcjonalnym `now: () => number` w konstruktorze (domyślnie `Date.now`).
- Wpis to `{ owner: randomUUID(), expiresAt }`. `acquire` nadpisuje tylko wygasły wpis.
- `release` usuwa wpis tylko wtedy, gdy `owner` się zgadza. Drugie `release` tego samego uchwytu nic nie robi.

#### 3. Kontrakt lease i jego test

**Files**: `tests/support/contracts/thread-lease.contract.ts`, `tests/unit/adapters/in-memory-thread-lease.test.ts`

**Intent**: Jeden zestaw przypadków z 4.3 (`etap-04-postgres.md:168-172`), uruchamiany teraz na adapterze w pamięci, a w S-04 na pg.

**Contract**: `describeThreadLeaseContract(name: string, factory: () => Promise<ThreadLease>): void`. Przypadki:
- drugi `acquire` tego samego wątku → `null`;
- inny wątek → uchwyt;
- po `release` → `acquire` się udaje;
- po wygaśnięciu (`ttlMs: 50`, odczekaj 80 ms) → `acquire` się udaje;
- `release` starego uchwytu po przejęciu przez nowego właściciela nie zwalnia nowego lease.

#### 4. `threadIds.conversation`

**File**: `src/memory/thread-id.ts`

**Intent**: Identyfikator wątku rozmowy z zadania 2.3 (`etap-02-domena-porty-watki.md:99-123`), z jednym źródłem kształtu dla lease teraz i checkpointera w S-04.

**Contract**:
- `threadIds.conversation(identity: Pick<Identity, "tenantId" | "userIdHash">, conversationId: string): string` → `conv:${tenantId}:${userIdHash}:${conversationId}`.
- `conversationId` spoza `ID_SEGMENT` rzuca `AppError("VALIDATION_FAILED", …)`.
- Surowy `userId` nigdy nie trafia do identyfikatora (`docs/plan-implementacji/zasady.md:21`).
- Test w `tests/unit/memory/thread-id.test.ts`: kształt, różni użytkownicy → różne identyfikatory, `a:b` → błąd.

#### 5. `core.ports.threadLease`

**Files**: `src/composition.ts`, `tests/unit/composition.test.ts`

**Intent**: Lease dostępny dla API i nadpisywalny w testach (RF1 bierze lease z testu przez `app.core.ports.threadLease`).

**Contract**:
- `interface CorePorts { readonly threadLease: ThreadLease }`, `Core.ports: CorePorts`.
- `CoreOverrides.threadLease?: ThreadLease`, domyślnie `new InMemoryThreadLease()`.
- Test: override trafia do `core.ports.threadLease`; bez override jest `InMemoryThreadLease`.

### Success Criteria:

#### Automated Verification:

- Testy kontraktu lease, `threadIds` i kompozycji przechodzą, po wcześniejszym FAIL: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`
- Test architektury przechodzi bez wyjątków dla nowego adaptera: `npm test -- tests/unit/architecture.test.ts`

---

## Phase 2: Strumień agenta w rdzeniu

### Overview

`streamSupportAgent` w `src/agents/support/` uruchamia agenta przez `stream`. Oddaje każdy element przez callback i zwraca `SupportTurn` z odpowiedzią ze strumienia oraz kosztem. Przerwanie i timeout dają przewidywalne kody błędów.

### Changes Required:

#### 1. `streamSupportAgent`

**File**: `src/agents/support/stream.ts`

**Intent**: Wersja strumieniowa `askSupportAgent` z tą samą obsługą kosztu, logu `chat run failed` i timeoutu. Odpowiedź końcowa pochodzi ze strumienia, bo `structuredResponse` nie trafia do checkpointu.

**Contract**:
```ts
export type SupportStreamChunk = readonly ["updates" | "messages" | "custom", unknown];
export interface StreamSupportAgentOptions extends AskSupportAgentOptions {
  onChunk(chunk: SupportStreamChunk): void;
}
export function streamSupportAgent(
  deps: AskSupportAgentDeps, message: string, opts: StreamSupportAgentOptions,
): Promise<SupportTurn>;
```

Reguły:
- `for await (const chunk of await deps.agent.stream(input, { ...buildSupportRunConfig(…), streamMode: ["updates", "messages", "custom"] }))`.
- Z `["updates", { model_request }]` zbiera `model_request.structuredResponse` (ostatni) i wiadomości `model_request.messages`. Na końcu: `finalizeSupportAnswer({ messages, structuredResponse })`.
- Błąd: najpierw `runTimeoutError(opts.signal, error)`. Gdy po nim `opts.signal.aborted` i nie jest to timeout (powód nie jest `TimeoutError`), rzuca `AbortError`: `signal.reason`, gdy to `Error` o nazwie `AbortError`, w przeciwnym razie `new DOMException("Run aborted", "AbortError")`. Dzięki temu `toAppError` daje `RUN_ABORTED`, także dla `new Error("Abort")` z runnera pregel. Przed rzuceniem zamyka kolektor i loguje `chat run failed` jak `askSupportAgent`.
- Wyjątek z `onChunk` przerywa bieg jak każdy inny błąd.
- Komentarz w `ask.ts:43` („S-03 adds streaming here”) zmienia się na odnośnik do `stream.ts`.

#### 2. Testy `streamSupportAgent`

**File**: `tests/unit/agents/support-stream.test.ts`

**Intent**: Pokazać, że odpowiedź przychodzi ze strumienia, a kody błędów zależą od powodu przerwania.

**Contract**: Na `fakeModel()` i `createSupportAgent`, wzorem istniejących testów `askSupportAgent`:
- `get_ticket`, potem `support_answer` → `onChunk` dostał elementy `updates` z kluczami `model_request` i `tools` oraz `messages`. `answer` równa się tekstowi ze `support_answer`, `warnings` jest puste (regresja względem `getState`), a `modelCalls` równa się 2.
- Sygnał przerwany przez `new DOMException("x", "AbortError")` w trakcie biegu → `toAppError(error).code === "RUN_ABORTED"`.
- Sygnał przerwany napisem (`controller.abort("x")`) → też `RUN_ABORTED`.
- `AbortSignal.any([controller.signal, AbortSignal.timeout(…)])`, w którym pierwszy odpala timeout → `RUN_TIMEOUT`. To zamyka lukę F1 z `first-model-reply/reviews/impl-review.md:35-37`.
- Błąd modelu (fałszywy model rzuca) → błąd przechodzi, a log `chat run failed` ma kod.

### Success Criteria:

#### Automated Verification:

- Testy `streamSupportAgent` przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/agents/support-stream.test.ts`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

---

## Phase 3: Warstwa SSE

### Overview

Trzy klocki w `src/api/`, testowane bez aplikacji:
- mapowanie elementów strumienia na zdarzenia;
- zapis SSE z heartbeatem i wykrywaniem rozłączenia;
- rejestr aktywnych biegów.

### Changes Required:

#### 1. Zdarzenia i `mapStreamChunk`

**File**: `src/api/conversations/stream-events.ts`

**Intent**: Jedno miejsce, które decyduje, co z biegu widzi klient. Surowe wyniki narzędzi i odpowiedź strukturalna jako tekst nie przechodzą.

**Contract**: `SseEvent` z planu 7.4 (`etap-07-api-nestjs.md:168-178`), z dwiema zmianami:
- `approval_required` niesie lokalny typ `ApprovalRequired = { interruptId: string; toolName: string; allowedDecisions: string[] }`. Zadanie 5.4 podmieni go na `PendingApproval`.
- `final` niesie obecny `FinalAnswer`.

`function mapStreamChunk(chunk: SupportStreamChunk): SseEvent[]`, reguły:
- `messages`: tylko `AIMessageChunk` z `metadata.langgraph_node === "model_request"` i niepustym `.text` → `token`. Całe `AIMessage` i `ToolMessage` → `[]`.
- `updates.__interrupt__`: każde `actionRequests[i]` z pasującym `reviewConfigs` → `approval_required`. Kształt sprawdza Zod; zły kształt → `[]`.
- `updates.model_request.messages`: każde wywołanie narzędzia o nazwie innej niż `SUPPORT_ANSWER_TOOL` → `tool_call` z samą nazwą.
- `updates.tools.messages`: każda `ToolMessage` o nazwie innej niż `SUPPORT_ANSWER_TOOL` → `tool_result` z `ok: status !== "error"`.
- `custom`: payload, który przechodzi `z.object({ type: z.literal("progress"), stage: z.string().max(40), detail: z.string().max(200).optional() })` → `progress`.
- Inne węzły w `updates` (middleware) i wszystko inne → `[]`.

`function formatSseEvent(event: SseEvent, id: number): string` → `event: ${type}\nid: ${id}\ndata: ${json}\n\n`.

#### 2. `SseWriter`

**File**: `src/api/common/sse/sse-writer.ts`

**Intent**: Nagłówki SSE, heartbeat i wykrywanie rozłączenia według ustalenia 13, bez zależności od Nest.

**Contract**: `SseTarget` i `SseWriter` jak w planie 7.4 (`etap-07-api-nestjs.md:180-186`). Zachowanie:
- `open()` ustawia 200 i cztery nagłówki z `:199-203`, woła `flushHeaders()` i co `heartbeatMs` (domyślnie 15000) pisze `: ping\n\n`.
- `target.on("close")` przy `!writableFinished` ustawia `closed` i woła słuchaczy `onClientClose`.
- `send` po `closed` nic nie pisze. `close()` zatrzymuje heartbeat i woła `end()` tylko raz.
- `id` zdarzeń rośnie od 1.

#### 3. `ActiveRuns`

**File**: `src/api/common/active-runs.ts`

**Intent**: Rejestr kontrolerów biegów do przerwania przy zamknięciu aplikacji.

**Contract**:
- `register(controller): () => void` (funkcja wyrejestrowuje), `size`.
- `abortAll(reason: string)` woła `controller.abort(new DOMException(reason, "AbortError"))` dla każdego zarejestrowanego, żeby `toAppError` dał `RUN_ABORTED`, a nie `INTERNAL`.

#### 4. Testy klocków

**Files**: `tests/unit/api/stream-events.test.ts`, `tests/unit/api/sse-writer.test.ts`, `tests/unit/api/active-runs.test.ts`

**Intent**: Przypadki z planu 7.4 (`:223-228`) dopasowane do kształtów z prób (research, sekcja „API strumienia”).

**Contract**:
- **`mapStreamChunk`:**
  - `AIMessageChunk` z `model_request` → `token`;
  - całe `AIMessage` „Returning structured response: {…}” z `model_request` → `[]`;
  - `ToolMessage` w `messages` → `[]`;
  - `__interrupt__` z `request_refund` → `approval_required` z `toolName: "request_refund"` i `allowedDecisions: ["approve", "edit", "reject"]`;
  - `support_answer` odfiltrowane w `tool_call` i `tool_result`;
  - `ToolMessage` ze `status: "error"` → `ok: false`;
  - węzeł middleware → `[]`;
  - `custom` z błędnym kształtem → `[]`.
- **`formatSseEvent`:** dokładny tekst ramki.
- **`SseWriter`:**
  - na fałszywym `SseTarget` (`EventEmitter`): nagłówki i `flushHeaders`;
  - heartbeat z `vi.useFakeTimers()`;
  - `close` przy `writableFinished = false` → słuchacz i `closed`;
  - `close` przy `writableFinished = true` → bez słuchacza;
  - brak zapisów po zamknięciu.
- **`ActiveRuns`:** `abortAll` przerywa wszystkie z `reason.name === "AbortError"`; wyrejestrowany kontroler nie jest przerywany.

### Success Criteria:

#### Automated Verification:

- Testy `mapStreamChunk`, `SseWriter` i `ActiveRuns` przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/api`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

---

## Phase 4: Endpoint rozmowy

### Overview

`ConversationsService`, kontroler i moduł składają rdzeń i klocki SSE w endpoint. `CoreLifecycle` przerywa aktywne biegi przy zamknięciu aplikacji. Testy e2e i serwisu pokrywają RF1, RF3 i RF4.

### Changes Required:

#### 1. DTO i kontroler

**Files**: `src/api/conversations/dto.ts`, `src/api/conversations/conversations.controller.ts`

**Intent**: Walidacja wejścia przed serwisem (400 jako JSON) i przekazanie `Response` jako `SseTarget`.

**Contract**:
- `sendMessageBodySchema(maxChars)` z `message: z.string().trim().min(1).max(maxChars)`, jak `chatBodySchema` i pipe budowany z `MAX_INPUT_CHARS` w konstruktorze (`chat.controller.ts:13-21`).
- `conversationId` musi pasować do `ID_SEGMENT`, w przeciwnym razie `VALIDATION_FAILED`.
- `@Controller("conversations")`, `@Post(":conversationId/messages")`, `@Res() res: Response`, `@CurrentIdentity()`, `requestId = String(req.id)`.

#### 2. `ConversationsService.streamMessage`

**File**: `src/api/conversations/conversations.service.ts`

**Intent**: Jeden bieg rozmowy z lease, strumieniem i sprzątaniem w każdej ścieżce.

**Contract**: `streamMessage(identity, conversationId, message, target: SseTarget, requestId): Promise<void>`. Kolejność:
1. `assertRole(identity, ROLES.supportAgent)` (zadanie 10.3) → `403` jako JSON.
2. `threadId = threadIds.conversation(identity, conversationId)`.
3. `core.ports.threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + 30_000)`. `null` → `AppError THREAD_BUSY`, przed otwarciem SSE.
4. Od tego miejsca `try/finally`. Kroki w środku:
   - `writer.open()`;
   - `controller = new AbortController()`;
   - `writer.onClientClose(() => controller.abort(new DOMException("Client closed", "AbortError")))`;
   - `activeRuns.register(controller)`;
   - `signal = AbortSignal.any([controller.signal, AbortSignal.timeout(env.RUN_TIMEOUT_MS)])`.
5. `streamSupportAgent(…, { signal, onChunk })`. `onChunk` mapuje przez `mapStreamChunk` i woła `writer.send`, dopóki `!writer.closed`. Na końcu `final` z `turn.answer`.
6. Błąd → `error` z `toAppError` (`code`, `message`, `requestId`), jeśli writer jest otwarty.
7. `finally`: `done` (jeśli otwarty), `writer.close()`, wyrejestrowanie z `ActiveRuns`, `lease.release()`.
8. Jeden log `conversation turn`:
   - pola: `requestId`, `conversationId`, `tenantId`, `userIdHash`, `model`, `durationMs`, `outcome` (`"completed"` albo kod błędu), `usage`, `costUsd`, `modelCalls`;
   - bez `thread_id`, treści wiadomości i odpowiedzi.

#### 3. Moduł i cykl życia

**Files**: `src/api/conversations/conversations.module.ts`, `src/api/core.module.ts`, `src/api/app.module.ts`

**Intent**: Endpoint w aplikacji, a `ActiveRuns` dostępny dla serwisu i dla `CoreLifecycle`.

**Contract**:
- `ActiveRuns` jest providerem eksportowanym z globalnego `CoreModule`.
- `CoreLifecycle.beforeApplicationShutdown()` woła `activeRuns.abortAll("shutdown")`. `onApplicationShutdown` bez zmian.
- `AppModule` importuje `ConversationsModule`.

#### 4. Rola w tożsamości testowej

**Files**: `tests/support/test-identity.ts` (oraz testy, które oczekują pustych ról)

**Intent**: Domyślne `authHeaders()` ma rolę `support:agent`, jak w zadaniu 10.3 (`etap-10-uzupelnienia-po-przegladzie.md:196-199`).

**Contract**: `TEST_IDENTITY.roles = [ROLES.supportAgent]`. Testy, które sprawdzają brak roli (np. `GET /v1/me`), podają `roles: []` jawnie.

#### 5. Pomocnik SSE w testach

**File**: `tests/support/sse.ts`

**Intent**: Parser odpowiedzi SSE dla testów na `fetch`.

**Contract**: `parseSse(text: string): Array<{ event: string; id: number; data: unknown }>`. Pomija linie komentarza `: ping`.

#### 6. Testy e2e

**File**: `tests/unit/api/conversations.test.ts`

**Intent**: Endpoint w prawdziwej aplikacji (`startTestApp` z `fakeModel()`), ścieżki z planu 7.4 dopasowane do dzisiejszego agenta.

**Contract**:
- **Pytanie o ticket** (`fakeModel` woła `get_ticket`, potem `support_answer`):
  - `content-type` zaczyna się od `text/event-stream`;
  - zdarzenia w kolejności `tool_call` → `tool_result` → `final` → `done`;
  - `final.data.answer` równa się tekstowi ze `support_answer`, a `warnings` jest puste;
  - żadne zdarzenie nie zawiera „Returning structured response”.
- **RF1:** lease zajęty wcześniej przez `app.core.ports.threadLease.acquire(threadId, 60_000)` → `409 THREAD_BUSY` jako JSON, a model nie był wołany.
- **Po zakończonym biegu** `acquire` tego samego wątku zwraca uchwyt.
- **Bez roli** (`authHeaders({ roles: [] })`) → `403 FORBIDDEN` jako JSON; lease wolny.
- **Bez klucza** → `401`.
- **Walidacja:**
  - pusta wiadomość → 400;
  - `MAX_INPUT_CHARS + 1` znaków → 400;
  - `conversationId` `a:b` (zakodowany w URL) → 400.
- **RF4:** model rzuca → zdarzenie `error` z `code` i `requestId`, potem `done`.

#### 7. Testy serwisu

**File**: `tests/unit/api/conversations.service.test.ts`

**Intent**: RF3 i wyścigi bez gniazda (wyścigi sprawdza tylko test, nie `curl`).

**Contract**:
- Fałszywy `SseTarget` (`EventEmitter`, `writableFinished = false`).
- Agent-zaślepka rzutowana na `SupportAgent`: jej `stream` oddaje jeden element i czeka na `signal`.
- Przypadki:
  - **RF3:** `target.emit("close")` → zaślepka widzi `signal.aborted === true`, lease jest wolny (`acquire` zwraca uchwyt), po zamknięciu nie ma kolejnych `write`, a log ma `outcome: "RUN_ABORTED"`.
  - **Zamknięcie aplikacji:** `activeRuns.abortAll("shutdown")` → zdarzenie `error` z `RUN_ABORTED`, potem `done`; `activeRuns.size === 0`.
  - **RF1 (wyścig):** dwa równoległe `streamMessage` tej samej rozmowy i tożsamości → dokładnie jeden rzuca `THREAD_BUSY`.
  - **Izolacja:** ten sam `conversationId` u dwóch użytkowników → oba biegi startują.
  - **Timeout:** przekroczony `RUN_TIMEOUT_MS` → zdarzenie `error` z `RUN_TIMEOUT`. Sygnał timeoutu wstrzyknięty krótki albo przez fałszywe zegary; wybór zostaje przy implementacji.
  - **`writer.open()` rzuca** → lease zwolniony.

#### 8. Ustalenia

**File**: `docs/plan-implementacji/ustalenia.md`

**Intent**: Zapisać cztery rozbieżności planu 7.4 sprawdzone w research, żeby S-04 i 5.4 z nich korzystały.

**Contract**: Nowe wiersze tabeli (kolejne numery, źródło „próba”, zadanie 7.4):
- `structuredResponse` jako `UntrackedValue`;
- całe `AIMessage` z `toolStrategy` w trybie `messages`;
- powód przerwania a rzucany błąd;
- `stream()` zwraca `Promise`.

### Success Criteria:

#### Automated Verification:

- Testy e2e i serwisu przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/api/conversations`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run build && npm start`, potem `curl -N -X POST localhost:3000/v1/conversations/c1/messages -H 'content-type: application/json' -H "authorization: Bearer $API_KEY" -H 'x-tenant-id: t1' -H 'x-user-id: u1' -H 'x-user-roles: support:agent' -d '{"message":"Jaki jest status ticketu T-1001?"}'` pokazuje zdarzenia `tool_call`, `tool_result`, `final` i `done` na żywo
- Przerwanie tego `curl` przez `Ctrl+C` w trakcie biegu zostawia w logu `conversation turn` z `outcome: "RUN_ABORTED"`, a kolejne wywołanie tej samej rozmowy nie dostaje `409`

**Implementation Note**: Po zielonej bramce zatrzymaj się na ręczne sprawdzenie. Wynik zapisz w sekcji „Manual verification results” na końcu planu.

---

## Testing Strategy

### Unit Tests:

- Kontrakt lease na adapterze w pamięci (wygaśnięcie, cudzy uchwyt).
- `threadIds.conversation`: kształt i walidacja.
- `streamSupportAgent`: odpowiedź ze strumienia, `RUN_ABORTED` dla powodu-napisu i `DOMException`, `RUN_TIMEOUT` przez `AbortSignal.any`.
- `mapStreamChunk` na kształtach z prób, w tym odfiltrowanie odpowiedzi strukturalnej.
- `SseWriter`, `ActiveRuns`.
- Serwis: RF3, zamknięcie aplikacji, wyścig dwóch wiadomości, izolacja użytkowników, timeout, sprzątanie po błędzie `open()`.

### Integration Tests:

- Endpoint w prawdziwej aplikacji Nest na `fakeModel()`: kolejność zdarzeń, 401, 403, 409, 400, `error` przy awarii modelu. Bez Postgresa i bez `npm run test:integration`.

### Manual Testing Steps:

1. Uruchom aplikację z prawdziwym modelem i wyślij wiadomość przez `curl -N` (Phase 4). Sprawdź zdarzenia na żywo.
2. Przerwij `curl` przez `Ctrl+C` i sprawdź log `conversation turn` z `RUN_ABORTED`.
3. Wyślij kolejną wiadomość do tej samej rozmowy i sprawdź, że nie ma `409`.

## Migration Notes

- `TEST_IDENTITY` dostaje rolę `support:agent`. Testy, które oczekują pustych ról, podają je jawnie.
- `Core` dostaje pole `ports`. W S-04 dojdą tam `idempotency` i adapter pg lease za tym samym portem i tym samym kontraktem testów.

## References

- Research: `context/changes/streamed-conversation/research.md`
- Roadmapa S-03: `context/foundation/roadmap.md:201-213`
- Zadanie 7.4: `docs/plan-implementacji/etap-07-api-nestjs.md:156-241`
- Zadanie 4.3: `docs/plan-implementacji/etap-04-postgres.md:124-184`
- Zadanie 10.3 (rola przed lease): `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md:185-212`
- Ustalenia 8, 13, 19, 61: `docs/plan-implementacji/ustalenia.md:16,21,27,38`
- Review focus RF1, RF3, RF4: `docs/plan-implementacji/zasady.md:34-48`
- Wzorzec uruchomienia agenta: `src/agents/support/ask.ts:45-93`
- Wzorzec kontrolera i walidacji: `src/api/chat/chat.controller.ts:11-34`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Lease i identyfikatory wątków

#### Automated

- [x] 1.1 Testy kontraktu lease, `threadIds` i kompozycji przechodzą, po wcześniejszym FAIL: `npm test` — 3ae3170
- [x] 1.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 3ae3170
- [x] 1.3 Test architektury przechodzi bez wyjątków dla nowego adaptera: `npm test -- tests/unit/architecture.test.ts` — 3ae3170

### Phase 2: Strumień agenta w rdzeniu

#### Automated

- [x] 2.1 Testy `streamSupportAgent` przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/agents/support-stream.test.ts` — b186142
- [x] 2.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — b186142

### Phase 3: Warstwa SSE

#### Automated

- [x] 3.1 Testy `mapStreamChunk`, `SseWriter` i `ActiveRuns` przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/api` — 9b7c823
- [x] 3.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 9b7c823

### Phase 4: Endpoint rozmowy

#### Automated

- [x] 4.1 Testy e2e i serwisu przechodzą, po wcześniejszym FAIL: `npm test -- tests/unit/api/conversations` — 565bcbc
- [x] 4.2 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 565bcbc

#### Manual

- [ ] 4.3 `curl -N` na `POST /v1/conversations/c1/messages` pokazuje `tool_call`, `tool_result`, `final` i `done` na żywo
- [ ] 4.4 `Ctrl+C` w trakcie biegu daje log `conversation turn` z `outcome: "RUN_ABORTED"`, a kolejna wiadomość tej rozmowy nie dostaje `409`
