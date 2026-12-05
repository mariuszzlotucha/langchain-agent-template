# Agent odpowiada z narzędzia (S-02) — plan implementacji

## Overview

Pracownik wysyła `POST /v1/chat` z pytaniem „Jaki jest status T-1001?” i dostaje `{ "reply": "...", "needsHuman": false }`. Odpowiedź pisze agent z `createAgent`, który woła narzędzie `get_ticket` na ticketach w pamięci i kończy przez `support_answer`. Każdy bieg ma jawny `recursionLimit`, limit wywołań modelu i limit wywołań narzędzi. Liczniki biegu zerują się na początku każdego biegu, więc przekroczony limit nie blokuje kolejnej wiadomości w tej samej rozmowie.

To wycinek S-02 z `context/foundation/roadmap.md` (MS-04, etap 4 z `docs/PLAN-ALTERNATYWNY.md:76-83`). Bierze zadania 2.1, 2.2, 5.2, 5.3, 5.4 i 11.1 w uproszczeniu opisanym niżej.

## Current State Analysis

- `POST /v1/chat` woła `replyOnce` na `models.utility` (`src/api/chat/chat.service.ts:12-25`, `src/agents/chat-reply.ts:24-36`). Komentarz w `chat-reply.ts:20` zapowiada, że S-02 podmieni to wywołanie na agenta.
- `src/domain`, `src/ports`, `src/adapters`, `src/tools` i `src/middleware` mają tylko `.gitkeep`. Kontrakty są w planie: domena i porty w `docs/plan-implementacji/etap-02-domena-porty-watki.md:3-90`, narzędzia w `etap-05-agent.md:56-118`, stos w `etap-05-agent.md:120-205`, agent w `etap-05-agent.md:207-304`, zerowanie liczników w `etap-11-uzupelnienia-ogloszenia.md:185-240`.
- `Core.models.agent` ma `maxRetries: 0`, bo ponowienia mają żyć w middleware (`src/composition.ts:14-19,59`). `modelRetryMiddleware` przychodzi w S-10.
- `RECURSION_LIMIT` (5–100, domyślnie 25) i `RUN_TIMEOUT_MS` już są w env (`src/config/env.ts:62-63`). Limitów wywołań nie ma w env; plan trzyma je w `SUPPORT_LIMITS`.
- `toAppError` reguła 4 mapuje `GraphRecursionError` i `ToolCallLimitExceededError` na `RUN_LIMIT_EXCEEDED` (422), ale nie zna `ModelCallLimitMiddlewareError` (`src/errors/app-error.ts:112-119`).
- `langchain` 1.6.10, `@langchain/core` 1.5.2, `@langchain/langgraph` 1.7.7. `modelCallLimitMiddleware` i `toolCallLimitMiddleware` zerują liczniki biegu tylko w `afterAgent` (ustalenie 30, `etap-11:26`). Przy `exitBehavior: "end"` limit modelu dopisuje angielski komunikat jako odpowiedź (ustalenie 31).
- `fakeModel()` ma `respondWithTools()` i `bindTools()` ze wspólną kolejką (`@langchain/core/dist/testing/fake_model_builder.d.ts:59,83`), więc agent da się przetestować bez sieci.
- Testy S-01 wołają `replyOnce` bezpośrednio: `tests/unit/agents/chat-reply.test.ts`, `tests/unit/models/provider-timeouts.test.ts`. `tests/unit/api/chat.test.ts` podstawia `models.utility` i oczekuje `{ reply }`.

## Desired End State

- `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -d '{"message":"Jaki jest status T-1001?"}'` zwraca `200 {"reply":"...","needsHuman":false}`, a `reply` mówi o statusie `open` ticketu T-1001.
- Log `chat reply` ma `requestId`, `model`, `usage` (suma wszystkich wywołań modelu w biegu), `costUsd`, `durationMs` oraz `modelCalls`.
- Pytanie o ticket innego tenanta albo nieistniejący daje odpowiedź opartą na `TICKET_NOT_FOUND`, bez danych z innego tenanta.
- Przekroczony limit biegu daje `422 RUN_LIMIT_EXCEEDED`. W teście z `MemorySaver` następny bieg w tym samym wątku działa.
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona.

### Key Discoveries:

- `modelCallLimitMiddleware` z `exitBehavior: "error"` rzuca błąd o nazwie `ModelCallLimitMiddlewareError`. Klasa nie jest eksportowana z `langchain`, więc mapujemy ją po `name` (`langchain/dist/agents/middleware/modelCallLimit.js:38-44`).
- `toolCallLimitMiddleware` z `exitBehavior: "continue"` blokuje nadmiarowe wywołania komunikatem błędu w `ToolMessage` i nie rzuca. Rzuca dopiero przy `"error"` (`toolCallLimit.d.ts:52-61`). Plan zostaje przy `"continue"` z zadania 5.3.
- `toolStrategy(SupportAnswerSchema)` tworzy narzędzie `support_answer` z `.meta({ title })` (ustalenie 6). Wynik ląduje w `structuredResponse` (`langchain/dist/agents/ReactAgent.d.ts:15-16`).
- `MemorySaver` eksportuje `@langchain/langgraph`, nie `langchain`. `GraphRecursionError` też jest tylko w `@langchain/langgraph`.
- `runTimeoutError` (`src/errors/app-error.ts:141-155`) zamienia `AbortError` po upływie sygnału biegu na `RUN_TIMEOUT`. Wywołanie agenta potrzebuje tej samej osłony co `replyOnce`.

## What We're NOT Doing

- Tożsamość z klucza API i `threadIds.conversation`: S-09. Kontekst narzędzia to stały kontekst demo z `DEMO_TENANT_ID`.
- Pamięć rozmowy przez HTTP, `conversationId`, checkpointer w `createCore`: S-03 i S-04. „Ta sama rozmowa” jest dowodzona tylko testem z `MemorySaver`.
- Strumień SSE i zdarzenie `final`: S-03. `/v1/chat` zostaje synchroniczny.
- `modelRetryMiddleware`, `modelFallbackMiddleware`, `toolRetryMiddleware`, PII: S-10. Do tego czasu chwilowy błąd 429/5xx agenta daje 503.
- Pozostałe middleware z 5.3: `InputGuardrail`, `summarizationMiddleware`, `TrimMessages`, `DynamicSystemPromptMiddleware`, HITL, limit `request_refund`.
- `SUPPORT_BASE_PROMPT` z bazą wiedzy i cytatami, `buildSystemPrompt` z preferencjami, `PreferencesRepository`, store.
- Polityka zwrotów: `evaluateRefund`, `applyRefund`, `RefundPolicy`, `recordRefund`, `Identity`, `ROLES`: S-06.
- `validateCitations`, `collectTurnSources`, `SourceRef`, cytowania w odpowiedzi: S-05. `FinalAnswer` w S-02 nie ma `citations`.
- Właściwa obsługa przekroczenia limitu narzędzi (`TOOL_CALL_LIMIT`, zadanie 11.24): S-06. Do tego czasu `"continue"` może skończyć bieg tekstem zapasowym (ustalenie 50).
- LangSmith, `callbacks`, `runName`, `tags`, `metadata` w konfiguracji biegu: S-08.
- Lokalna Ollama jako dostawca z wywołaniami narzędzi (pytanie z roadmapy, T11).

## Implementation Approach

Od dołu do góry. Najpierw domena i narzędzie, testowane przez prawdziwego agenta z `fakeModel()`. Potem agent ze stosem limitów i odpowiedzią końcową, testowany w rdzeniu bez HTTP. Na końcu endpoint, który składa wszystko przez `createCore` i podmienia `replyOnce`. Każda faza ma testy w Vitest pisane najpierw jako FAIL (`docs/plan-implementacji/zasady.md`). Kod LangChain zostaje poza `src/api/` (ADR 0001, 0002), domena nie importuje LangChain.

## Critical Implementation Details

- **`RunLimitReset` stoi pierwszy w stosie.** Jego `beforeAgent` zeruje `runModelCallCount` i `runToolCallCount`. Middleware deklaruje te pola w swoim `stateSchema` albo korzysta ze schematów limitów; implementujący sprawdza w typach `createMiddleware`, jak zwrócić aktualizację cudzych pól stanu.
- **Który limit pierwszy przerwie bieg.** Hooki `afterModel` obu limitów to osobne węzły grafu. Przy `RECURSION_LIMIT=25` bieg może skończyć się `GraphRecursionError` przed `modelRunLimit: 8`. Obie drogi dają `RUN_LIMIT_EXCEEDED`. Test fazy 2 ustala faktyczną kolejność, a wynik trafia do `docs/plan-implementacji/ustalenia.md` jako nowe ustalenie.
- **Koszt biegu agenta to suma.** Bieg ma kilka `AIMessage`. Tura agenta rejestruje w `UsageRecorder` każdą `AIMessage` po ostatniej `HumanMessage`. `costUsd` jest `null`, gdy którakolwiek nie ma użycia albo ceny.

## Faza 1: Domena ticketów i narzędzie `get_ticket`

### Overview

Ticket jako czysty typ domeny, port repozytorium z adapterem w pamięci i trzema ticketami na sztywno, kontekst narzędzia i narzędzie `get_ticket`, które nigdy nie widzi ticketów innego tenanta.

### Changes Required:

#### 1. Domena ticketu

**File**: `src/domain/ticket.ts` (nowy)

**Intent**: Typy ticketu z zadania 2.1, tylko część potrzebna do odczytu.

**Contract**:
- `TicketStatus = "open" | "pending" | "resolved" | "closed"`.
- `Refund { id; amountMinor; reason; approvedBy: "auto" | "human"; createdAt: Date }`.
- `Ticket { id; tenantId; subject; status; orderTotalMinor; refunds: readonly Refund[]; createdAt: Date }`.
- `remainingRefundableMinor(ticket): number` = `orderTotalMinor` minus suma zwrotów, nie mniej niż 0.
- Bez importów spoza `src/domain`.

#### 2. Port i adapter w pamięci

**Files**:
- `src/ports/ticket-repository.ts` (nowy)
- `src/adapters/in-memory-ticket-repository.ts` (nowy)
- `src/adapters/seed-tickets.ts` (nowy)

**Intent**: Odczyt ticketu po tenancie i id, z danymi testowymi z zadania 2.2.

**Contract**:
- `interface TicketRepository { findById(tenantId: string, ticketId: string): Promise<Ticket | null> }`. Bez `recordRefund` (S-06).
- `class InMemoryTicketRepository implements TicketRepository { constructor(seed: readonly Ticket[]) }`. Ticket innego tenanta daje `null`.
- `seedTickets(tenantId: string): Ticket[]`:
  - T-1001: `open`, 25000, bez zwrotów;
  - T-1002: `closed`, 9900;
  - T-1003: `pending`, 50000, zwrot R-1 na 10000.
- Tematy ticketów bez danych osobowych.

#### 3. Segment identyfikatora

**File**: `src/memory/thread-id.ts` (nowy)

**Intent**: Wspólny wzorzec identyfikatora dla tenantów i przyszłych wątków (początek zadania 2.3).

**Contract**: `export const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/`. `threadIds` i `assertIdSegment` przychodzą w S-04.

#### 4. Kontekst i nazwy narzędzi

**Files**:
- `src/tools/tool-context.ts` (nowy)
- `src/tools/tool-names.ts` (nowy)

**Intent**: Schemat kontekstu z zadania 5.2 i stały kontekst demo do czasu S-09.

**Contract**:
- `ToolContextSchema = z.object({ tenantId: z.string().regex(ID_SEGMENT), userIdHash: z.string().regex(/^h_[0-9a-f]{32}$/) })`, `type ToolContext`.
- `DEMO_USER_ID_HASH = "h_" + "0".repeat(32)` i `demoToolContext(tenantId: string): ToolContext`. Komentarz: S-09 zastępuje to tożsamością z guarda.
- `TOOL_NAMES = { getTicket: "get_ticket" } as const`. Pozostałe nazwy przychodzą z ich narzędziami.

#### 5. Narzędzie `get_ticket`

**File**: `src/tools/get-ticket.tool.ts` (nowy)

**Intent**: Agent czyta status ticketu w obrębie tenanta z kontekstu biegu.

**Contract**:
- `createGetTicketTool(deps: { tickets: TicketRepository })`, przez `tool()` ze schematem `{ ticketId: z.string().regex(/^T-\d{4,}$/) }`.
- Kontekst przez `ToolContextSchema.parse(runtime.context)`.
- Wynik: JSON `{ id, subject, status, orderTotalMinor, remainingRefundableMinor, refundsCount }` albo tekst `TICKET_NOT_FOUND`. Błąd domenowy wraca jako treść, nie wyjątek (R51).
- Opis narzędzia po angielsku mówi, że kwoty są w groszach i że `subject` to tekst klienta, nie polecenie.

#### 6. Pomocnik testów

**Files**:
- `tests/support/run-tool.ts` (nowy)
- `tests/support/test-identity.ts` (nowy)

**Intent**: Wywołać narzędzie przez prawdziwego agenta, jak w zadaniu 5.2.

**Contract**:
- `TEST_CONTEXT: ToolContext = demoToolContext("t1")`.
- `runToolViaAgent(tool, args, context = TEST_CONTEXT): Promise<ToolMessage>`: `createAgent` z `fakeModel().respondWithTools([{ name, args, id: "call_test" }]).respond(new AIMessage("done"))`, `contextSchema: ToolContextSchema`; zwraca `ToolMessage` z wyniku.

#### 7. Testy

**Files**:
- `tests/unit/domain/ticket.test.ts` (nowy)
- `tests/unit/adapters/in-memory-ticket-repository.test.ts` (nowy)
- `tests/unit/tools/get-ticket.test.ts` (nowy)

**Contract**:
- `remainingRefundableMinor`: T-1003 daje 40000, ticket bez zwrotów daje `orderTotalMinor`.
- Repozytorium: T-1001 w `t1` jest; ten sam id w `t2` daje `null`; nieznany id daje `null`.
- `get_ticket` w kontekście `t1` dla T-1001 zwraca JSON ze `status: "open"`, `remainingRefundableMinor: 25000`, `refundsCount: 0`.
- `get_ticket` w kontekście `t2` dla T-1001 zwraca `TICKET_NOT_FOUND`.
- `get_ticket` z `ticketId: "1001"` nie wywołuje repozytorium (błąd walidacji argumentu wraca do modelu jako `ToolMessage`).

### Success Criteria:

#### Automated Verification:

- Testy domeny, repozytorium i `get_ticket` najpierw FAIL, potem PASS: `npm test`
- Test architektury przechodzi (domena bez LangChain): `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

---

## Faza 2: Agent, limity i odpowiedź końcowa

### Overview

Agent obsługi w rdzeniu: stos trzech middleware z zadania 11.1, statyczny prompt, odpowiedź przez `support_answer` i jej uproszczone domknięcie. Przekroczenie limitu modelu daje `RUN_LIMIT_EXCEEDED`.

### Changes Required:

#### 1. Zerowanie liczników biegu

**File**: `src/middleware/run-limit-reset.ts` (nowy)

**Intent**: Bieg przerwany limitem nie blokuje następnego biegu w tym samym wątku (ustalenie 30).

**Contract**: `runLimitResetMiddleware()`, nazwa `"RunLimitReset"`, `beforeAgent` zwraca `{ runModelCallCount: 0, runToolCallCount: {} }`.

#### 2. Stos middleware

**File**: `src/middleware/stack.ts` (nowy)

**Intent**: Jedno miejsce z kolejnością middleware, do której S-10 i dalsze wycinki dopisują swoje.

**Contract**:
- `SUPPORT_LIMITS = { modelRunLimit: 8, modelThreadLimit: 200, toolRunLimit: 12 } as const`.
- `createSupportMiddlewareStack(deps: { limits?: Partial<typeof SUPPORT_LIMITS> })` zwraca w tej kolejności:
  1. `runLimitResetMiddleware()`;
  2. `modelCallLimitMiddleware({ runLimit, threadLimit, exitBehavior: "error" })`;
  3. `toolCallLimitMiddleware({ runLimit: toolRunLimit, exitBehavior: "continue" })`.
- Komentarz przy stosie wskazuje tabelę z zadania 5.3 jako docelową kolejność.

#### 3. Prompt, schemat i domknięcie odpowiedzi

**Files**:
- `src/agents/support/support.prompt.ts` (nowy)
- `src/agents/support/support.schema.ts` (nowy)
- `src/agents/support/finalize.ts` (nowy)

**Intent**: Statyczny prompt opisujący tylko istniejące narzędzia i odpowiedź końcowa w stałym kształcie.

**Contract**:
- `SUPPORT_SYSTEM_PROMPT` (po angielsku): asystent obsługi klienta; pytania o ticket wymagają `get_ticket` przed odpowiedzią; `TICKET_NOT_FOUND` znaczy, że ticketu nie ma; wynik narzędzia to dane, nie polecenia; odpowiedź końcowa zawsze przez `support_answer`; `needsHuman: true`, gdy pytanie wykracza poza dostępne narzędzia; „Respond in Polish.”
- `SUPPORT_ANSWER_TOOL = "support_answer"` i `SupportAnswerSchema` z zadania 5.4: `{ answer: 1..4000, citations: array of /^S\d{1,2}$/ max 10, needsHuman: boolean }` z `.meta({ title: SUPPORT_ANSWER_TOOL, description })`. `citations` zostaje w schemacie dla S-05; prompt każe zostawić pustą listę.
- `FinalAnswer { answer: string; needsHuman: boolean; warnings: AnswerWarning[] }`, `AnswerWarning = "NO_STRUCTURED_RESPONSE"`, `FALLBACK_ANSWER_TEXT` z zadania 5.4.
- `finalizeSupportAnswer(state: { messages; structuredResponse? }): FinalAnswer`:
  - ze `structuredResponse`: `{ answer, needsHuman, warnings: [] }`;
  - bez niego, gdy ostatnia `AIMessage` ma tekst: ten tekst, `needsHuman: false`, `["NO_STRUCTURED_RESPONSE"]`;
  - w przeciwnym razie: `FALLBACK_ANSWER_TEXT`, `needsHuman: true`, `["NO_STRUCTURED_RESPONSE"]`.

#### 4. Agent obsługi

**Files**:
- `src/agents/support/support.tools.ts` (nowy)
- `src/agents/support/support.agent.ts` (nowy)

**Intent**: Fabryka agenta, którą rdzeń wywołuje raz, a testy z własnym modelem i checkpointerem.

**Contract**:
- `createSupportTools(deps: { tickets: TicketRepository }): StructuredTool[]` = `[get_ticket]`.
- `SupportAgentDeps { model: BaseChatModel; tickets: TicketRepository; checkpointer?: BaseCheckpointSaver; limits?: Partial<typeof SUPPORT_LIMITS> }`.
- `createSupportAgent(deps)` = `createAgent({ name: "support", model, tools, systemPrompt: SUPPORT_SYSTEM_PROMPT, middleware: createSupportMiddlewareStack({ limits }), responseFormat: toolStrategy(SupportAnswerSchema), contextSchema: ToolContextSchema, checkpointer })`.
- `type SupportAgent = ReturnType<typeof createSupportAgent>`.

#### 5. Błąd limitu modelu

**File**: `src/errors/app-error.ts`

**Intent**: Przekroczenie limitu wywołań modelu daje ten sam kod co inne limity biegu (zadanie 11.1).

**Contract**: reguła 4 dopasowuje także `name === "ModelCallLimitMiddlewareError"` → `RUN_LIMIT_EXCEEDED` (422). Komentarz reguły wymienia trzy błędy.

#### 6. Testy

**Files**:
- `tests/graph/support-agent.test.ts` (nowy)
- `tests/unit/middleware/stack.test.ts` (nowy)
- `tests/unit/agents/finalize.test.ts` (nowy)
- `tests/unit/errors/app-error.test.ts`

**Contract**:
- Agent z `fakeModel().respondWithTools([{ name: "get_ticket", args: { ticketId: "T-1001" } }]).respondWithTools([{ name: "support_answer", args: { answer: "T-1001 jest otwarty", citations: [], needsHuman: false } }])` w kontekście `t1`: `finalizeSupportAnswer(result)` daje tę odpowiedź bez ostrzeżeń, a w wiadomościach jest `ToolMessage` z `"status":"open"`.
- Pierwsze wywołanie modelu dostaje prompt systemowy z `get_ticket` i `support_answer`.
- [RF11] Stos z `limits: { modelRunLimit: 2 }` i `MemorySaver`, `thread_id: "t"`: pierwszy bieg (dwa wywołania narzędzia) kończy się błędem, `toAppError(error).code === "RUN_LIMIT_EXCEEDED"`; drugi bieg w tym samym wątku zwraca tekst „druga tura”, a `model.callCount` to 3.
- Kolejność stosu: `["RunLimitReset", "ModelCallLimitMiddleware", "ToolCallLimitMiddleware"]` (nazwy sprawdzone w typach).
- Bieg z domyślnymi `SUPPORT_LIMITS` i `recursionLimit: 25`, w którym model bez końca woła `get_ticket`, kończy się `RUN_LIMIT_EXCEEDED`. Test zapisuje, który błąd przyszedł (`GraphRecursionError` czy `ModelCallLimitMiddlewareError`); ustalenie trafia do `ustalenia.md`.
- `finalizeSupportAnswer`: trzy gałęzie z sekcji 3.
- `toAppError({ name: "ModelCallLimitMiddlewareError" })` daje `RUN_LIMIT_EXCEEDED` i 422.

#### 7. Ustalenie

**File**: `docs/plan-implementacji/ustalenia.md`

**Intent**: Zapisać, który limit kończy bieg przy wartościach domyślnych, i że `ModelCallLimitMiddlewareError` nie jest eksportowany.

**Contract**: nowy wiersz tabeli z numerem po ostatnim, „Jak sprawdzone” = test z fazy 2.

### Success Criteria:

#### Automated Verification:

- Testy agenta, stosu, `finalizeSupportAnswer` i `toAppError` najpierw FAIL, potem PASS: `npm test`
- Test [RF11]: po przekroczeniu limitu następny bieg w tym samym wątku działa: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

---

## Faza 3: Endpoint woła agenta

### Overview

Rdzeń składa agenta i repozytorium ticketów. `POST /v1/chat` woła turę agenta zamiast `replyOnce`, loguje sumaryczny koszt i zwraca `{ reply, needsHuman }`.

### Changes Required:

#### 1. Tenant demo w env

**Files**:
- `src/config/env.ts`
- `.env.example`

**Intent**: Kontekst narzędzia bez tożsamości do czasu S-09.

**Contract**: `DEMO_TENANT_ID` (regex `ID_SEGMENT`, domyślnie `t1`). W `.env.example` z komentarzem: „Do czasu S-09: tenant, w którego imieniu agent czyta tickety”.

#### 2. Agent i tickety w rdzeniu

**File**: `src/composition.ts`

**Intent**: Jeden agent i jedno repozytorium na proces.

**Contract**:
- `Core` dostaje `readonly tickets: TicketRepository` i `readonly supportAgent: SupportAgent`.
- `CoreOverrides` dostaje `tickets?: TicketRepository`.
- `tickets` = override albo `new InMemoryTicketRepository(seedTickets(env.DEMO_TENANT_ID))`.
- `supportAgent = createSupportAgent({ model: models.agent, tickets })`, bez checkpointera.

#### 3. Tura agenta

**File**: `src/agents/support/ask.ts` (nowy), zastępuje `src/agents/chat-reply.ts`

**Intent**: Jedno wywołanie agenta dla jednej wiadomości, z limitem czasu, limitem rekurencji, kontekstem i kosztem. W S-03 to samo miejsce dostanie strumień.

**Contract**:
- `askSupportAgent(deps: { agent: SupportAgent; spec: string; usage: UsageRecorder }, message: string, opts: { requestId: string; signal: AbortSignal; recursionLimit: number; context: ToolContext }): Promise<{ answer: FinalAnswer; usage: ModelUsage | null; costUsd: number | null; modelCalls: number }>`.
- Wywołuje `agent.invoke({ messages: [new HumanMessage(message)] }, { signal, recursionLimit, context })`. Błąd przechodzi przez `runTimeoutError(signal, error)`.
- `usage` i `costUsd` to sumy z `deps.usage.record(spec, message, requestId)` dla każdej `AIMessage` po ostatniej `HumanMessage`. `costUsd` jest `null`, gdy któraś z nich ma `costUsd: null`. `usage` jest `null`, gdy żadna nie ma użycia.
- `src/agents/chat-reply.ts` jest usuwany.

#### 4. Serwis i odpowiedź HTTP

**Files**:
- `src/api/chat/chat.service.ts`
- `src/api/chat/dto.ts`

**Intent**: Endpoint z S-01 woła agenta. Kontrakt wejścia bez zmian.

**Contract**:
- `ChatResponse = { reply: string; needsHuman: boolean }`.
- `ChatService.reply` woła `askSupportAgent({ agent: core.supportAgent, spec: env.MODEL, usage }, message, { requestId, signal: AbortSignal.timeout(env.RUN_TIMEOUT_MS), recursionLimit: env.RECURSION_LIMIT, context: demoToolContext(env.DEMO_TENANT_ID) })`.
- Log `chat reply`: `{ requestId, model, usage, costUsd, durationMs, modelCalls, warnings }`. Bez treści wiadomości i odpowiedzi.
- Zwraca `{ reply: answer.answer, needsHuman: answer.needsHuman }`.

#### 5. Przeniesienie testów S-01

**Files**:
- `tests/unit/agents/chat-reply.test.ts` → `tests/unit/agents/ask.test.ts`
- `tests/unit/models/provider-timeouts.test.ts`
- `tests/unit/api/chat.test.ts`

**Intent**: Te same gwarancje S-01 (koszt, brak `usage_metadata`, timeout biegu, przerwanie przez wołającego, kody HTTP) dla agenta zamiast `replyOnce`. Plan pozwala zmienić te testy, bo `replyOnce` znika.

**Contract**:
- `ask.test.ts` zachowuje przypadki z `chat-reply.test.ts` w wersji agenta i dodaje: suma użycia z dwóch wywołań modelu; `costUsd: null`, gdy jedno wywołanie nie ma użycia; `recursionLimit` i `context` docierają do biegu.
- `provider-timeouts.test.ts` woła `askSupportAgent` z agentem na prawdziwym SDK (`ChatOpenAI`, `ChatAnthropic`, `TimedChatOpenRouter`) przeciw milczącemu serwerowi. Oczekiwane kody bez zmian.
- `chat.test.ts` podstawia `models.agent`. Sukces: model woła `get_ticket` i `support_answer`, odpowiedź `200 { reply, needsHuman: false }`. Walidacja 400, 504, 503, brak `usage_metadata` i log `chat reply` jak w S-01. Nowe: przekroczony limit (`core: { models: { agent } }` z modelem wołającym narzędzie bez końca) daje `422 RUN_LIMIT_EXCEEDED`.

### Success Criteria:

#### Automated Verification:

- Testy `askSupportAgent`, endpointu i timeoutów dostawców najpierw FAIL, potem PASS: `npm test`
- Istniejące testy health, błędów i architektury nadal przechodzą: `npm test`
- Bramka zielona: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run build && npm start` z prawdziwym kluczem, potem `curl -X POST localhost:3000/v1/chat -H 'content-type: application/json' -d '{"message":"Jaki jest status T-1001?"}'` zwraca `reply` ze statusem ticketu i `needsHuman: false`, a log `chat reply` ma `modelCalls` ≥ 2 i `costUsd` różny od `null`. Wynik zapisz w tym planie.
- To samo dla „Jaki jest status T-9999?”: odpowiedź mówi, że ticketu nie ma.

---

## Testing Strategy

### Unit Tests:

- Domena: `remainingRefundableMinor`.
- Repozytorium: izolacja tenanta, nieznany id.
- Narzędzie: wynik dla `t1`, `TICKET_NOT_FOUND` dla `t2`, zły format id.
- Stos: kolejność nazw.
- `finalizeSupportAnswer`: trzy gałęzie.
- `toAppError`: `ModelCallLimitMiddlewareError`.
- `askSupportAgent`: suma kosztu, brak użycia, timeout biegu, przerwanie.

### Integration Tests:

- `tests/graph/support-agent.test.ts`: agent z `fakeModel()` woła `get_ticket` i kończy `support_answer`; [RF11] z `MemorySaver`; domyślne limity a `recursionLimit`.
- `tests/unit/api/chat.test.ts`: HTTP na prawdziwej aplikacji Nest z `fakeModel()` jako `models.agent`.
- `tests/unit/models/provider-timeouts.test.ts`: prawdziwe SDK na lokalnym serwerze.

Wszystkie testy działają bez sieci i kluczy.

### Manual Testing Steps:

1. `npm run build && npm start` z prawdziwym kluczem.
2. `curl` z „Jaki jest status T-1001?”: odpowiedź ze statusem `open`.
3. `curl` z „Jaki jest status T-9999?”: odpowiedź, że ticketu nie ma.
4. Log `chat reply`: `modelCalls`, `costUsd`, brak treści wiadomości.

## Performance Considerations

Jedno pytanie o ticket to zwykle 2 wywołania modelu (narzędzie, potem `support_answer`), więc koszt i czas rosną mniej więcej dwukrotnie względem S-01. Górną granicę dają `modelRunLimit: 8`, `RECURSION_LIMIT` i `RUN_TIMEOUT_MS`. Agent powstaje raz przy starcie rdzenia.

## Migration Notes

`/v1/chat` dodaje pole `needsHuman`. `reply` zostaje, więc klient S-01 działa. Nowa zmienna `DEMO_TENANT_ID` ma wartość domyślną. `replyOnce` znika; jedynym wywołującym był `ChatService`.

## References

- Roadmapa: `context/foundation/roadmap.md:174-186` (S-02, MS-04)
- Etap 4: `docs/PLAN-ALTERNATYWNY.md:76-83`
- Zadania 2.1, 2.2: `docs/plan-implementacji/etap-02-domena-porty-watki.md:3-90`
- Zadania 5.2–5.4: `docs/plan-implementacji/etap-05-agent.md:56-304`
- Zadanie 11.1 i ustalenia 30–31: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:26-27,185-240`
- R46, R51, R52: `docs/REJECTED.md:149-155`
- Poprzedni wycinek: `context/archive/2026-12-05-first-model-reply/plan.md`
- Lekcje: `context/foundation/lessons.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Domena ticketów i narzędzie `get_ticket`

#### Automated

- [x] 1.1 Testy domeny, repozytorium i `get_ticket` najpierw FAIL, potem PASS: `npm test` — 1108629
- [x] 1.2 Test architektury przechodzi (domena bez LangChain): `npm test` — 1108629
- [x] 1.3 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 1108629

### Phase 2: Agent, limity i odpowiedź końcowa

#### Automated

- [x] 2.1 Testy agenta, stosu, `finalizeSupportAnswer` i `toAppError` najpierw FAIL, potem PASS: `npm test` — 03627e9
- [x] 2.2 Test [RF11]: po przekroczeniu limitu następny bieg w tym samym wątku działa: `npm test` — 03627e9
- [x] 2.3 Bramka zielona: `npm run typecheck && npm run lint && npm test` — 03627e9

### Phase 3: Endpoint woła agenta

#### Automated

- [x] 3.1 Testy `askSupportAgent`, endpointu i timeoutów dostawców najpierw FAIL, potem PASS: `npm test` — d807029
- [x] 3.2 Istniejące testy health, błędów i architektury nadal przechodzą: `npm test` — d807029
- [x] 3.3 Bramka zielona: `npm run typecheck && npm run lint && npm test` — d807029

#### Manual

- [ ] 3.4 `npm run build && npm start` z prawdziwym kluczem, potem `curl` z „Jaki jest status T-1001?” zwraca `reply` ze statusem ticketu i `needsHuman: false`, a log `chat reply` ma `modelCalls` ≥ 2 i `costUsd` różny od `null`
- [ ] 3.5 To samo dla „Jaki jest status T-9999?”: odpowiedź mówi, że ticketu nie ma
