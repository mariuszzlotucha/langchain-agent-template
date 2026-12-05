---
date: 2026-12-05T17:52:50+01:00
researcher: Claude (Opus 5.5)
git_commit: 2c88998426c8f759916b121b650aed59a0cd1f2d
branch: streamed-conversation
repository: langchain-agent-template
topic: "Jak dodać strumień odpowiedzi agenta (SSE) z przerwaniem biegu po zamknięciu połączenia i ThreadLease (zadania 4.3, 7.4)?"
tags: [research, sse, streaming, thread-lease, abort, nestjs, langgraph, s-03]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (Opus 5.5)
---

# Research: strumień SSE z przerwaniem biegu i ThreadLease (zadania 4.3, 7.4)

**Date**: 2026-12-05T17:52:50+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 2c88998426c8f759916b121b650aed59a0cd1f2d
**Branch**: streamed-conversation
**Repository**: langchain-agent-template

## Research Question

Jak dodać strumień odpowiedzi agenta (SSE) z przerwaniem biegu po zamknięciu połączenia i `ThreadLease` (zadania 4.3, 7.4)?

## Summary

Roadmapa kładzie tę zmianę jako wycinek S-03 przed Postgresem (`context/foundation/roadmap.md:201-213`). Wycinek obejmuje port `ThreadLease` z adapterem w pamięci z zadania 4.3 (`roadmap.md:209`). Lease w Postgresie i magazyn idempotencji przechodzą do S-04 (`roadmap.md:223`), interceptor idempotencji do S-06.

Plan zadania 7.4 (`docs/plan-implementacji/etap-07-api-nestjs.md:156-241`) zakłada elementy, których w kodzie z commitu `2c88998` nie ma: `threadIds.conversation` (2.3), checkpointer, HITL z `toPendingApprovals`/`getPendingApprovals` (5.4), narzędzie bazy wiedzy z `citations[].sourceId`, `GUARDRAIL_TEXTS`, `CorePorts`, `createTestCore`/`createTestApp` i supertest. Plan trzeba więc przyciąć do tego, co jest, albo świadomie dociągnąć brakujące elementy.

Sprawdzenie na zainstalowanych typach i próbach (langchain 1.6.10, @langchain/langgraph 1.7.7, @nestjs/* 12.6.3, express 5.3.0) potwierdza ustalenia 8, 13 i 19. Pokazuje też cztery rozbieżności z planem 7.4:

1. `structuredResponse` nie trafia do checkpointu, więc krok 6 (`getState` → `finalizeSupportAnswer`) zawsze wpadnie w fallback.
2. Reguła `token` przepuściłaby do klienta komunikat „Returning structured response: {…}”.
3. `abortAll("shutdown")` z napisem jako powodem daje `INTERNAL`, a nie `RUN_ABORTED`.
4. `agent.stream(…)` zwraca `Promise`, więc potrzebne jest `await`.

## Detailed Findings

### Zakres wycinka S-03 i kolejność względem Postgresa

- S-03 `streamed-conversation`: pracownik widzi tokeny, wywołania narzędzi i odpowiedź końcową na żywo. Zamknięcie karty przerywa bieg, a druga wiadomość w trakcie biegu dostaje `409 THREAD_BUSY` (`context/foundation/roadmap.md:203`). Status `proposed`. Prerekwizyty S-02 i S-09 są `done`.
- Zakres dodatkowy to port `ThreadLease` i adapter w pamięci z zadania 4.3 (`roadmap.md:209`). S-04 dokłada lease w Postgresie, idempotencję, `statement_timeout` i testy integracyjne (`roadmap.md:223`). Kolejność w S-04: najpierw `MemorySaver`, potem `PostgresSaver` (`roadmap.md:225`).
- `docs/PLAN-ALTERNATYWNY.md:85-92` (według raportu agenta) kładzie adapter lease w pamięci w `src/adapters/`.
- Rozbieżność z planem 4.3: fałszywki są tam w `tests/fakes/` (`etap-04-postgres.md:129`). Kod produkcyjny nie może importować z `tests/` (`tests/unit/architecture.test.ts:68-75`). Adapter używany przez `createCore` w S-03 musi więc leżeć w `src/adapters/`, obok `in-memory-ticket-repository.ts`.
- Test kontraktowy z 4.3 (`describeThreadLeaseContract`, `etap-04-postgres.md:149,168-172`) warto napisać już w S-03, żeby adapter pg w S-04 przeszedł ten sam zestaw. Przypadki: drugi `acquire` → `null`; po `release` → sukces; po TTL 50 ms i odczekaniu 80 ms → sukces; `release` starego uchwytu nie zwalnia nowego właściciela.
- Idempotencja (`IdempotencyStore`) nie jest w zakresie S-03 (`roadmap.md:223`, 7.3 → S-06).

### Co już jest w kodzie (commit 2c88998)

- Agent: `createSupportAgent` (`src/agents/support/support.agent.ts:23`), z opcjonalnym `checkpointer` w `SupportAgentDeps` (`:13-20`). `createCore` nie przekazuje checkpointera (`src/composition.ts:44`: „without a checkpointer until S-04”).
- `buildSupportRunConfig` (`src/agents/support/run-config.ts:23`) przyjmuje `signal`, `recursionLimit`, `callbacks` i `context`. Nie ustawia `configurable.thread_id`; komentarz w `:21` mówi, że dodadzą to S-03 i S-04.
- `askSupportAgent` (`src/agents/support/ask.ts:45`) używa `agent.invoke`; komentarz w `:43` mówi „S-03 adds streaming here”.
- `finalizeSupportAnswer(state: { messages; structuredResponse? }): FinalAnswer` (`src/agents/support/finalize.ts:20`). `FinalAnswer` ma pola `{ answer, needsHuman, warnings }` (`finalize.ts:6-10`) i nie ma `citations`. Krok 2 planu 7.4 oczekuje `final.data.citations[0].sourceId === "zwroty.md"`, a tego obecny kształt nie spełnia.
- `SUPPORT_ANSWER_TOOL = "support_answer"` (`src/agents/support/support.schema.ts:3`). Jedyne narzędzie agenta to `get_ticket` (`support.tools.ts:6`); nie ma narzędzia bazy wiedzy ani `request_refund`.
- Błędy: `AppErrorCode` zawiera `THREAD_BUSY`, `APPROVAL_PENDING` i `RUN_ABORTED` (`src/errors/app-error.ts:5-21`). `THREAD_BUSY` i `APPROVAL_PENDING` mają 409, a `RUN_ABORTED` 499 (`:23-40`). `toAppError` mapuje `name === "AbortError"` na `RUN_ABORTED` (`:126`), a `TimeoutError` na `RUN_TIMEOUT` (`:124`). `runTimeoutError` (`:145`) przemianowuje `AbortError`, gdy powodem sygnału jest `TimeoutError`.
- Env: `RUN_TIMEOUT_MS` (domyślnie 120000, `src/config/env.ts:74`), `MAX_INPUT_CHARS` (domyślnie 4000, `:93`).
- API:
  - `ChatController` i `ChatService` (`src/api/chat/*`) obsługują synchroniczne `POST /v1/chat` z `AbortSignal.timeout`. Nie przerywają biegu po rozłączeniu; to luka F7 z `first-model-reply`, odłożona do 7.4.
  - Guard `ApiKeyIdentityGuard` jest globalny (`APP_GUARD` w `src/api/app.module.ts`), więc nowy endpoint jest chroniony domyślnie.
  - `AppExceptionFilter` przy `res.headersSent` tylko loguje i robi `res.end()` (`src/api/common/filters/app-exception.filter.ts:49-57`).
- `CoreLifecycle` ma tylko `onApplicationShutdown` → `core.close()` (`src/api/core.module.ts:14-19`). Nie ma `beforeApplicationShutdown`.
- Testy:
  - `startTestApp({ controllers?, env?, core?: CoreOverrides })` (`tests/support/http-app.ts:23`); testy wołają aplikację natywnym `fetch` (`tests/unit/api/chat.test.ts`).
  - Pomocniki: `testEnv`, `authHeaders` i `TEST_IDENTITY` są w `tests/support/`.
  - Katalog `tests/fakes/` zawiera tylko `.gitkeep`.

### Czego brakuje względem planu 7.4 i 4.3

Wyszukiwanie w `src/` i `tests/` nie znalazło:

- `threadIds`: `src/memory/thread-id.ts:1-2` ma tylko `ID_SEGMENT`, z komentarzem „S-04 adds `threadIds`”. Kształt z planu 2.3: `conv:${tenantId}:${userIdHash}:${conversationId}` (`etap-02-domena-porty-watki.md:99-123`).
- `ThreadLease`, `LeaseHandle`, `IdempotencyStore` i `CorePorts`. `Core` trzyma `tickets` bezpośrednio, bez `core.ports` (`src/composition.ts:34-47`). Test RF1 z planu używa `core.ports.threadLease`.
- `toPendingApprovals`, `getPendingApprovals` i `PendingApproval`. HITL nie ma w stosie middleware (`src/middleware/stack.ts:43-48`).
- `GUARDRAIL_TEXTS`.
- `tests/support/test-core.ts` (`createTestCore`), `createTestApp`, `tests/support/sse.ts`, `tests/support/contracts/` i katalog `tests/api/`. Testy API są w `tests/unit/api/`.
- supertest: nie ma go w `package.json` ani w `node_modules`.

### API strumienia: wynik sprawdzenia na typach i próbach

Próby: skrypty w scratchpadzie, sprawdzone `tsc` z repozytoryjnym tsconfig (`exactOptionalPropertyTypes`) i uruchomione `tsx` na `fakeModel()` i `MemorySaver`. Uruchomiono je na Node 24.21, bo nvm nie ma Node 22.

- **Wywołanie.** `agent.stream(input, { ...buildSupportRunConfig(…), configurable: { thread_id }, streamMode: ["updates", "messages", "custom"] })` przechodzi `tsc`. `stream()` zwraca `Promise<IterableReadableStream<…>>` (`node_modules/langchain/dist/agents/ReactAgent.d.ts:176`), więc pętla to `for await (const chunk of await agent.stream(…))`. Plan 7.4 w kroku 5 nie ma `await`.
- **Kształt elementów** (ustalenie 19, `docs/plan-implementacji/ustalenia.md:27`), potwierdzony próbą:
  - Element to krotka `[mode, payload]` (`@langchain/langgraph/dist/pregel/types.d.ts:70-80`).
  - W trybie `messages` payload to `[BaseMessage, metadata]`. `metadata.langgraph_node` ma wartość `"model_request"` dla AI i `"tools"` dla `ToolMessage` z narzędzi.
  - W `updates` są też klucze węzłów middleware (np. `"ModelCallLimitMiddleware.after_model"`, `"RunLimitReset.before_agent"`). `mapStreamChunk` musi je mapować na `[]`.
  - Przerwanie przychodzi jako `["updates", { __interrupt__: [{ id, value: { actionRequests, reviewConfigs } }] }]`.
- **Rozbieżność 1: `structuredResponse` poza checkpointem.**
  - `structuredResponse` jest kanałem `UntrackedValue` (`node_modules/langchain/dist/agents/annotation.js:71`). Taki kanał nigdy nie trafia do checkpointu (`@langchain/langgraph/dist/channels/untracked_value.d.ts:5-9`).
  - W próbie `getState().values` miało tylko `messages` i liczniki limitów. `finalizeSupportAnswer(state.values)` z kroku 6 planu dostałby więc fallback z ostrzeżeniem `NO_STRUCTURED_RESPONSE`.
  - Zamiennik: `structuredResponse` z elementu `updates.model_request` w ostatnim kroku modelu (widoczny w próbie) albo dodatkowy tryb `"values"`.
  - `getState` nadal przydaje się do `tasks[].interrupts` (wymaga checkpointera).
- **Rozbieżność 2: wyciek odpowiedzi strukturalnej jako `token`.**
  - Przy `toolStrategy` węzeł `model_request` dokłada `new AIMessage(lastMessage ?? "Returning structured response: ${JSON}")` (`node_modules/langchain/dist/agents/nodes/AgentNode.js:405`).
  - Tryb `messages` emituje wyjścia węzła, których nie strumieniował (`@langchain/langgraph/dist/pregel/messages.js:98`).
  - Reguła z planu (`AIMessage` albo `AIMessageChunk` z `model_request` z niepustym `.text`) wysłałaby więc ten tekst jako `token`.
  - Bezpieczniejsza reguła: `token` tylko z `AIMessageChunk`. `ToolMessage` o nazwie `support_answer` też przychodzi z węzła `model_request`; odfiltrowanie `ToolMessage` już ją pomija.
  - `fakeModel` nie strumieniuje: ma tylko `_generate`, a `respondWithTools` skleja teksty wejścia (`@langchain/core/dist/testing/fake_model_builder.js:7-8,166`). Testy e2e na `fakeModel` nie powinny więc sprawdzać tokenów.
- **Rozbieżność 3: powód przerwania a kod błędu.**
  - Przerwany strumień rzuca `getAbortSignalError(signal)` (`node_modules/@langchain/core/dist/utils/signal.js:10-33`): sam `reason`, gdy jest `Error`; `new Error(reason)`, gdy jest napisem.
  - Wynik w `toAppError` (próba):

    | Przerwanie | Rzucony błąd | Kod |
    |---|---|---|
    | `controller.abort("shutdown")` | `Error "shutdown"` | `INTERNAL` |
    | `controller.abort(new DOMException("shutdown", "AbortError"))` | `AbortError` | `RUN_ABORTED` |
    | `AbortSignal.timeout(…)` | `DOMException TimeoutError` | `RUN_TIMEOUT` |

  - Runner pregel może też rzucić `new Error("Abort")` (`@langchain/langgraph/dist/pregel/runner.js:128,133`).
  - Plan wymaga `RUN_ABORTED` po `abortAll("shutdown")` (`etap-07-api-nestjs.md:237`). `ActiveRuns.abortAll` i zamknięcie klienta muszą więc przerywać z `DOMException(…, "AbortError")`, albo serwis rozpoznaje przerwanie po `controller.signal.aborted`, a nie po nazwie błędu.
- **Sygnał.**
  - Strumień ściga się z sygnałem (`@langchain/core/dist/utils/stream.js:131-147`, `raceWithSignal`). W próbie pętla rzuciła ok. 100 ms po przerwaniu, gdy narzędzie jeszcze działało.
  - Narzędzie biegnie dalej w tle; jego `runtime.signal` jest przerwany, więc narzędzie może go sprawdzać.
  - Lease zwalnia się więc, zanim narzędzie skończy. Przy narzędziach ze skutkami ubocznymi (zwrot pieniędzy w 5.4) to ryzyko do odnotowania w planie.
  - Ustalenie 61 (`ustalenia.md:38`): model, który ignoruje sygnał, zgłasza `handleLLMEnd` po czasie jako `late model usage`.
- **`AbortSignal.any`** łączy sygnał klienta i timeout. Nie sprawdzono, czy po `AbortSignal.any` powód `TimeoutError` dociera do `runTimeoutError`. To ślepa plamka zapisana w `context/archive/2026-12-05-first-model-reply/reviews/impl-review.md:35-37`, dalej otwarta.
- **Zdarzenia `custom`** z narzędzia: `runtime.writer?.({ type: "progress", stage, detail })` (`@langchain/core/dist/tools/types.d.ts:381`) przychodzi jako `["custom", payload]`. Parametr `runtime` trzeba typować jawnie jako `ToolRuntime` z `langchain`; bez adnotacji przeciążenie `tool()` nie widzi `writer`.
- **Stan.** `agent.graph.getState(config)` działa z checkpointerem; `agent.getState` jest `@internal` i typowane `never` (`ReactAgent.d.ts:61,297`). To potwierdza ustalenie 8.

### NestJS i Express: rozłączenie, filtr, zamknięcie aplikacji

- Ustalenie 13 (`ustalenia.md:21`) potwierdzone próbą na Express 5.3.0:
  - Przy rozłączeniu klienta `res` emituje `close` z `writableFinished === false`.
  - Po zwykłym `res.end()` `close` przychodzi z `writableFinished === true`.
  - `req` emituje `close` w obu przypadkach, więc nie odróżnia rozłączenia od końca.
  - `res.write` po zamknięciu zwraca `false` i nie rzuca.
- Z `@Res()` Nest nie wysyła wartości zwróconej z handlera (`@nestjs/core/router/router-execution-context.js:133,340`). Interceptory mapujące odpowiedź nie działają.
- Błędy po wysłaniu nagłówków kończą się w filtrze tylko `res.end()` (`app-exception.filter.ts:49-57`). `THREAD_BUSY` i `APPROVAL_PENDING` muszą więc być rzucane przed `writer.open()`, tak jak w krokach 2-3 planu.
- Zamknięcie aplikacji: Nest wywołuje `beforeApplicationShutdown`, potem `dispose` i `httpAdapter.close()` (`@nestjs/core/nest-application-context.js:164-167`). `abortAll` w `beforeApplicationShutdown` zdąży więc przed zamknięciem serwera.

### Reguły wiążące dla implementacji

Z dokumentów projektu, potwierdzone w źródłach:

- Rozłączenie wykrywa `res.on("close")` z `!writableFinished` (ustalenie 13; `roadmap.md:212`).
- Każdy bieg dostaje `signal`; `configurable.thread_id` dostaje tylko wtedy, gdy jest checkpointer (`docs/plan-implementacji/zasady.md:14-19`). W `thread_id` jest tylko `userIdHash` (`zasady.md:21`).
- RF1 (`zasady.md:34-36`): dwa równoległe żądania → jedno `409 THREAD_BUSY`. RF3 (`zasady.md:41-44`): zamknięcie karty przerywa bieg i zwalnia lease. RF4 (`zasady.md:45-48`): awaria dostawcy → zdarzenie `error`.
- R13 (`docs/REJECTED.md:42`): błąd strumienia to zdarzenie `error` z kodem, nie stała formułka przeprosin.
- Logi bez `thread_id` (`etap-07-api-nestjs.md:217`).
- Wyścigi sprawdza tylko test, nie `curl` (CLAUDE.md, decyzja z 2026-12-05).

## Code References

- `context/foundation/roadmap.md:201-213` - wycinek S-03, zakres dodatkowy 4.3, ryzyko rozłączenia
- `context/foundation/roadmap.md:215-226` - S-04: Postgres, lease pg, idempotencja
- `docs/plan-implementacji/etap-07-api-nestjs.md:156-241` - zadanie 7.4
- `docs/plan-implementacji/etap-04-postgres.md:124-184` - zadanie 4.3
- `docs/plan-implementacji/ustalenia.md:16,21,27,38` - ustalenia 8, 13, 19, 61
- `src/composition.ts:34-58,120` - `Core`, `CoreOverrides`, `createCore`; brak `ports` i checkpointera
- `src/agents/support/run-config.ts:21-23` - `buildSupportRunConfig` bez `thread_id`
- `src/agents/support/ask.ts:43-45` - miejsce na strumień
- `src/agents/support/finalize.ts:6-20` - `FinalAnswer` bez `citations`
- `src/errors/app-error.ts:5-40,81-150` - kody, statusy HTTP, `toAppError`, `runTimeoutError`
- `src/api/core.module.ts:12-19` - `CoreLifecycle` bez `beforeApplicationShutdown`
- `src/api/common/filters/app-exception.filter.ts:49-57` - obsługa `headersSent`
- `src/memory/thread-id.ts:1-2` - tylko `ID_SEGMENT`
- `tests/support/http-app.ts:15-23` - `startTestApp`
- `tests/unit/architecture.test.ts:68-75` - zakaz importu `tests/` z `src/`
- `node_modules/langchain/dist/agents/annotation.js:71` - `structuredResponse` jako `UntrackedValue`
- `node_modules/langchain/dist/agents/nodes/AgentNode.js:405` - `AIMessage` „Returning structured response”
- `node_modules/@langchain/core/dist/utils/signal.js:10-33` - `raceWithSignal`, `getAbortSignalError`

## Architecture Insights

- Strumień należy do rdzenia albo do warstwy API, z granicą jak w ADR 0001/0002. `mapStreamChunk`, `SseWriter`, `ActiveRuns` i serwis rozmowy plan kładzie w `src/api/` (`etap-07-api-nestjs.md:159-161`). Port `ThreadLease` należy do `src/ports/`, a adapter w pamięci do `src/adapters/`.
- `Core` nie ma jeszcze `ports`. Wprowadzenie `CorePorts` (`threadLease`) i override w `CoreOverrides` to decyzja o kształcie kompozycji. Testy RF1 wymagają dostępu do lease z testu.
- `SseTarget` jako wąski interfejs pozwala testować serwis bez Nest i bez gniazda: fałszywy `EventEmitter` (RF3 w `etap-07-api-nestjs.md:233-237`).
- Bez checkpointera lease nie chroni wspólnego stanu, bo każdy bieg zaczyna od pustej historii. W S-03 chroni tylko przed równoległymi biegami tej samej rozmowy (RF1), co przygotowuje S-04.

## Historical Context (from prior changes)

- `context/archive/2026-12-05-first-model-reply/plan.md:41` - SSE, historia i `conversationId` poza zakresem, przesunięte do S-03/S-04.
- `context/archive/2026-12-05-first-model-reply/reviews/impl-review.md:35-37` (F1) - dla SSE użyć tego samego `runTimeoutError`; nie sprawdzono, czy `AbortSignal.any` zachowuje powód timeoutu. Wciąż otwarte.
- `context/archive/2026-12-05-first-model-reply/reviews/impl-review.md:96` (F7) - `/v1/chat` nie przerywa biegu po rozłączeniu; odłożone do 7.4.
- `context/archive/2026-12-05-agent-ticket-lookup/plan.md:39-40,307` - `/v1/chat` zostaje synchroniczny; strumień dostaje `askSupportAgent` w S-03.
- `context/archive/2026-12-05-agent-ticket-lookup/reviews/impl-review.md:100` - po dodaniu checkpointera `findLast` może zwrócić odpowiedź z wcześniejszej tury.
- `context/archive/2026-12-05-api-auth/plan.md:42,44` - `assertRole` istnieje, ale nikt go nie wywołuje (10.3); `threadIds.conversation` przypisane do S-03/S-04.
- `context/archive/2026-12-05-langsmith-tracing/plan.md:45` - `conversationId` i `thread_id` trafią do `buildSupportRunConfig`, gdy powstanie rozmowa.

## Related Research

Nie dotyczy: w `context/changes/**` i `context/archive/**` nie ma wcześniejszego `research.md` o strumieniu.

## Open Questions

Decyzje do `/10x-plan` (wybory, nie brak dowodów):

1. **Checkpointer w S-03?** Bez niego kroki 3 (czekające zatwierdzenie) i 6 (`getState`) planu 7.4 nie mają sensu. Opcja A: `final` ze strumienia (`updates.model_request.structuredResponse`), bez checkpointera, `thread_id` dopiero w S-04. Opcja B: `MemorySaver` już w S-03. Roadmapa (`roadmap.md:225`) kładzie `MemorySaver` w S-04.
2. **HITL i `approval_required` w S-03?** Agent nie ma `request_refund` ani HITL. Mapowanie `__interrupt__` i test zwrotu 25000 zależą od zadania 5.4. Zostawić w `mapStreamChunk` (test jednostkowy na kształcie z próby) czy przenieść?
3. **Testy e2e z planu 7.4** (cytat `zwroty.md`, `GUARDRAIL_TEXTS.tooLong`) wymagają narzędzia bazy wiedzy i guardraili, których nie ma. Do zastąpienia testami na `get_ticket` i walidacji `MAX_INPUT_CHARS`.
4. **Los `POST /v1/chat`:** zostaje obok `POST /v1/conversations/:conversationId/messages`, czy znika?
5. **Pomocniki testów:** rozszerzyć `startTestApp` o override lease, zamiast tworzyć `createTestCore`/`createTestApp` z planu? Bez supertest testy używają `fetch` i parsera SSE w `tests/support/sse.ts`.
6. **`assertRole` (10.3) przed lease:** plan 10.3 tego wymaga (`etap-10-uzupelnienia-po-przegladzie.md:191-192,212`), roadmapa nie przypisuje tego do S-03.

Luki w dowodach:

- Czy `AbortSignal.any([client, timeout])` przenosi powód `TimeoutError` do błędu, który widzi `runTimeoutError`? Do sprawdzenia testem w implementacji.
- Kształt strumienia u dostawców innych niż sprawdzony (`roadmap.md:211`, blok: nie).
- Próby agenta szły na Node 24.21, nie 22. `AbortSignal.any` jest w Node od 20.3, więc różnica nie powinna mieć znaczenia; zachowania Express nie sprawdzono na Node 22.
