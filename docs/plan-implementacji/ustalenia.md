# Ustalenia z weryfikacji i odstępstwa od specyfikacji

## Ustalenia z weryfikacji (2026-11-20)

Te ustalenia korygują specyfikację. Każde zadanie, którego dotyczą, wskazuje odpowiedni punkt.

| # | Ustalenie | Jak sprawdzone | Skutek |
|---|---|---|---|
| 1 | Kolejność z README (zasada 5: retry przed fallback) powoduje, że model główny nie jest ponawiany: jedna próba i od razu model zapasowy. Wariant `[modelFallbackMiddleware, modelRetryMiddleware({ onFailure: "error" })]` daje trzy próby głównego, a potem zapasowy. W `wrapModelCall` pierwsze middleware jest najbardziej zewnętrzne. | próba z `fakeModel` oraz `agents/nodes/AgentNode.js:197` | Zadanie 5.3, poprawka README |
| 2 | `modelRetryMiddleware` ma domyślnie `onFailure: "continue"`. Po wyczerpaniu prób zwraca `AIMessage` „Model call failed after 3 attempts with …” zamiast błędu, więc fallback się nie uruchamia. | `modelRetry.js:27` + próba | `onFailure: "error"` |
| 3 | HITL `interruptMode: "per_call"` (`langchain` ≥ 1.5.18, opisane w dokumentacji) działa tak: jedno przerwanie na wywołanie narzędzia, wznowienie przez `{ [interruptId]: decision }`, edycja nie może zmienić narzędzia (`edited_action.name`), argumenty są walidowane schematem Zod v4 narzędzia. Zła decyzja rzuca `MiddlewareError` z `cause: ZodError`, a przerwanie dalej czeka. | próba + docs „human-in-the-loop” | Zadania 5.3, 7.5, ADR 0004 |
| 4 | Wznowienie przez `Command({ resume })`, gdy nic nie czeka, nie rzuca błędu, tylko zwraca stan. | próba | API sprawdza `getState().tasks[].interrupts` |
| 5 | LangGraph 1.7.4 ma `StateSchema` i `ReducedValue`. `.default()` z Zod działa, w odróżnieniu od `Annotation({ default })` bez reducera. Zła wartość wejściowa rzuca błąd walidacji. | próba | Stan grafu przez `StateSchema` |
| 6 | `toolStrategy(schema)` nazywa narzędzie według `title` schematu JSON. Bez tytułu nazwa to `extract-N` z globalnego licznika, czyli jest niedeterministyczna w testach. | `agents/responses.js:44` + próba | `.meta({ title: "support_answer" })` |
| 7 | `fakeModel()` z `@langchain/core/testing` ma `respondWithTools`, `respond`, `alwaysThrow`, `structuredResponse`, `calls` i `callCount`. Obsługuje narzędzia i działa z `createAgent`. | d.ts + próby | Zamiast `FakeListChatModel` |
| 8 | `ReactAgent.getState()` jest wewnętrzne (typ `never`). Stan agenta czytamy przez `agent.graph.getState(config)`. | `ReactAgent.d.ts:299` | Zadania 5.4 i 7.x |
| 9 | NestJS 12.6.0 jest natywnie ESM. TS 7.0.2 emituje `design:paramtypes` także przy `verbatimModuleSyntax`. `import type` klasy cicho daje `Function` w metadanych. | Próbna aplikacja: `tsc`, start, `SIGTERM`, e2e z Vitest i supertest | Korekta `archive/NESTJS.md`, punkty 2, 5 i 6 |
| 10 | Biome wymaga `javascript.parser.unsafeParameterDecoratorsEnabled` dla dekoratorów parametrów. Reguła `useImportType` oznacza importy klas do DI jako „safe fix”, a ta poprawka psuje DI. | próba | Override w `biome.json` |
| 11 | Vitest 5 emituje metadane dekoratorów zgodnie z `tsconfig`, więc `unplugin-swc` nie jest potrzebny. `tsx` metadanych nie emituje. | Próba pozytywna i negatywna na czystym cache | Bez SWC |
| 12 | TS 7 nie ma klasycznego API kompilatora: `require("typescript").createProgram` jest `undefined`. Dlatego nie używamy `@nestjs/cli`. Build robi `tsc`, tryb dev to `tsc --watch` + `node --watch-path`. | próba | Zadanie 7.1 |
| 13 | `req.on("close")` nie sygnalizuje rozłączenia po odczytaniu body. Działa `res.on("close")` z `res.writableFinished === false`. | próba na `node:http` | Zadanie 7.4 |
| 14 | `@langchain/classic` 1.0.62 wymaga `@langchain/core ^1.5.0`, a mieliśmy przypięte 1.4.1. Od 2026-12-03 core to 1.5.2, więc ten powód już nie obowiązuje; ADR 0003 zostaje z pozostałych powodów. | `npm view` | Własna deduplikacja, ADR 0003 |
| 15 | `ToolRuntime.store` ma typ magazynu klucz-wartość z `@langchain/core`, a nie `BaseStore` z LangGraph. | `core/dist/tools/types.d.ts:377` | Pamięć długoterminowa przez port wstrzykiwany do narzędzi |
| 16 | Własny `LangChainTracer({ client })` w `callbacks` wyłącza tracer domyślny, więc nie ma podwójnych trace. `Client` z `langsmith` ma `anonymizer`, `hideInputs` i `hideOutputs`. Zmienne `LANGSMITH_HIDE_INPUTS` i `LANGSMITH_HIDE_OUTPUTS` też działają. | `core/dist/callbacks/manager.js:535`, `langsmith/lib/client.d.mts` | Zadanie 1.2 |
| 17 | `PostgresSaver` przyjmuje wspólną `pg.Pool`, a jego `end()` zamyka tę pulę. `PostgresStore` ma własną pulę (`start()`, `stop()`, `ensureTables`). | d.ts | `Core.close()` |
| 18 | Węzły grafu mają opcje `retryPolicy`, `timeout`, `tracePolicy` i `errorHandler`. `task()` ma `retry`. | d.ts | Zadania 5.1 i 6.1 |
| 19 | Strumień agenta ma trzy rodzaje elementów: `["messages", [msg, { langgraph_node }]]` (tokeny z węzła `model_request`, `ToolMessage` z węzła `tools`), `["updates", { __interrupt__: [...] }]` oraz `["custom", payload]` z `runtime.writer`. | próba | Zadanie 7.4 |
| 20 | `beforeAgent: { canJumpTo: ["end"], hook }` zwracające `jumpTo: "end"` kończy bieg bez wywołania modelu. `wrapModelCall` może skrócić `request.messages` bez zmiany stanu. | próba | Zadanie 5.3 |
| 21 | Nazwy wbudowanych middleware: `PIIMiddleware[email]`, `PIIMiddleware[credit_card]`, `SummarizationMiddleware`, `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware`, `ToolCallLimitMiddleware[request_refund]`, `DynamicSystemPromptMiddleware`, `modelFallbackMiddleware`, `modelRetryMiddleware`, `HumanInTheLoopMiddleware`, `toolRetryMiddleware`. | próba | Test kolejności w zadaniu 5.3 |
| 22 | `tool(..., { responseFormat: "content_and_artifact" })` zapisuje artefakt w `ToolMessage.artifact`. `runtime.toolCallId` to identyfikator wywołania, np. `call_abc`. Identyfikatory przerwań LangGraph to 32 znaki hex. | próba | Zadania 5.2 i 7.5 |
| 23 | `ChatOpenRouter` 0.4.27 nie ma pola `timeout`, a `withConfig` zwraca `RunnableBinding`, nie `BaseChatModel`. Timeout daje podklasa `TimedChatOpenRouter`, która w `_generate` i `_streamResponseChunks` łączy `options.signal` z `AbortSignal.timeout(timeoutMs)`. `ChatOpenRouter` przekazuje ten sam sygnał do `fetch` i do `caller.callWithOptions`, więc timeout obejmuje całe wywołanie z ponowieniami, a nie jedną próbę jak u OpenAI i Anthropic. Przerwanie daje błąd o nazwie `TimeoutError`. | `openrouter/dist/chat_models/index.js:266-342`, test z lokalnym serwerem `node:http` | `src/models/timed-chat-openrouter.ts`, S-01 |

## Odstępstwa od specyfikacji

| Miejsce w specyfikacji | Zmiana | Powód |
|---|---|---|
| README, zasada 5 | Kolejność: `modelFallbackMiddleware` przed `modelRetryMiddleware({ onFailure: "error" })`, a `humanInTheLoopMiddleware` przed `toolRetryMiddleware` | Ustalenia 1–3 |
| README, zasada 6 | `thread_id`: `conv:{tenantId}:{userIdHash}:{conversationId}` oraz `triage:{tenantId}:{ticketId}` | Prefiks rodzaju wątku; hash zamiast `userId`, bo `thread_id` trafia do LangSmith |
| README, `ingestion/` | Własna deduplikacja zamiast RecordManagera z `@langchain/classic` | Ustalenie 14, ADR 0003 |
| README, zasada 10 | W `src/api/` nazwy plików według konwencji Nest: `.controller.ts`, `.service.ts`, `.module.ts` | Konwencja frameworka |
| README, `src/http/` i `src/container.ts` | `src/api/` (ADR 0001) oraz `src/composition.ts` (ADR 0002) | Studio, skrypty i ewaluacje działają bez Nest (ustalenia 11–12) |
| archive/NESTJS.md, sekcja 4 | `agent.module.ts` → `core.module.ts`; `chat/` → `conversations/` i `tickets/`; bez `@nestjs/config`, `@nestjs/cli`, `@swc/core` i `unplugin-swc` | Ustalenia 9–12; `loadEnv` daje typowaną konfigurację bez `ConfigService` |
| `PORÓWNANIE-TRZECH-REPO.md`, sekcja 7 | `fakeModel` zamiast `FakeListChatModel`; `StateSchema` zamiast poprawki `Annotation` | Ustalenia 5 i 7 |
| `LANGGRAPH-I-LANGSMITH.md`, sekcja 3 | `StateSchema` i `ReducedValue` zamiast `MessagesAnnotation` i `Annotation` z reducerem | Ustalenie 5; `Annotation` zakazuje test architektury |
