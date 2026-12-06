# Triage ticketu ze szkicem odpowiedzi albo eskalacją — plan implementacji

## Overview

Pracownik z rolą `support:agent` uruchamia triage ticketu przez `POST /v1/tickets/:ticketId/triage`. Jawny graf LangGraph (`StateSchema`) ładuje ticket, klasyfikuje go modelem i albo pisze szkic odpowiedzi z bazy wiedzy z cytowaniami sprawdzonymi w kodzie, albo zatrzymuje się na `interrupt` i czeka, aż osoba z rolą `support:lead` przydzieli ticket przez `POST /v1/tickets/:ticketId/triage/resume`. Eskalacja trafia do audytu.

Wycinek S-07 z `context/foundation/roadmap.md:257-266` i etap 9 z `docs/PLAN-ALTERNATYWNY.md:128-133`. Zadania głównego planu: 6.1 (graf), 7.6 (endpointy), 10.5 (czyszczenie pól jednego biegu), 10.7 (część triage: `buildTriageRunConfig` z `requestId`) i 7.3 (`IdempotencyInterceptor`, wyciągnięty z S-06). Z S-06 bierzemy też minimalny port `AuditLog` (bez adaptera Postgres z 10.2) i port `Clock`.

Praca na gałęzi `ticket-triage`, do `main` przez PR.

## Current State Analysis

- Katalog `src/graphs/` jest pusty. Jedyny „graf” to agent z `createAgent` (`src/agents/support/support.agent.ts`).
- `Core` (`src/composition.ts:84-118`) ma `models.utility` (z ponowieniami `MODEL_MAX_RETRIES`), `retriever`, `tickets`, `persistence.checkpointer` i `ports` z `threadLease` i `idempotency`. Nie ma `audit`, `clock` ani `triageGraph`.
- `threadIds` ma tylko `conversation` (`src/memory/thread-id.ts:16-24`). `ID_SEGMENT` i `assertIdSegment` są w tym samym pliku.
- `ROLES.supportLead = "support:lead"` już jest (`src/domain/identity.ts:5`), `assertRole` też (`src/api/common/auth/assert-role.ts`).
- Kody `NO_PENDING_APPROVAL` (409), `IDEMPOTENCY_IN_PROGRESS` (409), `IDEMPOTENCY_KEY_REUSED` (422), `THREAD_BUSY` (409) są w `AppErrorCode` (`src/errors/app-error.ts:24-43`).
- Port `IdempotencyStore` (`src/ports/idempotency-store.ts`) ma adapter w pamięci i Postgres oraz test kontraktowy (`tests/support/contracts/idempotency-store.contract.ts`). Interceptora Nest nie ma. Tabela `idempotency_keys` nie ma indeksu na `created_at`, a wygasłe wpisy usuwa tylko ponowny `begin` z tym samym kluczem.
- Wzorzec serwisu z lease, timeoutem i `ActiveRuns`: `src/api/conversations/conversations.service.ts:35-160`. Wzorzec run configu: `src/agents/support/run-config.ts`.
- `formatDocumentsForModel` (`src/tools/format-documents.ts`) owija fragmenty jako dane. `validateCitations` (`src/retrieval/citations.ts`) działa na `ToolMessage`, więc szkic triage potrzebuje własnego filtra cytowań.
- Seed ma `T-1001` (`open`), `T-1002` (`closed`), `T-1003` (`pending`) (`src/adapters/seed-tickets.ts`).
- Migracje: `001_app_tables`, `002_index_versions` (`src/memory/migrations.ts:66`).
- Testy API leżą w `tests/unit/api/`, testy grafów w `tests/graph/`, helpery w `tests/support/` (`startTestApp`, `authHeaders`, `testEnv`, `staticRetriever`).

## Desired End State

- `POST /v1/tickets/T-1001/triage` z rolą `support:agent`, gdy model sklasyfikuje ticket jako `technical`/`normal`, a baza wiedzy ma pasujący fragment, zwraca `200 { status: "completed", outcome: "auto_replied", category, priority, draftReply, sources: [{ id: "S1", sourceId, chunkId, title, url? }] }`.
- Ticket sklasyfikowany jako `refund` (albo z priorytetem `high`/`urgent`) zwraca `200 { status: "awaiting_input", interruptId, request: { type: "escalation", ticketId, category, priority, reason: "policy" } }`. Brak kontekstu w bazie wiedzy daje to samo z `reason: "no_relevant_context"`, a szkic bez poprawnego cytowania z `reason: "unverified_citations"`. Ponowny `POST …/triage` zwraca ten sam `interruptId` bez nowego biegu.
- `POST /v1/tickets/T-1001/triage/resume` z rolą `support:lead`, nagłówkiem `idempotency-key` i body `{ interruptId, assignee: "lead_1" }` zwraca `{ status: "completed", outcome: "escalated", assignee: "lead_1", … }`, a `AuditLog` ma wpis `triage.escalated`. Powtórzenie z tym samym kluczem zwraca tę samą odpowiedź; nowy klucz → `409 NO_PENDING_APPROVAL`.
- Ticket `closed` albo `resolved` (`T-1002`) daje `{ status: "completed", outcome: "skipped" }` bez wywołania modelu. Nieznany ticket → `outcome: "not_found"`.
- Reguła eskalacji pochodzi z env: `TRIAGE_ESCALATE_CATEGORIES` (domyślnie `refund`) i `TRIAGE_ESCALATE_PRIORITIES` (domyślnie `high,urgent`).
- Dwa równoczesne żądania na ten sam ticket: drugie dostaje `409 THREAD_BUSY`.
- Bramka `npm run typecheck && npm run lint && npm test && npm run test:integration` jest zielona.

### Key Discoveries:

- Kod węzła przed `interrupt` wykonuje się ponownie przy wznowieniu, więc audyt i inne efekty idą dopiero po `interrupt` (`docs/plan-implementacji/etap-06-graf-triage.md:51-56`).
- Nowy bieg na zakończonym wątku zachowuje pola stanu z poprzedniego biegu (ustalenie 23), a zwrócenie `undefined` czyści pole (ustalenie 24): stąd reset w `load_ticket` (zadanie 10.5).
- Nazwa węzła nie może być nazwą pola stanu (ustalenie 29): węzły `snake_case`, pola `camelCase`.
- `Annotation` jest zakazane (CLAUDE.md); stan na `StateSchema` + `ReducedValue` z Zod. Domyślna `category = "other"` musi być widoczna w stanie bez węzła, który ją ustawia (test z 6.1).
- Etap 11 i etap 10 wygrywają z wcześniejszymi zadaniami (`etap-10-uzupelnienia-po-przegladzie.md:7-8`).

## What We're NOT Doing

- Time travel (zadanie 6.2): `listCheckpoints`, fork, replay i CLI.
- Adapter Postgres dla `AuditLog` i ponawianie zapisu audytu (zadanie 10.2): zostają w S-06. Do tego czasu audyt nie przetrwa restartu.
- Limit żądań (zadanie 10.4, S-10), rejestr promptów i wersje promptów (zadanie 11.5, M-2), evale triage (etap 12).
- Zmiana statusu ticketu albo zapis `assignee` w `TicketRepository`: wynik triage żyje w stanie grafu i w audycie.
- Wysłanie szkicu klientowi: szkic wraca tylko do pracownika.
- SSE dla triage: odpowiedź to jeden JSON.
- Studio LangGraph (zadanie 9.1).

## Implementation Approach

Od środka na zewnątrz. Faza 1 dodaje porty i konfigurację, na których stoi graf. Faza 2 buduje graf z testami na `fakeModel()` i `MemorySaver` oraz podłącza go w `createCore`. Faza 3 dokłada wspólny `IdempotencyInterceptor` z zadania 7.3 i sprzątanie kluczy. Faza 4 wystawia endpointy. Każda faza kończy się zieloną bramką i commitem na gałęzi `ticket-triage`.

Decyzje z planowania (2026-12-06):

| Decyzja | Wybór |
|---|---|
| Zakres | 6.1, 7.6, 10.5, część triage z 10.7; bez 6.2 |
| Audyt | Minimalny port `AuditLog` z adapterem w pamięci; Postgres w S-06 |
| Idempotencja wznowienia | Pełne zadanie 7.3: `IdempotencyInterceptor` i sprzątanie kluczy |
| Współbieżność | `ThreadLease` na wątku `triage:<tenant>:<ticket>`, `409 THREAD_BUSY` |
| Brak kontekstu z bazy wiedzy | Eskalacja z `reason: "no_relevant_context"` |
| Szkic bez poprawnego cytowania | Eskalacja z `reason: "unverified_citations"` |
| Reguła eskalacji | Z env: `TRIAGE_ESCALATE_CATEGORIES`, `TRIAGE_ESCALATE_PRIORITIES` |
| Cytowania szkicu | Structured output `{ draftReply, citedSourceIds }`, filtr w kodzie, `sources` w wyniku |
| Ticket `closed`/`resolved` | Nowy `outcome: "skipped"`, bez modelu |

## Critical Implementation Details

- **Kolejność w `escalate`.** Najpierw `interrupt`, potem `EscalationResumeSchema.parse`, a dopiero potem `audit.append` i aktualizacja stanu. Zły payload wznowienia rzuca błąd w węźle, a przerwanie dalej czeka.
- **Identyfikator przerwania (sprawdzone w przeglądzie, `@langchain/langgraph` 1.7.7).** `invoke` zwraca `{ ...values, __interrupt__: Interrupt[] }`, gdzie `Interrupt = { id?, value? }` (`dist/constants.d.ts:170-178`). `getState(config).tasks[].interrupts[]` ma te same obiekty (`dist/pregel/types.d.ts:370-388`). `id` to 32 znaki hex (`dist/interrupt.js:89`). `new Command({ resume: { [interruptId]: value } })` działa jako mapa tylko wtedy, gdy każdy klucz pasuje do `/^[0-9a-f]{32}$/` (`dist/pregel/loop.js:936-938`); inny klucz sprawia, że cały obiekt staje się jedną wartością wznowienia. Dlatego DTO waliduje `interruptId` tym regexem. Dopisz to ustalenie do `docs/plan-implementacji/ustalenia.md`.
- **Reguła tekstowa w `src/graphs/` (przegląd F5).** `tests/support/import-graph.ts` zabrania w `src/graphs/**` tekstu pasującego do `/\b\w*Annotation\b/`, także w komentarzach. Nie pisz tego słowa w kodzie ani komentarzach grafu.
- **Koszt biegu (przegląd F1).** Węzły nie czytają `usage_metadata` z wyniku. Serwis triage dokłada do `callbacks` biegu handler z `handleLLMEnd`, który dla każdej wiadomości z `output.generations` woła `usage.record(env.MODEL, message, requestId)` i sumuje `costUsd`. Wpis logu `ticket triage` ma tę sumę (`null`, gdy żadne wywołanie nie miało `usage_metadata`).
- **`fakeModel` w testach (przegląd F1).** `fakeModel().structuredResponse(v)` zwraca zawsze tę samą `v`, ignoruje schemat i config, a ścieżka structured nie zwiększa `callCount`. Każdy węzeł dostaje więc własny `fakeModel`, a test „zero wywołań modelu” owija `withStructuredOutput` w `vi.spyOn`.
- **Kto wznawia.** `decidedBy` (`userIdHash` leada) dokłada serwis do wartości wznowienia; klient go nie podaje. Body ma tylko `interruptId` i `assignee`.

### Addendum po przeglądzie implementacji (2026-12-06)

Zmiany po `/10x-impl-review` (`reviews/impl-review.md`):

- **Koszt biegu (F9).** Serwis liczy koszt istniejącym `RunUsageCollector` (`src/observability/run-usage.ts`). `costUsd` jest `null`, gdy żadne wywołanie nie miało `usage_metadata` albo gdy któreś wywołanie nie ma ceny w tabeli cen. Tak samo liczą rozmowy.
- **Bez timeoutu węzła `classify` (F3).** LangGraph stosuje `timeout` węzła do każdej próby, a 30 s jest krótsze niż `MODEL_TIMEOUT_MS` (60 s), więc wolne, poprawne wywołanie byłoby ucinane i kończyło się 500. Limit czasu daje `RUN_TIMEOUT_MS` biegu i `MODEL_TIMEOUT_MS` modelu.
- **Uszkodzony szkic (F1).** Szkic, który nie pasuje do `TriageDraftSchema` (za długi, złe id cytowania), eskaluje z `unverified_citations` zamiast kończyć bieg błędem.
- **`rationale` bez limitu długości (F4).** Węzeł nie używa tego pola, więc nie może ono zepsuć klasyfikacji.
- **Klucz idempotencji w zakresie użytkownika (F2).** `requestHash(method, path, body, actorUserIdHash)`: interceptor działa przed sprawdzeniem roli w serwisie, więc inny użytkownik tenanta z tym samym kluczem dostaje 422 zamiast zapisanej odpowiedzi.

## Phase 1: Porty, wątek triage i konfiguracja

### Overview

Rdzeń dostaje porty `Clock` i `AuditLog`, identyfikator wątku triage, typy domeny triage i dwie zmienne env z regułą eskalacji.

### Changes Required:

#### 1. Typy domeny triage

**File**: `src/domain/triage.ts`

**Intent**: Jedno źródło wartości kategorii, priorytetów, wyników i powodów eskalacji, którego używają env, graf i API. Domena nie importuje LangChain ani Nest.

**Contract**:
```ts
export const TRIAGE_CATEGORIES = ["billing", "technical", "refund", "other"] as const;
export const TRIAGE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TriageOutcome = "auto_replied" | "escalated" | "not_found" | "skipped";
export type EscalationReason = "policy" | "no_relevant_context" | "unverified_citations";
export const TRIAGE_SKIPPED_STATUSES: readonly TicketStatus[] = ["closed", "resolved"];
```

#### 2. Port `Clock`

**File**: `src/ports/clock.ts`, `tests/fakes/fixed-clock.ts`

**Intent**: Czas dla wpisów audytu, podmienialny w testach.

**Contract**: `interface Clock { now(): Date }`, `systemClock: Clock`. Fałszywka `FixedClock` z `set(now: Date)` w `tests/fakes/` (tego kształtu użyje 10.4).

#### 3. Port `AuditLog` z adapterem w pamięci

**File**: `src/ports/audit-log.ts`, `src/adapters/in-memory-audit-log.ts`, `tests/support/contracts/audit-log.contract.ts`

**Intent**: Docelowy kontrakt audytu, na który S-06 dopisze adapter Postgres. Wpis ma tylko identyfikatory, bez treści ticketu.

**Contract**:
```ts
interface AuditEntry {
  type: string;            // "triage.escalated"
  tenantId: string;
  actorUserIdHash: string; // who decided
  subjectId: string;       // ticketId
  details: Record<string, string>;
  at: Date;
}
interface AuditLog {
  append(entry: AuditEntry): Promise<void>;
  list(tenantId: string, subjectId: string): Promise<AuditEntry[]>;
}
```
Test kontraktowy: `append` potem `list` zwraca wpis; inny tenant nie widzi wpisu; kolejność wstawiania zachowana.

#### 4. Wątek triage

**File**: `src/memory/thread-id.ts`

**Intent**: Wątek checkpointera i lease dla triage jednego ticketu.

**Contract**: `threadIds.triage(tenantId: string, ticketId: string): string` → `triage:<tenantId>:<ticketId>`; oba segmenty przez `assertIdSegment`.

#### 5. Reguła eskalacji w env

**File**: `src/config/env.ts`, `.env.example`

**Intent**: Lista kategorii i priorytetów, które kończą się eskalacją, bez zmiany kodu.

**Contract**: `TRIAGE_ESCALATE_CATEGORIES` (domyślnie `"refund"`) i `TRIAGE_ESCALATE_PRIORITIES` (domyślnie `"high,urgent"`): napis rozdzielony przecinkami, każdy element przycięty i sprawdzony przez `z.enum(TRIAGE_CATEGORIES)` / `z.enum(TRIAGE_PRIORITIES)`, wynik jako tablica bez powtórzeń. Nieznana wartość → błąd `loadEnv`. Pusty napis daje wartość domyślną (zachowanie `variable`).

#### 6. Porty w rdzeniu

**File**: `src/composition.ts`

**Intent**: `Core.ports` dostaje `audit` i `clock`, oba podmienialne przez `CoreOverrides`.

**Contract**: `CorePorts += { readonly audit: AuditLog; readonly clock: Clock }`; `CoreOverrides += { audit?: AuditLog; clock?: Clock }`. Obie wartości persystencji (`memory` i `postgres`) używają `InMemoryAuditLog` do S-06; komentarz przy polu mówi o tym wprost.

### Success Criteria:

#### Automated Verification:

- Test kontraktowy `AuditLog` przechodzi dla `InMemoryAuditLog`: `npx vitest run tests/unit/adapters`
- Testy `threadIds.triage` (poprawny wątek, `ticketId` z `:` → `VALIDATION_FAILED`) i `loadEnv` (wartości domyślne, lista `"refund,billing"`, nieznana kategoria → błąd) przechodzą
- Test architektury przechodzi, a `src/domain/triage.ts` nie importuje LangChain ani Nest
- Bramka: `npm run typecheck && npm run lint && npm test`

**Implementation Note**: Faza nie ma sprawdzeń ręcznych; po zielonej bramce przejdź dalej.

---

## Phase 2: Graf triage

### Overview

Graf `ticket-triage` z węzłami `load_ticket`, `classify`, `draft_reply`, `escalate`, run config z `requestId` i pole `Core.triageGraph`.

### Changes Required:

#### 1. Stan grafu

**File**: `src/graphs/ticket-triage/state.ts`

**Intent**: Stan zgodny z zadaniem 6.1, rozszerzony o źródła szkicu, powód eskalacji i wynik `skipped`.

**Contract**: `TriageState = new StateSchema({ tenantId, ticketId, ticket?: { id, subject, status, remainingRefundableMinor }, category (default "other"), priority (default "normal"), draftReply?, sources?: SourceRef[], escalationReason?: EscalationReason, assignee?, notes: ReducedValue (append), outcome?: TriageOutcome })`. Jeśli przy `exactOptionalPropertyTypes` aktualizacja nie przyjmuje `undefined`, pola jednego biegu dostają `.nullable().optional()` i są czyszczone przez `null` (zadanie 10.5).

#### 2. Reguła i schematy

**File**: `src/graphs/ticket-triage/routing.ts`, `src/graphs/ticket-triage/schemas.ts`

**Intent**: Czysta funkcja reguły z env i schematy structured output oraz wznowienia.

**Contract**:
```ts
function routeAfterClassify(
  state: { category: TriageCategory; priority: TriagePriority },
  rule: { categories: readonly TriageCategory[]; priorities: readonly TriagePriority[] },
): "draft_reply" | "escalate";
const TriageClassificationSchema; // { category, priority, rationale: max 300 }, meta title "triage_classification"
const TriageDraftSchema;          // { draftReply: string max 2000, citedSourceIds: string[] of ^S\d{1,2}$ }, title "triage_draft"
interface EscalationRequest { type: "escalation"; ticketId; category; priority; reason: EscalationReason }
const EscalationResumeSchema = z.object({ assignee: z.string().regex(ID_SEGMENT), decidedBy: z.string().min(1) });
```

#### 3. Prompty

**File**: `src/graphs/ticket-triage/prompts.ts`

**Intent**: Prompt klasyfikacji i prompt szkicu. Temat ticketu to tekst klienta, więc trafia do modelu jako dane w znaczniku z escapowaniem (`escapeDocumentText`), nie jako polecenie. Prompt szkicu dostaje fragmenty przez `formatDocumentsForModel` z id `S1…Sn` i każe cytować tylko te id.

**Contract**: `buildClassifyMessages(ticket)` i `buildDraftMessages(ticket, documents)` zwracają tablice wiadomości.

#### 4. Węzły

**File**: `src/graphs/ticket-triage/nodes/load-ticket.ts`, `classify.ts`, `draft-reply.ts`, `escalate.ts`

**Intent**:
- `load_ticket`: `tickets.findById(tenantId, ticketId)`. Zwraca `Command` z resetem wszystkich pól jednego biegu (`ticket`, `category: "other"`, `priority: "normal"`, `draftReply`, `sources`, `escalationReason`, `assignee`, `outcome`), a `notes` zostają. Brak ticketu → `goto: END`, `outcome: "not_found"`. Status w `TRIAGE_SKIPPED_STATUSES` → `goto: END`, `outcome: "skipped"`. Inaczej `goto: "classify"`. Rejestracja z `ends: ["classify", END]`.
- `classify`: `classifyModel.withStructuredOutput(TriageClassificationSchema)`, bez `includeRaw` (przegląd F1: `fakeModel` ignoruje config i zwraca gołą wartość). Rejestracja z `timeout: 30_000` i `retryPolicy: { maxAttempts: 3, initialInterval: 500, retryOn }`, gdzie `retryOn` przepuszcza tylko błędy parsowania structured output (`OutputParserException`, `ZodError`). Błędy HTTP ponawia już sam model (`MODEL_MAX_RETRIES`), a `NodeTimeoutError` nie jest ponawiany, więc węzeł nie mnoży prób do 9 (przegląd F3). Po nim krawędź warunkowa `routeAfterClassify` z regułą z env; `escalationReason: "policy"` ustawia `escalate`, gdy go nie ma w stanie.
- `draft_reply`: `retriever.retrieve(ticket.subject, { tenantId })`. `no_relevant_context` → `Command({ goto: "escalate", update: { escalationReason: "no_relevant_context" } })`. Inaczej fragmenty dostają id `S1…Sn`, `draftModel` zwraca `TriageDraftSchema` (bez `includeRaw`), a funkcja `verifyDraftCitations` zostawia tylko id z pobranych fragmentów. Zero poprawnych cytowań → `goto: "escalate"` z `unverified_citations`. Inaczej `goto: END` z `{ draftReply, sources, outcome: "auto_replied", notes: "drafted" }`. Rejestracja z `ends: ["escalate", END]`.
- `escalate`: `interrupt<EscalationRequest>(…)` z `reason = state.escalationReason ?? "policy"`, potem `EscalationResumeSchema.parse`, potem `audit.append({ type: "triage.escalated", tenantId, actorUserIdHash: decidedBy, subjectId: ticketId, details: { assignee, category, priority, reason }, at: clock.now() })`, na końcu `{ assignee, outcome: "escalated", notes: "escalated" }`.

**Contract**: `verifyDraftCitations(cited: string[], documents: { id: string; source: SourceRef }[]): SourceRef[]` w `draft-reply.ts`, bez duplikatów, w kolejności cytowania.

#### 5. Graf i run config

**File**: `src/graphs/ticket-triage/graph.ts`, `src/graphs/ticket-triage/run-config.ts`

**Intent**: Fabryka grafu i konfiguracja biegu z zadania 10.7.

**Contract**:
```ts
function createTicketTriageGraph(deps: {
  tickets: TicketRepository; retriever: Retriever;
  classifyModel: BaseChatModel; draftModel: BaseChatModel; // osobne, żeby test dał każdemu węzłowi inną odpowiedź (F1)
  audit: AuditLog; clock: Clock;
  rule: { categories: readonly TriageCategory[]; priorities: readonly TriagePriority[] };
  checkpointer: BaseCheckpointSaver;
});
type TriageGraph = ReturnType<typeof createTicketTriageGraph>;
function buildTriageRunConfig(input: {
  tenantId: string; ticketId: string; requestId: string; signal: AbortSignal;
  callbacks: BaseCallbackHandler[]; recursionLimit: number;
}); // { configurable: { thread_id: threadIds.triage(...) }, recursionLimit, signal, callbacks,
    //   runName: "ticket-triage", tags: ["graph:triage", `tenant:${tenantId}`], metadata: { tenantId, ticketId, requestId } }
```

#### 6. Podłączenie w rdzeniu

**File**: `src/composition.ts`

**Intent**: `Core.triageGraph` z `classifyModel` i `draftModel` równymi `models.utility`, na retrieverze, `ports.audit`, `ports.clock` i `persistence.checkpointer`, budowany w tym samym bloku `try` co agenci.

**Contract**: `Core += { readonly triageGraph: TriageGraph }`.

### Success Criteria:

#### Automated Verification:

- `tests/graph/ticket-triage.test.ts` przechodzi (`fakeModel().structuredResponse(…)`, `MemorySaver`, `staticRetriever`, `InMemoryAuditLog`, `FixedClock`), z przypadkami:
  - `category` = `"other"` w stanie, gdy żaden węzeł jej nie ustawił;
  - `billing`/`normal` z fragmentem i cytowaniem `S1` → `auto_replied`, `draftReply`, `sources[0].id === "S1"`;
  - `refund` → przerwanie z `type: "escalation"`, `reason: "policy"`;
  - `high` przy regule z env bez `high` → szkic, nie eskalacja;
  - retriever `no_relevant_context` → przerwanie z `reason: "no_relevant_context"`;
  - szkic cytuje tylko nieznane `S9` → przerwanie z `reason: "unverified_citations"`;
  - wznowienie `{ assignee: "a b" }` → błąd, przerwanie dalej czeka, audyt pusty;
  - wznowienie `{ assignee: "lead_1", decidedBy }` → `escalated`, jeden wpis `triage.escalated` z `at` z `FixedClock`;
  - `T-9999` → `not_found`; `T-1002` (`closed`) → `skipped` i zero wywołań `withStructuredOutput` na obu modelach (spy);
  - ponowny triage po eskalacji czyści `assignee` i `outcome`; ponowny triage po szkicu czyści `draftReply` przed eskalacją (zadanie 10.5);
  - bieg z `recursionLimit: 25` bez `GraphRecursionError`.
- Testy `routeAfterClassify`, `verifyDraftCitations` i `buildTriageRunConfig` (`thread_id: "triage:t1:T-1001"`, `runName`, `metadata.requestId`) przechodzą
- Test kompozycji: `createCore` z `testEnv()` ma `triageGraph`
- Bramka: `npm run typecheck && npm run lint && npm test`

**Implementation Note**: Faza nie ma sprawdzeń ręcznych; po zielonej bramce przejdź dalej.

---

## Phase 3: Interceptor idempotencji

### Overview

Zadanie 7.3 w całości: `IdempotencyInterceptor` dla Nest i sprzątanie wygasłych kluczy z indeksem na `created_at`.

### Changes Required:

#### 1. Interceptor

**File**: `src/api/common/idempotency/idempotency.interceptor.ts`, `src/api/common/idempotency/request-hash.ts`

**Intent**: Wymagany nagłówek `idempotency-key` (`^[A-Za-z0-9_-]{8,128}$`, brak albo zły format → 400 `VALIDATION_FAILED`). Wynik `begin`: `new` → handler, potem `complete(statusCode, body)`, przy błędzie `abandon` i błąd dalej; `in_progress` → 409 `IDEMPOTENCY_IN_PROGRESS`; `completed` → ten sam status i body bez handlera; `mismatch` → 422 `IDEMPOTENCY_KEY_REUSED`. Guard działa przed interceptorem, więc `tenantId` jest znany.

**Contract**: `IdempotencyInterceptor implements NestInterceptor` (wstrzykuje `CORE`); `requestHash(method, path, body): string` = `sha256(\`${method} ${path}\n${stableStringify(body)}\`)` z posortowanymi kluczami obiektów.

#### 2. Sprzątanie kluczy

**File**: `src/ports/idempotency-store.ts`, `src/adapters/pg-idempotency-store.ts`, `src/adapters/in-memory-idempotency-store.ts`, `src/memory/migrations.ts`, `src/api/common/idempotency/idempotency-cleanup.ts`

**Intent**: Tabela `idempotency_keys` nie rośnie bez końca. Port dostaje `purgeExpired(): Promise<number>`; Postgres robi `DELETE … WHERE created_at < now() - interval '24 hours'`. Nest uruchamia sprzątanie przy starcie i co godzinę (timer `unref`, zatrzymany przy zamknięciu modułu); błąd sprzątania trafia do logu, nie zatrzymuje aplikacji.

**Contract**: migracja `003_idempotency_created_at`: `CREATE INDEX IF NOT EXISTS idempotency_keys_created_at ON idempotency_keys (created_at);`. Test kontraktowy `IdempotencyStore` dostaje przypadek `purgeExpired`.

### Success Criteria:

#### Automated Verification:

- `tests/unit/api/idempotency.test.ts` na kontrolerze testowym `POST /v1/test/echo` z licznikiem: powtórzenie z tym samym kluczem → to samo body, licznik 1; inne body z tym samym kluczem → 422; klucz `in_progress` → 409; handler rzuca, potem ponowienie → licznik 2; brak nagłówka → 400
- Test kontraktowy `purgeExpired` przechodzi dla obu adapterów
- Test integracyjny: migracja `003` tworzy indeks, sprzątanie usuwa wpis starszy niż 24 h: `npm run test:integration`
- Bramka: `npm run typecheck && npm run lint && npm test && npm run test:integration`

**Implementation Note**: Faza nie ma sprawdzeń ręcznych; po zielonej bramce przejdź dalej.

---

## Phase 4: Endpointy triage

### Overview

Zadanie 7.6: `TicketsModule` z `POST /v1/tickets/:ticketId/triage` i `POST /v1/tickets/:ticketId/triage/resume`.

### Changes Required:

#### 1. DTO

**File**: `src/api/tickets/dto.ts`

**Intent**: Walidacja ścieżki i body oraz kształt odpowiedzi.

**Contract**: `ticketIdSchema` = `/^T-\d{4,}$/`; `resumeBodySchema = { interruptId: /^[0-9a-f]{32}$/, assignee: ID_SEGMENT }` (zły `interruptId` albo `assignee` z `:` → 400, przegląd F4);
```ts
type TriageResult =
  | { status: "completed"; outcome: TriageOutcome; category: string; priority: string;
      draftReply?: string; sources?: SourceRef[]; assignee?: string }
  | { status: "awaiting_input"; interruptId: string; request: EscalationRequest };
```

#### 2. Serwis

**File**: `src/api/tickets/triage.service.ts`

**Intent**: Wzorzec z `ConversationsService`: rola, lease na `threadIds.triage`, timeout `RUN_TIMEOUT_MS`, `ActiveRuns`, zwolnienie lease w `finally` i jeden wpis logu `ticket triage` (`requestId`, `tenantId`, `ticketId`, `outcome`, `durationMs`, `costUsd`; bez tematu ticketu i szkicu).
- `triage`: rola `support:agent`. Gdy `getState` pokazuje czekające przerwanie eskalacji, zwraca `awaiting_input` z jego `id` bez nowego biegu. Inaczej `invoke({ tenantId, ticketId }, buildTriageRunConfig(…))` i mapowanie wyniku na `TriageResult`.
- `resume`: rola `support:lead`. Brak czekającego przerwania albo inny `interruptId` → 409 `NO_PENDING_APPROVAL`. Inaczej `invoke(new Command({ resume: { [interruptId]: { assignee, decidedBy: identity.userIdHash } } }), config)`.

**Contract**: `TriageService.triage(identity, ticketId, requestId): Promise<TriageResult>`, `TriageService.resume(identity, ticketId, body, requestId): Promise<TriageResult>`.

#### 3. Kontroler i moduł

**File**: `src/api/tickets/triage.controller.ts`, `src/api/tickets/tickets.module.ts`, `src/api/app.module.ts`

**Intent**: Dwie trasy pod globalnym guardem; `resume` z `@UseInterceptors(IdempotencyInterceptor)`. `requestId` z `req.id`.

**Contract**: `@Controller("tickets")`, `@Post(":ticketId/triage")`, `@Post(":ticketId/triage/resume")`, oba `@HttpCode(200)`.

#### 4. Dokumentacja

**File**: `README.md` (sekcja API), `docs/plan-implementacji/ustalenia.md` (jeśli kształt przerwania różni się od planu)

**Intent**: Przykłady `curl` dla triage i wznowienia z nagłówkami tożsamości i `idempotency-key`.

### Success Criteria:

#### Automated Verification:

- `tests/unit/api/triage.test.ts` na `startTestApp` z `fakeModel()`, `vectorIndex: StaticVectorIndex` i `CountingEmbeddings` z `tests/fakes/` (jak testy S-05; `CoreOverrides` nie ma pola `retriever`, przegląd F2). Multi-query na fałszywym modelu przy nieudanym parsowaniu wraca do `[query]`:
  - bez roli `support:agent` → 403;
  - `billing` z fragmentem → `completed`, `auto_replied`, `sources`;
  - `refund` → `awaiting_input`; ponowny `POST` → to samo `interruptId`, model nie wywołany drugi raz;
  - wznowienie przez `support:agent` → 403; przez `support:lead` → `escalated` z `assignee`, audyt ma wpis;
  - powtórzenie wznowienia z tym samym kluczem → ta sama odpowiedź; z nowym kluczem → 409 `NO_PENDING_APPROVAL`;
  - `interruptId` w poprawnym formacie, ale inny niż czekający → 409 `NO_PENDING_APPROVAL`; `interruptId` spoza `/^[0-9a-f]{32}$/` → 400; `assignee` z `:` → 400; zły `ticketId` → 400;
  - `T-1002` → `skipped`; `T-9999` → `not_found`;
  - handler kosztu: `handleLLMEnd` z wiadomością z `usage_metadata` daje `costUsd` w logu `ticket triage`;
  - dwa równoczesne `POST …/triage` na ten sam ticket (model wstrzymany w teście) → jedno 200, jedno 409 `THREAD_BUSY`
- Istniejący test architektury obejmuje `src/graphs/**` (reguła `^src/(?!api/)` bez `@nestjs/*`, reguła tekstowa „Annotation”) i przechodzi
- Bramka: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Na prawdziwym modelu i Postgresie z zaindeksowaną bazą wiedzy: `curl` triage `T-1001` daje szkic z cytowaniem albo eskalację z powodem; wynik zapisany w `plan.md`
- Ticket o zwrot → `awaiting_input`; `curl` resume z rolą `support:lead` → `escalated`; trace w LangSmith ma `runName: ticket-triage` i `requestId`
- `T-1002` → `skipped` bez wywołania modelu (brak trace'u modelu)

**Implementation Note**: Po zielonej bramce zatrzymaj się na ręczne sprawdzenie przez człowieka.

---

## Testing Strategy

### Unit Tests:

- Reguła eskalacji z env, filtr cytowań, run config, `threadIds.triage`, parsowanie list w `loadEnv`.
- Graf na `fakeModel()` i `MemorySaver`: wszystkie ścieżki, wznowienie, reset pól jednego biegu, audyt po `interrupt`.
- Interceptor na kontrolerze testowym; endpointy na `startTestApp`.

### Integration Tests:

- Migracja `003` i `purgeExpired` w Postgresie.
- Graf korzysta z checkpointera z rdzenia; test API na `PERSISTENCE=memory` wystarcza, bo `PostgresSaver` sprawdzają testy z S-04.

### Manual Testing Steps:

1. `npm run db:up && npm run db:setup && npm run ingest -- --dir <kb> --tenant demo`, potem `npm run build && npm start`.
2. `curl -X POST localhost:3000/v1/tickets/T-1001/triage` z kluczem API i `x-user-roles: support:agent`.
3. Ticket o zwrot → zapisz `interruptId`, potem `curl …/triage/resume` z `x-user-roles: support:lead`, `idempotency-key` i `{ interruptId, assignee: "lead_1" }`.
4. `T-1002` → `skipped`.

## Performance Considerations

Triage to do trzech wywołań modelu: klasyfikacja, multi-query w retrieverze i szkic. Ponowienia HTTP robi tylko model (`MODEL_MAX_RETRIES`, domyślnie 2); węzeł `classify` ponawia wyłącznie błędy parsowania. Timeout biegu `RUN_TIMEOUT_MS` i lease jak w rozmowach. Sprzątanie kluczy idempotencji raz na godzinę, na indeksie.

## Migration Notes

Migracja `003_idempotency_created_at` tylko dodaje indeks (`IF NOT EXISTS`). Nowe zmienne env mają wartości domyślne, więc istniejące `.env` działają bez zmian.

## References

- Roadmapa: `context/foundation/roadmap.md:257-266` (S-07)
- Plan alternatywny: `docs/PLAN-ALTERNATYWNY.md:128-133`
- Zadania: `docs/plan-implementacji/etap-06-graf-triage.md` (6.1), `etap-07-api-nestjs.md:124-160` (7.3), `:300-325` (7.6), `etap-10-uzupelnienia-po-przegladzie.md:292-325` (10.5), `:371-419` (10.7)
- Wzorce: `src/api/conversations/conversations.service.ts`, `src/agents/support/run-config.ts`, `src/tools/format-documents.ts`, `tests/support/contracts/idempotency-store.contract.ts`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Porty, wątek triage i konfiguracja

#### Automated

- [x] 1.1 Test kontraktowy AuditLog przechodzi dla InMemoryAuditLog — 5904b84
- [x] 1.2 Testy threadIds.triage i loadEnv z regułą eskalacji przechodzą — 5904b84
- [x] 1.3 Test architektury przechodzi, domena triage bez LangChain i Nest — 5904b84
- [x] 1.4 Bramka typecheck, lint, test zielona — 5904b84

### Phase 2: Graf triage

#### Automated

- [x] 2.1 tests/graph/ticket-triage.test.ts przechodzi ze wszystkimi ścieżkami — 8ee6dc2
- [x] 2.2 Testy routeAfterClassify, verifyDraftCitations i buildTriageRunConfig przechodzą — 8ee6dc2
- [x] 2.3 Test kompozycji: createCore ma triageGraph — 8ee6dc2
- [x] 2.4 Bramka typecheck, lint, test zielona — 8ee6dc2

### Phase 3: Interceptor idempotencji

#### Automated

- [x] 3.1 tests/unit/api/idempotency.test.ts przechodzi — 66221f2
- [x] 3.2 Test kontraktowy purgeExpired przechodzi dla obu adapterów — 66221f2
- [x] 3.3 Test integracyjny migracji 003 i sprzątania przechodzi — 66221f2
- [x] 3.4 Bramka typecheck, lint, test, test:integration zielona — 66221f2

### Phase 4: Endpointy triage

#### Automated

- [x] 4.1 tests/unit/api/triage.test.ts przechodzi z wyścigiem i idempotencją — 56d3c61
- [x] 4.2 Istniejący test architektury obejmuje src/graphs i przechodzi — 56d3c61
- [x] 4.3 Bramka typecheck, lint, test, test:integration zielona — 56d3c61

#### Manual

- [ ] 4.4 curl triage T-1001 na prawdziwym modelu daje szkic z cytowaniem albo eskalację z powodem
- [ ] 4.5 Ticket o zwrot: awaiting_input, resume przez support:lead daje escalated, trace z requestId
- [ ] 4.6 T-1002 daje skipped bez wywołania modelu
