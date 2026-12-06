# Zwrot z zatwierdzeniem, dokładnie raz, z trwałym audytem — plan implementacji

## Overview

Agent rozmowy (`conversationAgent`) dostaje narzędzie `request_refund`. Zwrot powyżej `REFUND_AUTO_APPROVE_LIMIT_MINOR` czeka na decyzję człowieka. Na decyzję czeka też zwrot poniżej limitu, którego kwoty i ticketu nie podał pracownik. Czekanie odbywa się przez `humanInTheLoopMiddleware` w trybie `per_call`. Pracownik z rolą `support:agent` widzi czekające zatwierdzenie i może je odrzucić. Zatwierdzić albo zmienić kwotę może tylko osoba z rolą `refund:approve` (ADR 0004). Decyzja idzie przez `POST /v1/conversations/:conversationId/approvals/:interruptId` z `Idempotency-Key`. Zwrot zapisuje workflow w Functional API przez `TicketRepository.recordRefund`, który sprawdza reguły domeny w chwili zapisu w jednej sekcji krytycznej (w Postgresie `SELECT … FOR UPDATE`). Ponowienie z tym samym `refundId` zwraca zapisany wynik. Każda decyzja (`approval.decided`) i każdy skutek (`refund.executed`, `refund.rejected`) trafia do tabeli `audit_events` w Postgresie.

Wycinek S-06 z `context/foundation/roadmap.md:244-255` (MS-08). Zadania planu głównego: 5.1 (workflow), 5.2 (narzędzie `request_refund`), 5.3 (HITL, `APPROVAL_POLICY`, `canDecide`, ADR 0004), 5.4 (część: `getPendingApprovals`, `PendingApproval`, scenariusze zwrotu), 7.5 (decyzja i `GET` rozmowy, bez `DELETE`), 10.2 (trwały audyt), 10.3 (role w kontekście narzędzia), 11.15 (tylko `humanAuthorizedRefund` i `refundNeedsApproval`, bez MCP), 11.22 (tylko redakcja powodu), 11.24, 11.25, 11.26 (pakiet decyzji, `ticketNow` i sprawdzenie `REFUND_EXECUTED` w `finalizeSupportAnswer` zamiast evala) oraz T26 (opcja 2). Testy wyścigów: RF2, RF19, RF20.

Praca na gałęzi `refund-with-approval`, do `main` przez PR.

## Current State Analysis

- Żadnej części zwrotu nie ma w kodzie. `src/workflows/` ma tylko `.gitkeep`. Narzędzia: `search_knowledge_base` i `get_ticket` (`src/agents/support/support.tools.ts:8-16`, `src/tools/tool-names.ts:2-5`). W agencie nie ma `humanInTheLoopMiddleware` ani `interrupt`.
- `TicketRepository` ma tylko `findById` (`src/ports/ticket-repository.ts:3-6`). `InMemoryTicketRepository` czyta seed (`src/adapters/seed-tickets.ts`: T-1001 25000 `open` bez zwrotów, T-1002 9900 `closed`, T-1003 50000 `pending` ze zwrotem R-1 10000). Adaptera Postgres ani tabeli ticketów nie ma.
- Domena: `Refund { id, amountMinor, reason, approvedBy, createdAt }`, `Ticket`, `remainingRefundableMinor` (`src/domain/ticket.ts:3-28`). Brak `RefundPolicy`, `evaluateRefund`, `requiresHumanApproval`, `applyRefund`.
- Env: `REFUND_AUTO_APPROVE_LIMIT_MINOR` (domyślnie 10000) i `REFUND_MAX_AMOUNT_MINOR` (domyślnie 100000) z walidacją `auto ≤ max` (`src/config/env.ts:128-129, 209-215`). Kod ich jeszcze nie czyta.
- Audyt: port `AuditEntry { type, tenantId, actorUserIdHash, subjectId, details: Record<string, string>, at }`, `AuditLog { append, list }` (`src/ports/audit-log.ts:4-21`). Jest tylko `InMemoryAuditLog` dla obu wartości `PERSISTENCE` (`src/composition.ts:70-74, 231, 275-276`). Kontrakt: `tests/support/contracts/audit-log.contract.ts`. Jedyny piszący to węzeł `escalate` triage (`src/graphs/ticket-triage/nodes/escalate.ts:24`).
- Migracje w kodzie: `001_app_tables`, `002_index_versions`, `003_idempotency_created_at` (`src/memory/migrations.ts:22-74`). Runner działa w jednej transakcji z advisory lock.
- Role: `ROLES.refundApprove`, `supportAgent`, `supportLead` (`src/domain/identity.ts:2-6`). `ToolContext` ma tylko `{ tenantId, userIdHash, requestId }` (`src/tools/tool-context.ts:6-25`), więc role nie docierają do narzędzi.
- Rozmowa: jedyny endpoint to `POST /v1/conversations/:conversationId/messages` (SSE). Kolejność w serwisie: `assertRole(support:agent)`, potem lease, potem otwarcie SSE (`src/api/conversations/conversations.service.ts:34-141`). `__interrupt__` z `updates` zamienia się w zdarzenie SSE `approval_required { interruptId, toolName, allowedDecisions }` (`src/api/conversations/stream-events.ts:13-23, 63-82`, `src/api/common/sse/sse-event.ts:4-9`). Serwis i tak wysyła potem `final` z `finalizeSupportAnswer`.
- Wzorzec HITL i wznowienia: triage (`src/api/tickets/triage.service.ts:33-50, 110-130, 138-203`). Czekające przerwanie czyta z `graph.getState(...).tasks[].interrupts`, wznawia przez `Command({ resume: { [interruptId]: value } })`. Przy braku przerwania rzuca `NO_PENDING_APPROVAL`, bo wznowienie bez czekającego przerwania nic nie robi. Ma też `runLeased` z lease, `ActiveRuns` i timeoutem oraz `IdempotencyInterceptor` na endpoincie (`triage.controller.ts:37-47`).
- Kody `APPROVAL_PENDING` (409) i `INVALID_DECISION` (422) są zdefiniowane, ale nieużywane (`src/errors/app-error.ts:11,16,30,35`).
- `supportAgent` (dla `/v1/chat`) nie ma checkpointera. `conversationAgent` ma te same narzędzia i middleware oraz checkpointer (`src/composition.ts:320-349`).
- `toolErrorSanitizerMiddleware` przepuszcza `GraphInterrupt` (`src/middleware/tool-error-sanitizer.ts:21,40`). Komentarz w `src/middleware/stack.ts:19-25` mówi, że HITL ma stać przed nim.
- `finalizeSupportAnswer` nie wie nic o przerwaniach ani wynikach narzędzi poza cytowaniami. `AnswerWarning = "NO_STRUCTURED_RESPONSE" | CitationWarning | "NO_RELEVANT_CONTEXT"` (`src/agents/support/finalize.ts:12, 34-64`).
- `redactText` i `hmacId` są w `src/observability/redact.ts:41, 50`.
- Pakiet `langchain` w `node_modules` ma `humanInTheLoopMiddleware` z `interruptMode: "per_call"`, `when(ToolCallRequest)` i `description` jako fabryką `(toolCall, state, runtime)` (`node_modules/langchain/dist/agents/middleware/hitl.d.ts:141-148, 286-320, 454`). ADR 0004 nie istnieje (`docs/adr/` ma 0001–0003). `evals/` jest pusty.

## Desired End State

- Pracownik (role `support:agent`) pisze „Zwróć 50 zł za T-1001, towar był uszkodzony.”. Agent wywołuje `request_refund { ticketId: "T-1001", amountMinor: 5000, reason }`, zwrot wykonuje się bez przerwania, narzędzie zwraca `REFUND_EXECUTED remaining=20000`, a audyt ma `refund.executed` z `approvedBy: "auto"`.
- Zwrot 25000 dla T-1001 daje w SSE `approval_required` i nie zapisuje zwrotu. `GET /v1/conversations/c1` zwraca `{ conversationId, messages, pendingApprovals: [{ interruptId, toolName: "request_refund", args, description, allowedDecisions: ["approve","edit","reject"], ticketNow: { status: "open", remainingMinor: 25000 } }] }`.
- `POST /v1/conversations/c1/approvals/<interruptId>` z rolami `support:agent,refund:approve`, `idempotency-key` i `{ "type": "approve" }` zwraca `200 { status: "completed", final }`. Ticket ma jeden zwrot 25000 z `approvedBy: "human"`. Audyt ma `approval.decided` (`decision: "approve"`, `outcome: "applied"`) i `refund.executed`.
- Ten sam `POST` z tym samym kluczem zwraca to samo body bez wywołania modelu. Nowy klucz daje `409 NO_PENDING_APPROVAL`, a zwrot nadal jest jeden (RF2).
- Zatwierdzenie bez `refund:approve` → `403 FORBIDDEN`, przerwanie czeka dalej. Odrzucenie z samym `support:agent` → `200 completed`, bez zwrotu. Model dostaje `defaultRejectMessage("request_refund")` albo komunikat pracownika.
- Edycja `{ type: "edit", args: { ticketId: "T-1001", amountMinor: 15000, reason } }` wykonuje zwrot 15000. Edycja z innym `ticketId` albo z `amountMinor: 0` → `422 INVALID_DECISION`, przerwanie czeka dalej.
- Nowa wiadomość w rozmowie z czekającym zatwierdzeniem → `409 APPROVAL_PENDING` jako JSON, bez otwarcia SSE i bez wywołania modelu.
- Ponowienie workflow z tym samym `refundId` po pełnym zwrocie → `executed` z `remainingMinor: 0` i audyt `refund.executed` z `replay: true` (RF19). Dwa równoległe zwroty 15000 na T-1001 → jeden `executed`, jeden `rejected` z `EXCEEDS_REMAINING`, na adapterze w pamięci i w Postgresie (RF20).
- Z `PERSISTENCE=postgres`: przerwanie przy 25000 przeżywa restart rdzenia, `approve` po restarcie daje dokładnie jeden zwrot w tabeli `ticket_refunds`, a wpisy audytu są w `audit_events`.
- Odpowiedź mówiąca o wykonanym zwrocie bez wyniku `REFUND_EXECUTED` w turze dostaje ostrzeżenie `UNBACKED_REFUND_CLAIM` i `needsHuman: true`. Odpowiedź z `get_ticket` bez wyniku w turze dostaje `ANSWER_WITHOUT_TOOL_RESULT` i `needsHuman: true` (T26).

### Key Discoveries:

- Wzorzec wznowienia z `NO_PENDING_APPROVAL`, lease i idempotencją: `src/api/tickets/triage.service.ts:110-203`. Testy do skopiowania: `tests/unit/api/triage.test.ts:131-226`.
- Kształt przerwania HITL jest już parsowany w `src/api/conversations/stream-events.ts:13-23`. Test na `request_refund` jest w `tests/unit/api/stream-events.test.ts:40-90`.
- W trybie `per_call` predykat `when` działa w `wrapToolCall` i uruchamia się ponownie przy wznowieniu. Musi więc być deterministyczny wobec stanu (`hitl.d.ts:17, 123`). Edycja jest sprawdzana schematem narzędzia, a błąd to `MiddlewareError` z `cause` `ZodError` (ustalenie 3 w `docs/plan-implementacji/ustalenia.md`).
- Typy wbudowanych middleware limitów trzeba rzutować pod `exactOptionalPropertyTypes` (ustalenie 55, `src/middleware/stack.ts:39-50`). Ten sam problem może dotyczyć konfiguracji HITL. Sprawdź `hitl.d.ts` przed rzutowaniem.
- Kontrakty do odtworzenia z planu głównego: `docs/plan-implementacji/etap-05-agent.md:3-120` (5.1, 5.2), `:120-250` (5.3), `etap-07-api-nestjs.md:249-300` (7.5), `etap-10-…:101-224` (10.2, 10.3), `etap-11-…:1168-1256` (11.15), `:1627-1685` (11.22), `:1738-1880` (11.24–11.26). Gdy kontrakt z planu nie zgadza się z kodem (np. `AuditEvent` kontra `AuditEntry`), obowiązują nazwy z kodu.

## What We're NOT Doing

- Bez `DELETE /v1/conversations/:id` z zadania 7.5. Usuwanie rozmów czeka na T23 i zadanie 11.17.
- Bez unieważniania zatwierdzenia, gdy ticket zmienił się od propozycji (T24, opcja 1). Chronią reguły przy zapisie i `ticketNow`.
- Bez zatwierdzania przez kogoś innego niż właściciel rozmowy (np. `support:lead` w kolejce zatwierdzeń). Wymaga nowego modelu własności rozmów (ADR 0004).
- Bez narzędzi MCP i `turnTouchedUntrustedTools` z 11.15. `refundNeedsApproval` przyjmuje `untrustedToolNames`, ale rdzeń podaje pusty zbiór.
- Bez `AGENTS.md`, `docs/WZORCE-AGENTOWE.md` i zmiany `MODEL_SPEC_REGEX` z 11.22. Bierzemy tylko redakcję powodu.
- Bez evala `refund_claim_consistent` i datasetu zachowania z 11.26 (`evals/` jest pusty). To samo sprawdzenie działa w `finalizeSupportAnswer` jako ostrzeżenie.
- Bez wpisu audytu `refund.proposed`. Propozycja bez decyzji jest widoczna tylko w checkpoincie.
- Bez `request_refund` w `supportAgent` (`/v1/chat`). Ten agent nie ma checkpointera, więc nie może czekać na zatwierdzenie.
- Bez strumieniowania odpowiedzi po decyzji. Endpoint decyzji zwraca JSON.
- Bez prawdziwych płatności. „Wykonanie zwrotu” to zapis w `ticket_refunds`.

## Implementation Approach

Od dołu do góry: domena i zapis z regułami w sekcji krytycznej, potem audyt, potem workflow i narzędzie, potem HITL w agencie, na końcu API. Każda warstwa ma własne testy, zanim użyje jej następna. Wyścigi sprawdzamy tam, gdzie powstają: w repozytorium (RF20), w workflow (RF19) i w API (RF2).

Kluczowe zasady:
- **Kod decyduje, model proponuje.** Kwotę, uprawnienia, warunek zwrotu i potrzebę zatwierdzenia liczy kod (`refundNeedsApproval`, `recordRefund`, `canDecide`), nie prompt.
- **Jeden predykat dla HITL i audytu.** `refundNeedsApproval` decyduje o przerwaniu w `when`. Na nim opiera się też `approvedBy` w narzędziu, więc zwrot zatwierdzony przez człowieka nigdy nie trafi do audytu jako `auto`.
- **Idempotencja na trzech poziomach.** `Idempotency-Key` na endpoincie. Ponowne sprawdzenie czekającego przerwania pod lease. `refundId = toolCallId` w repozytorium.

## Critical Implementation Details

- **Ponowne sprawdzenie pod lease.** `decide` szuka przerwania przed lease, żeby szybko zwrócić 409 i 403. Musi je jednak sprawdzić jeszcze raz po zdobyciu lease. Dwa zatwierdzenia z różnymi kluczami mogą oba przejść pierwsze sprawdzenie, a drugie wznowienie bez przerwania nic nie robi. Bez tego drugie zwróciłoby `completed`, zamiast `409 NO_PENDING_APPROVAL` (RF2). Tak samo `streamMessage` sprawdza `APPROVAL_PENDING` po zdobyciu lease i przed `SseWriter.open`.
- **Kolejność w `recordRefund`.** Najpierw obecność `refund.id` w tickecie (`alreadyRecorded: true`), dopiero potem `evaluateRefund`. Odwrotna kolejność odrzuci ponowienie wykonanego zwrotu z `EXCEEDS_REMAINING` (11.25). W `InMemoryTicketRepository` bez `await` między odczytem a zapisem. W `PgTicketRepository` jedna transakcja z `SELECT … FROM tickets WHERE tenant_id = $1 AND id = $2 FOR UPDATE`.
- **Sygnał przerwania.** Endpoint rozmowy zwalnia lease po przerwaniu biegu, choć narzędzie może jeszcze działać (`conversations.service.ts:113-114`). `request_refund` sprawdza `runtime.signal?.aborted` tuż przed wywołaniem workflow i wtedy nie wywołuje `recordRefund`.
- **Tickety w testach z Postgresem.** Z `PERSISTENCE=postgres` tickety pochodzą z tabeli. Żaden istniejący test w `tests/integration/` nie używa ticketów. Nowe testy integracyjne wstawiają swoje tickety przez `insertTickets`.
- **Limit zwrotu i HITL.** `toolCallLimitMiddleware` działa w `afterModel` (`node_modules/langchain/dist/agents/middleware/toolCallLimit.js:224-356`): zablokowane wywołania dostają `ToolMessage` z błędem, a router ich nie wykonuje. HITL w trybie `per_call` pomija `afterModel` (`hitl.js:596`) i działa tylko w `wrapToolCall`. Kolejność limitu i HITL w stosie nie ma więc znaczenia. Pierwsze wywołanie `request_refund` liczy się przed przerwaniem, a licznik przeżywa wznowienie i zeruje się dopiero w `afterAgent` (`toolCallLimit.js:360`). Druga próba po odrzuceniu w tym samym biegu jest więc blokowana bez nowego przerwania (11.24). HITL stoi przed `toolErrorSanitizerMiddleware`, bo w `wrapToolCall` pierwsze middleware jest najbardziej zewnętrzne.

## Phase 1: Domena i trwałe zwroty

### Overview

Reguły zwrotu w czystej domenie, zapis zwrotu z regułami w chwili zapisu, adapter Postgres dla ticketów, seed i testy wyścigu na poziomie repozytorium.

### Changes Required:

#### 1. Reguły zwrotu w domenie

**File**: `src/domain/refund.ts` (nowy), `tests/unit/domain/refund.test.ts`

**Intent**: Czyste funkcje z zadania 2.1, z których korzystają repozytorium, workflow, narzędzie i HITL. Bez importów z `langchain`, `@langchain/*` i `pg` (test architektury).

**Contract**:
```ts
interface RefundPolicy { autoApproveLimitMinor: number; maxAmountMinor: number }
type RefundRejectionReason = "TICKET_NOT_REFUNDABLE" | "EXCEEDS_REMAINING" | "EXCEEDS_MAX_AMOUNT" | "INVALID_AMOUNT";
function evaluateRefund(ticket: Ticket, amountMinor: number, policy: RefundPolicy): { ok: true } | { ok: false; reason: RefundRejectionReason };
// closed/resolved → TICKET_NOT_REFUNDABLE; amount ≤ 0 or not an integer → INVALID_AMOUNT;
// > maxAmountMinor → EXCEEDS_MAX_AMOUNT; > remainingRefundableMinor → EXCEEDS_REMAINING
function requiresHumanApproval(amountMinor: number, policy: RefundPolicy): boolean; // amountMinor > autoApproveLimitMinor
function applyRefund(ticket: Ticket, refund: Refund): Ticket; // new ticket with the refund appended
function refundPolicyFrom(env: Pick<Env, "REFUND_AUTO_APPROVE_LIMIT_MINOR" | "REFUND_MAX_AMOUNT_MINOR">): RefundPolicy; // in src/config or composition, not domain
```
Testy: granice (kwota równa limitowi nie wymaga zatwierdzenia, o 1 więcej wymaga), równa pozostałej kwocie przechodzi, o 1 więcej → `EXCEEDS_REMAINING`, T-1002 → `TICKET_NOT_REFUNDABLE`.

#### 2. Port `recordRefund`

**File**: `src/ports/ticket-repository.ts`

**Intent**: Zapis zwrotu, który sam rozstrzyga reguły w chwili zapisu i rozpoznaje ponowienie (11.25). Komentarz w porcie opisuje wymóg sekcji krytycznej.

**Contract**:
```ts
type RecordRefundResult =
  | { status: "recorded"; ticket: Ticket; alreadyRecorded: boolean }
  | { status: "rejected"; reason: RefundRejectionReason }
  | { status: "not_found" };
recordRefund(tenantId: string, ticketId: string, refund: Refund, policy: RefundPolicy): Promise<RecordRefundResult>;
// one critical section: refund.id present → recorded/alreadyRecorded: true; else evaluateRefund → rejected; else applyRefund → recorded/false
```

#### 3. Adapter w pamięci

**File**: `src/adapters/in-memory-ticket-repository.ts`

**Intent**: `recordRefund` w jednym synchronicznym bloku, bez `await` między odczytem a zapisem. Odczyty dalej zwracają `structuredClone`. Fałszywe repozytoria inline w `tests/unit/middleware/tool-error-sanitizer.test.ts:54, 107` dostają `recordRefund` (np. rzucające „not used”).

**Contract**: implementuje `recordRefund` z portu.

#### 4. Migracja i adapter Postgres

**File**: `src/memory/migrations.ts`, `src/adapters/pg-ticket-repository.ts` (nowy)

**Intent**: Tabele ticketów i zwrotów oraz adapter z transakcją `FOR UPDATE`. Funkcja seeda dla skryptu i testów.

**Contract**:
```sql
-- 004_tickets_refunds
CREATE TABLE IF NOT EXISTS tickets (
  tenant_id text NOT NULL, id text NOT NULL, subject text NOT NULL,
  status text NOT NULL CHECK (status IN ('open','pending','resolved','closed')),
  order_total_minor integer NOT NULL CHECK (order_total_minor >= 0),
  created_at timestamptz NOT NULL, PRIMARY KEY (tenant_id, id));
CREATE TABLE IF NOT EXISTS ticket_refunds (
  tenant_id text NOT NULL, ticket_id text NOT NULL, id text NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor > 0), reason text NOT NULL,
  approved_by text NOT NULL CHECK (approved_by IN ('auto','human')), created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, ticket_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES tickets (tenant_id, id));
```
`class PgTicketRepository implements TicketRepository { constructor(pool: pg.Pool) }`. Zwroty są czytane w kolejności `created_at, id`. `insertTickets(pool, tickets: readonly Ticket[]): Promise<void>` wstawia z `ON CONFLICT DO NOTHING` (tickety i ich zwroty) i używa `withTransaction` z `src/memory/pg-transaction.ts`.

#### 5. Test kontraktowy repozytorium

**File**: `tests/support/contracts/ticket-repository.contract.ts` (nowy), `tests/unit/adapters/in-memory-ticket-repository.test.ts`, `tests/integration/pg-ticket-repository.test.ts` (nowy)

**Intent**: Te same przypadki na obu adapterach. Przypadki: odczyt seeda; obcy tenant → `null`; 25000 dla T-1001 → `recorded/false`; to samo `id` drugi raz → `recorded/true`, jeden zwrot; inne `id` na 1 → `rejected EXCEEDS_REMAINING`; T-1002 → `rejected TICKET_NOT_REFUNDABLE`; T-9999 → `not_found`. **RF20**: `Promise.all` dwóch `recordRefund` po 15000 z różnymi `id` → jeden `recorded`, jeden `rejected EXCEEDS_REMAINING`, suma zwrotów 15000. W Postgresie test idzie na dwóch połączeniach puli.

**Contract**: `describeTicketRepositoryContract(name, factory: () => Promise<TicketRepository>)`.

#### 6. Kompozycja i seed

**File**: `src/composition.ts`, `scripts/db-seed.ts` (nowy), `package.json`, `tests/integration/*` używające T-1001

**Intent**: Z `PERSISTENCE=postgres` `tickets = overrides.tickets ?? new PgTicketRepository(pool)`. `npm run db:seed` wstawia `SEED_TICKETS` przez `insertTickets` i wypisuje `{ "inserted": n }`, z tą samą obsługą błędów co `scripts/db-setup.ts`. Istniejące testy integracyjne wstawiają tickety same.

**Contract**: skrypt `"db:seed": "tsx --env-file=.env scripts/db-seed.ts"`; `Core.tickets` bez zmiany typu.

### Success Criteria:

#### Automated Verification:

- Testy domeny, kontraktu i wyścigu RF20 w pamięci przechodzą: `npm test`
- Kontrakt i RF20 na Postgresie oraz test migracji z `004_tickets_refunds` przechodzą: `npm run test:integration`
- Typy i lint: `npm run typecheck && npm run lint`

#### Manual Verification:

- `npm run db:up && npm run db:setup && npm run db:seed` na pustej bazie wypisuje `applied` z `004_tickets_refunds` i `{ "inserted": 3 }`. Drugie `db:seed` nie dubluje wierszy.

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej zatrzymaj się na ręczne potwierdzenie.

---

## Phase 2: Trwały audyt

### Overview

`audit_events` w Postgresie, `details` jako JSON, idempotentny wpis eskalacji triage i ten sam kontrakt na obu adapterach (10.2).

### Changes Required:

#### 1. Port audytu

**File**: `src/ports/audit-log.ts`, `src/graphs/ticket-triage/nodes/escalate.ts`

**Intent**: `details` przyjmuje wartości JSON (liczby, booleany, obiekty argumentów), bo `approval.decided` zapisuje argumenty, a `refund.executed` kwoty i `replay`. Węzeł `escalate` dokłada `interruptId` do `details`.

**Contract**: `type AuditDetails = Readonly<Record<string, JsonValue>>`, gdzie `JsonValue` to rekurencyjny typ JSON w `src/ports/audit-log.ts`. `AuditEntry.details: AuditDetails`. Komentarz portu: tylko identyfikatory, kwoty i zredagowany tekst. Bez treści wiadomości i surowych identyfikatorów użytkowników.

#### 2. Migracja i adapter

**File**: `src/memory/migrations.ts`, `src/adapters/pg-audit-log.ts` (nowy), `src/adapters/in-memory-audit-log.ts`, `src/composition.ts`

**Intent**: Tabela tylko do dopisywania. Adapter wykonuje wyłącznie `INSERT` i `SELECT`. Wpis `triage.escalated` jest idempotentny po `interruptId` (F7 z przeglądu `ticket-triage`).

**Contract**:
```sql
-- 005_audit_events
CREATE TABLE IF NOT EXISTS audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id text NOT NULL, type text NOT NULL, actor_id_hash text NOT NULL, subject_id text NOT NULL,
  at timestamptz NOT NULL, details jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX IF NOT EXISTS audit_events_tenant_subject ON audit_events (tenant_id, subject_id, id);
CREATE INDEX IF NOT EXISTS audit_events_tenant_at ON audit_events (tenant_id, at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS audit_events_triage_escalated_once
  ON audit_events (tenant_id, subject_id, (details->>'interruptId')) WHERE type = 'triage.escalated';
```
`class PgAuditLog implements AuditLog { constructor(pool: pg.Pool) }`. `append` robi `INSERT … ON CONFLICT DO NOTHING`, a `list` sortuje po `id`. `InMemoryAuditLog` pomija drugi `triage.escalated` z tym samym `(tenantId, subjectId, interruptId)` i kopiuje `details` przez `structuredClone` przy `append` i `list` (dziś kopia płytka, `src/adapters/in-memory-audit-log.ts:9, 15`), bo `details` mają zagnieżdżone obiekty. W `createCore`: `audit = overrides.audit ?? (pool ? new PgAuditLog(pool) : new InMemoryAuditLog())`.

#### 3. Testy kontraktowe

**File**: `tests/support/contracts/audit-log.contract.ts`, `tests/integration/pg-audit-log.test.ts` (nowy)

**Intent**: Rozszerzony kontrakt na obu adapterach. Zapisany wpis wraca z tymi samymi polami, `at` to ta sama chwila, a `details` `{ amountMinor: 5000, replay: true, args: { ticketId: "T-1001" } }` są bez zmian. `t2` nie widzi wpisów `t1`. Kolejność jest zachowana. Dwa `triage.escalated` z tym samym `interruptId` dają jeden wpis, a dwa `refund.executed` z tym samym `refundId` dają dwa.

**Contract**: `describeAuditLogContract` bez zmiany sygnatury, chyba że kontrakt wymaga fabryki asynchronicznej. Wtedy zmień oba wywołania.

### Success Criteria:

#### Automated Verification:

- Kontrakt na `InMemoryAuditLog` i testy triage przechodzą: `npm test`
- Kontrakt na `PgAuditLog` i migracja `005_audit_events` przechodzą: `npm run test:integration`
- Typy i lint: `npm run typecheck && npm run lint`

#### Manual Verification:

- Po `npm run db:setup` `\d audit_events` w `psql` pokazuje kolumny, oba indeksy i indeks unikalny częściowy.

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej zatrzymaj się na ręczne potwierdzenie.

---

## Phase 3: Workflow i narzędzie `request_refund`

### Overview

Workflow zwrotu w Functional API (5.1, 10.2, 11.25), predykat zatwierdzenia z poleceniem pracownika (11.15), role w kontekście narzędzia (10.3) i narzędzie z redakcją powodu (5.2, 11.22).

### Changes Required:

#### 1. Workflow zwrotu

**File**: `src/workflows/refund.workflow.ts` (nowy), `tests/unit/workflows/refund.workflow.test.ts`, `src/composition.ts`

**Intent**: Deterministyczny przebieg `load_ticket` → (replay albo `evaluateRefund`) → `execute_refund` → `audit_refund`. Rozstrzyga wynik `recordRefund`, a `evaluateRefund` jest tylko wczesnym sprawdzeniem. Workflow nie sprawdza zatwierdzenia, bo robi to HITL.

**Contract**:
```ts
interface RefundRequest { tenantId: string; ticketId: string; refundId: string; amountMinor: number; reason: string; approvedBy: "auto" | "human"; actorIdHash: string }
type RefundOutcome =
  | { status: "executed"; ticketId: string; refundId: string; remainingMinor: number; replay: boolean }
  | { status: "rejected"; reason: RefundRejectionReason | "TICKET_NOT_FOUND" };
interface RefundWorkflowDeps { tickets: TicketRepository; audit: AuditLog; clock: Clock; policy: RefundPolicy; retry?: RetryPolicy }
function createRefundWorkflow(deps: RefundWorkflowDeps); // entrypoint({ name: "refund_workflow" }, …), no checkpointer
// load_ticket and audit_refund: task retry, default { maxAttempts: 3, initialInterval: 200, backoffFactor: 2 }; execute_refund: no retry
// audit: refund.executed { refundId, ticketId, amountMinor, approvedBy, reason, remainingMinor, replay } | refund.rejected { refundId, ticketId, amountMinor, reason: <rejection> }
// Core += { refundWorkflow: RefundWorkflow; refundPolicy: RefundPolicy }
```
Testy: wykonanie i audyt; zamknięty ticket bez zapisu; `TICKET_NOT_FOUND`; ponowienie `load_ticket` po błędzie przejściowym; ponowienie `audit_refund` bez drugiego zwrotu (`FlakyAuditLog`); **RF19**: dwa `invoke` na 25000 z tym samym `refundId` → oba `executed` z `remainingMinor: 0`, jeden zwrot, dwa `refund.executed`, drugi z `replay: true`; **RF20**: `Promise.all` na 15000 z `call_a` i `call_b`, gdy opakowanie opóźnia `findById` o 10 ms → jeden `executed`, jeden `rejected EXCEEDS_REMAINING` i `refund.rejected` w audycie.

#### 2. Polecenie pracownika i predykat zatwierdzenia

**File**: `src/agents/support/refund-approval.ts` (nowy), `tests/unit/agents/refund-approval.test.ts`

**Intent**: Część 11.15 bez MCP. Zwrot poniżej limitu idzie bez zatwierdzenia tylko wtedy, gdy pracownik podał kwotę w ostatniej wiadomości i ticket w którejkolwiek swojej wiadomości. Tekst ticketu ani dokumentu tego nie zleci.

**Contract**:
```ts
function isEmployeeMessage(message: BaseMessage): boolean; // HumanMessage without additional_kwargs.lc_source === "summarization"
function parseAmountsMinor(text: string): number[]; // "50 zł", "50zł", "50,00 zł", "50.5 PLN", "1 000 zł" (space/NBSP); case-insensitive
function humanAuthorizedRefund(messages: readonly BaseMessage[], refund: { ticketId: string; amountMinor: number }): boolean;
function refundNeedsApproval(input: { messages: readonly BaseMessage[]; ticketId: string; amountMinor: number; policy: RefundPolicy; untrustedToolNames: ReadonlySet<string> }): boolean;
// requiresHumanApproval || turnTouchedUntrustedTools (empty set → false) || !humanAuthorizedRefund
```
Testy: przypadki `parseAmountsMinor` i `humanAuthorizedRefund` [RF16] z `etap-11-…:1238-1247`, bez przypadków MCP.

#### 3. Role w kontekście narzędzia

**File**: `src/tools/tool-context.ts`, `src/agents/support/run-config.ts`, `src/api/conversations/conversations.service.ts`, `src/api/chat/*` (wywołanie `toolContextFor`), `tests/support/test-identity.ts`, `tests/support/run-tool.ts`

**Intent**: Role docierają do narzędzi (10.3). Brak `roles` w kontekście (np. Studio) oznacza brak uprawnień.

**Contract**: `ToolContextSchema += roles: z.array(z.string().regex(/^[a-z]+:[a-z]+$/)).max(20).default([])`; `toolContextFor(identity: Pick<Identity, "tenantId" | "userIdHash" | "roles">, requestId)`; `TEST_CONTEXT` z `roles: TEST_IDENTITY.roles`.

#### 4. Narzędzie `request_refund`

**File**: `src/tools/request-refund.tool.ts` (nowy), `src/tools/tool-names.ts`, `tests/unit/tools/request-refund.test.ts`

**Intent**: Jedyna droga do zwrotu dla modelu. Kolejność: rola `support:agent` w kontekście (inaczej `REFUND_REJECTED reason=FORBIDDEN` bez workflow), potem `runtime.signal?.aborted` (inaczej rzuca błąd przerwania bez zapisu), potem `redactText(reason)`, potem `approvedBy`, na końcu workflow z `refundId: runtime.toolCallId`. `approvedBy` liczy `refundNeedsApproval` na **oryginalnych** argumentach: z `tool_call` o `id === runtime.toolCallId` w ostatnim `AIMessage` z `runtime.state.messages`. W trybie `per_call` HITL nie przepisuje `AIMessage` (przepisuje tylko `batched`, `hitl.js:676`), a po edycji narzędzie dostaje zmienione argumenty (`hitl.js:585-591`) bez znacznika decyzji. Edycja i zatwierdzenie zdarzają się tylko wtedy, gdy oryginał wymagał zgody, więc wynik jest dokładny. Brak takiego wywołania w stanie (np. po podsumowaniu) → `"human"`.

**Contract**: schemat `{ ticketId: z.string().regex(/^T-\d{4,}$/), amountMinor: z.number().int().positive().describe("amountMinor is in grosze (1 PLN = 100)"), reason: z.string().min(5).max(300).describe("Why the refund is due. No personal data: no names, e-mails, phone numbers or addresses.") }`; wynik `REFUND_EXECUTED remaining=<n>` albo `REFUND_REJECTED reason=<reason>`; `TOOL_NAMES.requestRefund = "request_refund"`; `createRequestRefundTool(deps: { refundWorkflow; policy; untrustedToolNames; callbacks })`. Testy przez `runToolViaAgent`: 5000 po „Zwróć 50 zł za T-1001” → `REFUND_EXECUTED remaining=20000`, zwrot `id === "call_test"`, `approvedBy: "auto"`; brak roli → `FORBIDDEN`, zero zwrotów; powód z `jan@example.com` → `[EMAIL]` w zwrocie i audycie; przerwany sygnał → zero zwrotów.

### Success Criteria:

#### Automated Verification:

- Testy workflow (w tym RF19 i RF20), predykatu, kontekstu i narzędzia przechodzą: `npm test`
- Test architektury przechodzi bez wyjątków dla nowych plików: `npm test`
- Typy i lint: `npm run typecheck && npm run lint`

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej przejdź dalej. Ta faza nie ma kroków ręcznych.

---

## Phase 4: HITL w agencie

### Overview

`request_refund` w `conversationAgent` za `humanInTheLoopMiddleware`, z pakietem decyzji jako opisem, limitem jednego zwrotu na bieg, polityką decyzji i ostrzeżeniami w `finalizeSupportAnswer`.

### Changes Required:

#### 1. Polityka decyzji

**File**: `src/agents/support/approval-policy.ts` (nowy), `tests/unit/agents/approval-policy.test.ts`

**Intent**: Kto może podjąć którą decyzję. Odrzucić może każdy z dostępem do rozmowy, zatwierdzić i edytować tylko `refund:approve`.

**Contract**: `APPROVAL_POLICY = { request_refund: { allowedDecisions: ["approve","edit","reject"], rolesForApproveOrEdit: [ROLES.refundApprove], editableArgs: ["amountMinor","reason"] } }`; `canDecide(identity, toolName, decision): boolean` (nieznane narzędzie → `false`); `defaultRejectMessage(toolName)` = „Pracownik odrzucił wywołanie `<toolName>`. Nie ponawiaj go w tej turze. Powiedz pracownikowi, że sprawa wymaga ręcznej weryfikacji.”

#### 2. Pakiet decyzji

**File**: `src/agents/support/approval-description.ts` (nowy), `tests/unit/agents/approval-description.test.ts`

**Intent**: Opis przerwania mówi co, na czym, skąd i z jakim stanem ticketu (11.26), po polsku, jeden fakt na linię. Powód jest oznaczony jako tekst od modelu i zredagowany.

**Contract**: `createRefundApprovalDescription(deps: { tickets: TicketRepository; policy: RefundPolicy }): DescriptionFactory`. Linie: `Zwrot 250,00 zł dla T-1001.`; `Ticket w chwili propozycji: status open, pozostało do zwrotu 250,00 zł.` albo `Ticket nie istnieje.`; `Powód (tekst od modelu): <redactText(reason)>`; `Źródło: polecenie pracownika z tą kwotą i ticketem.` albo `Źródło: brak polecenia pracownika z tą kwotą i ticketem.` Format kwoty: `formatMinorPln(minor)` → `250,00 zł`.

#### 3. Stos middleware i agent

**File**: `src/middleware/stack.ts`, `src/agents/support/support.agent.ts`, `src/agents/support/support.tools.ts`, `src/agents/support/support.prompt.ts`, `src/composition.ts`, `tests/unit/middleware/stack.test.ts`

**Intent**: Narzędzie zwrotu i HITL tylko w `conversationAgent`. Kolejność: limit narzędzi ogólny, limit `request_refund` (`runLimit: 1`, `exitBehavior: "continue"`), HITL, `toolErrorSanitizer`. Prompt opisuje `request_refund`, obowiązek powodu bez danych osobowych i zakaz twierdzenia o wykonaniu zwrotu bez `REFUND_EXECUTED`.

**Contract**: `createSupportMiddlewareStack(deps += { refund?: { policy: RefundPolicy; tickets: TicketRepository; untrustedToolNames: ReadonlySet<string> } })`. Gdy `refund` jest podane, HITL dostaje `interruptMode: "per_call"`, `interruptOn.request_refund = { allowedDecisions, when: (req) => refundNeedsApproval({ messages: req.state.messages, ticketId: String(req.toolCall.args.ticketId), amountMinor: Number(req.toolCall.args.amountMinor), policy, untrustedToolNames }), description: createRefundApprovalDescription(...) }`. `SUPPORT_LIMITS += refundRunLimit: 1`. `createSupportAgent(deps += { refund?: … })`, a `conversationAgent` dostaje `refund`, `supportAgent` nie. Test kolejności nazw middleware jak w zadaniu 5.3, z obecnym składem.

#### 4. Czekające zatwierdzenia

**File**: `src/agents/support/approvals.ts` (nowy), `src/api/common/sse/sse-event.ts`, `src/api/conversations/stream-events.ts`, `tests/unit/agents/approvals.test.ts`

**Intent**: Jedno źródło listy czekających zatwierdzeń dla `GET`, `decide`, `409 APPROVAL_PENDING` i SSE.

**Contract**: `interface PendingApproval { interruptId: string; toolName: string; args: Record<string, unknown>; description: string; allowedDecisions: readonly ("approve"|"edit"|"reject")[] }`; `toPendingApprovals(interrupts)` (rozpoznaje `isToolApprovalInterrupt`, nieznane narzędzie → `["reject"]`); `getPendingApprovals(agent, config): Promise<PendingApproval[]>` (z `agent.getState(config).tasks[].interrupts`). Zdarzenie SSE `approval_required { interruptId, toolName, allowedDecisions }` bez `args`. Dzisiejszy parser w `stream-events.ts:13-23` rozumie tylko kształt `batched` (`actionRequests`/`reviewConfigs`), a w `per_call` wartość przerwania to `{ type: "tool_approval", tool_call_id, name, args, description }` (`hitl.js:572-578`). Bez zmiany `stream-events.ts:64-65` nie wyśle nic. `mapStreamChunk` przechodzi więc na `toPendingApprovals`, a `tests/unit/api/stream-events.test.ts:40-90` na kształt `per_call`. `allowedDecisions` bierze się z `APPROVAL_POLICY`, bo wartość `per_call` ich nie niesie.

#### 5. Ostrzeżenia w `finalizeSupportAnswer`

**File**: `src/agents/support/finalize.ts`, `tests/unit/agents/finalize.test.ts`

**Intent**: Odpowiedź po zablokowanym wywołaniu (11.24), odpowiedź bez wyniku `get_ticket` (T26) i twierdzenie o zwrocie bez skutku (11.26) nie trafiają do pracownika jako pewne.

**Contract**: `AnswerWarning += "TOOL_CALL_LIMIT" | "ANSWER_WITHOUT_TOOL_RESULT" | "UNBACKED_REFUND_CLAIM"`. Reguły dotyczą bieżącej tury, czyli wiadomości po ostatniej wiadomości pracownika:
- brak `structuredResponse`, a ostatnia wiadomość to `ToolMessage` ze `status: "error"` → `{ answer: TOOL_LIMIT_ANSWER_TEXT, citations: [], needsHuman: true, warnings: ["NO_STRUCTURED_RESPONSE","TOOL_CALL_LIMIT"] }`, gdzie `TOOL_LIMIT_ANSWER_TEXT` = „Ta operacja nie została wykonana. Sprawa wymaga ręcznej weryfikacji przez konsultanta.”;
- wywołanie `get_ticket` bez odpowiadającego `ToolMessage` → `ANSWER_WITHOUT_TOOL_RESULT`, `needsHuman: true`;
- `answer` pasuje do `REFUND_CLAIM_REGEX` (z 11.26), a żaden `ToolMessage` `request_refund` w turze nie zaczyna się od `REFUND_EXECUTED` → `UNBACKED_REFUND_CLAIM`, `needsHuman: true`.

#### 6. Zgodność czekających zatwierdzeń i ADR

**File**: `tests/fixtures/pending-approvals/request-refund.v1.json` (nowy), `tests/unit/tools/pending-approval-compat.test.ts` (nowy), `docs/adr/0004-hitl-per-call.md` (nowy)

**Intent**: Argumenty zapisane w checkpoincie przez starą wersję muszą przejść schemat nowej (11.24). ADR utrwala `per_call`, jedną decyzję na żądanie, zatwierdzanie przez właściciela rozmowy z `refund:approve`, edycję tylko kwoty i powodu, `409 APPROVAL_PENDING` przy nowej wiadomości oraz brak unieważniania (T24, opcja 1).

**Contract**: fixture `{ "tool": "request_refund", "version": 1, "args": { "ticketId": "T-1001", "amountMinor": 25000, "reason": "Podwójne obciążenie za tę samą fakturę" } }`. Test: każdy plik przechodzi schemat swojego narzędzia, a każde narzędzie z `APPROVAL_POLICY` ma plik.

#### 7. Testy grafu

**File**: `tests/graph/support-agent.test.ts`

**Intent**: Scenariusze na `conversationAgent` z `MemorySaver` i skryptem `fakeModel`.

**Contract**: Przypadki:
- 5000 po „Zwróć 50 zł za T-1001” → bez `__interrupt__`, jeden zwrot `auto`;
- 5000 po „Obsłuż T-1001” → przerwanie [RF16];
- pracownik pisze „Zwróć 50 zł za T-1001”, model proponuje 25000 → przerwanie; edycja na 5000 → zwrot 5000 z `approvedBy: "human"`;
- 25000 → jedno `PendingApproval` z opisem `Zwrot 250,00 zł dla T-1001.`, repozytorium bez zmian, `Command({ resume: { [id]: { type: "approve" } } })` → jeden zwrot `human`, `getPendingApprovals` → `[]`;
- edycja `amountMinor: 0` → `MiddlewareError` z `cause` `ZodError`, przerwanie czeka dalej;
- `reject`, a potem druga próba `request_refund` → `ToolMessage` z `status: "error"`, brak przerwania, brak zwrotu i `TOOL_CALL_LIMIT`; następna wiadomość „Zwróć 250 zł dla T-1001” → nowe przerwanie;
- odpowiedź „Zwrot został wykonany.” po `REFUND_REJECTED` → `UNBACKED_REFUND_CLAIM`.

### Success Criteria:

#### Automated Verification:

- Testy grafu, polityki, opisu, `approvals`, `finalize`, stosu i zgodności fixture'ów przechodzą: `npm test`
- Typy i lint: `npm run typecheck && npm run lint`

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej przejdź dalej. Ta faza nie ma kroków ręcznych.

---

## Phase 5: API decyzji

### Overview

Endpoint decyzji z idempotencją i audytem, `GET` rozmowy z czekającymi zatwierdzeniami i `ticketNow`, blokada nowej wiadomości przy czekającym zatwierdzeniu, testy wyścigów i test restartu na Postgresie.

### Changes Required:

#### 1. Serwis decyzji

**File**: `src/api/conversations/approvals.service.ts` (nowy), `src/api/conversations/dto.ts`, `src/api/conversations/conversations.module.ts`

**Intent**: Decyzja według wzorca `TriageService.resume`/`runLeased`, z audytem każdej próby decyzji.

**Contract**:
```ts
const ApprovalDecisionBodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve") }),
  z.object({ type: z.literal("edit"), args: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("reject"), message: z.string().min(1).max(500).optional() }),
]);
const InterruptIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
type ApprovalResult = { status: "completed"; final: FinalAnswer } | { status: "awaiting_approval"; approvals: PendingApproval[] };
class ApprovalsService { decide(identity: Identity, conversationId: string, interruptId: string, body: ApprovalDecision, requestId: string): Promise<ApprovalResult> }
```
Kolejność `decide`:
1. `assertRole(support:agent)`.
2. `getPendingApprovals`, brak `interruptId` → `NO_PENDING_APPROVAL`.
3. `canDecide` → `FORBIDDEN`.
4. Edycja, która zmienia pole spoza `editableArgs` (np. `ticketId`) → `INVALID_DECISION`.
5. Lease, zajęty → `THREAD_BUSY`.
6. Ponowne `getPendingApprovals` pod lease, brak → `NO_PENDING_APPROVAL`.
7. `conversationAgent.invoke(new Command({ resume: { [interruptId]: decision } }), runConfig)` z timeoutem i `ActiveRuns`. `decision` to `{ type: "approve" }`, `{ type: "edit", edited_action: { name: toolName, args: { ...original, ...edited } } }` albo `{ type: "reject", message: body.message ?? defaultRejectMessage(toolName) }`.
8. `MiddlewareError` z `cause` `ZodError` → `INVALID_DECISION`. W `per_call` pole edycji to `edited_action` (`hitl.js:133, 584`), `name` musi równać się nazwie narzędzia, a `args` muszą przejść pełny schemat wejściowy narzędzia. Niepoprawna decyzja nie zapisuje wznowienia, więc przerwanie czeka dalej. `ToolMessage` po edycji ma doklejony `DEFAULT_EDIT_NOTICE`.
9. Wynik: `__interrupt__` → `awaiting_approval`, w przeciwnym razie `completed` z `finalizeSupportAnswer`.
10. W `finally` audyt `approval.decided { interruptId, conversationId, toolName, decision, outcome: "applied"|"invalid", originalArgs, editedArgs? }` z zredagowanym `reason`. Na końcu zwolnienie lease.

Audyt nie powstaje przy `NO_PENDING_APPROVAL`, `FORBIDDEN` i `THREAD_BUSY` przed wznowieniem.

#### 2. Kontroler

**File**: `src/api/conversations/conversations.controller.ts`

**Intent**: Dwie nowe trasy.

**Contract**: `POST /v1/conversations/:conversationId/approvals/:interruptId` z `@UseInterceptors(IdempotencyInterceptor)`, status 200, body przez `ApprovalDecisionBodySchema`, `interruptId` przez `InterruptIdSchema` (zły format → 400). `GET /v1/conversations/:conversationId` → `{ conversationId, messages: toTranscript(...), pendingApprovals: (PendingApproval & { ticketNow: { status, remainingMinor } | null })[] }`, a dla rozmowy bez checkpointu `404 NOT_FOUND`. `assertRole(support:agent)` na obu. `toTranscript` z zadania 5.4 trafia do `src/agents/support/transcript.ts`.

#### 3. Blokada nowej wiadomości

**File**: `src/api/conversations/conversations.service.ts`

**Intent**: Nowa wiadomość przy czekającym zatwierdzeniu nie startuje biegu. Po biegu zakończonym przerwaniem `final` nie udaje odpowiedzi.

**Contract**: Po zdobyciu lease i przed `SseWriter.open`: `getPendingApprovals` niepuste → zwolnij lease i rzuć `APPROVAL_PENDING` (409 JSON). Gdy bieg kończy się przerwaniem, serwis wysyła `approval_required` i `done` bez `final`.

#### 4. Testy API

**File**: `tests/unit/api/approvals.test.ts` (nowy), `tests/unit/api/conversations.test.ts`

**Intent**: Pełna ścieżka przez `startTestApp` z rdzeniem w pamięci i `fakeModel`.

**Contract**: Przypadki:
- przerwanie przy 25000 przez `POST …/messages`: SSE ma `approval_required` z `interruptId` zgodnym z `/^[0-9a-f]{32}$/` i `toolName: "request_refund"`, bez `final`;
- `approve` z `refund:approve` → 200 `completed`, jeden zwrot, `approval.decided` i `refund.executed`;
- `approve` bez `refund:approve` → 403, `GET` pokazuje nadal jedno zatwierdzenie;
- `reject` z samym `support:agent` → 200, bez zwrotu, `ToolMessage` z `defaultRejectMessage`; `reject` z `message` → dokładnie ta treść;
- edycja `amountMinor: 15000` → zwrot 15000; edycja `ticketId: "T-1003"` → 422 i przerwanie czeka; edycja `amountMinor: 0` → 422 i przerwanie czeka;
- **[RF2]** ponowne `approve` z nowym kluczem → 409 `NO_PENDING_APPROVAL`, jeden zwrot; to samo z tym samym kluczem → 200 z tym samym body, `callCount` modelu bez zmian;
- **[RF2, wyścig]** dwa równoległe `approve` z różnymi kluczami → jeden 200 i jeden 409 (`THREAD_BUSY` albo `NO_PENDING_APPROVAL`), dokładnie jeden zwrot;
- nowa wiadomość przy czekającym zatwierdzeniu → 409 `APPROVAL_PENDING`, model niewywołany;
- `GET` z `ticketNow` po zwrocie 10000 z innego `refundId` → `{ status: "open", remainingMinor: 15000 }`, a `description` nadal mówi `250,00 zł`;
- `GET` nieznanej rozmowy → 404;
- brak `support:agent` na `GET` i `POST approvals` → 403;
- brak `idempotency-key` → 400.

#### 5. Test restartu na Postgresie

**File**: `tests/integration/refund-approval-postgres.test.ts` (nowy)

**Intent**: „Dokładnie raz” przeżywa restart. Rdzeń z `PERSISTENCE=postgres` i `fakeModel` dochodzi do przerwania przy 25000, a potem jest zamykany. Nowy rdzeń z tym samym `DATABASE_URL` przyjmuje `approve` przez `ApprovalsService`. Wynik: jeden wiersz w `ticket_refunds`, wpisy `approval.decided` i `refund.executed` w `audit_events`. Drugie `approve` daje `NO_PENDING_APPROVAL`.

**Contract**: używa `createTestDatabase`, `runMigrations` i `insertTickets`.

### Success Criteria:

#### Automated Verification:

- Testy API (w tym RF2 i wyścig zatwierdzeń) przechodzą: `npm test`
- Test restartu na Postgresie przechodzi: `npm run test:integration`
- Pełna bramka: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Z prawdziwym modelem i `PERSISTENCE=postgres` (`npm run db:up && npm run db:setup && npm run db:seed`, start aplikacji) `curl` na `POST /v1/conversations/c1/messages` z „Zwróć 250 zł dla T-1001, podwójne obciążenie” daje `approval_required`. Wtedy `GET /v1/conversations/c1` pokazuje opis i `ticketNow`, a `POST …/approvals/<id>` z `x-user-roles: support:agent,refund:approve` daje `completed`. Wynik wpisz do tej sekcji planu.
- Ten sam przebieg z decyzją `reject` daje odpowiedź agenta, że sprawa wymaga ręcznej weryfikacji, bez zwrotu w bazie.

**Implementation Note**: Po fazie i zielonej weryfikacji automatycznej zatrzymaj się na ręczne potwierdzenie.

---

## Phase 6: Dokumenty

### Overview

Dokumentacja i śledzenie decyzji odpowiadają temu, co zbudowano.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Endpointy decyzji i `GET` rozmowy, role (`support:agent` widzi i odrzuca, `refund:approve` zatwierdza i edytuje), `npm run db:seed`, zmienne `REFUND_*`, zasada 14 z zadania 10.3 i kolejność middleware z HITL.

**Contract**: sekcje API, uruchomienie i zasady.

#### 2. Roadmapa i decyzje

**File**: `context/foundation/roadmap.md`, `docs/TO-BE-DISCUSSED.md`, `docs/plan-implementacji/ustalenia.md`

**Intent**: Outcome S-06 mówi, że zatwierdza `refund:approve`, a odrzuca `support:agent`. T24: wybrana opcja 1, status „zrealizowane w S-06”. T26: opcja 2 zrealizowana w `refund-with-approval`. Nowe ustalenia z weryfikacji typów HITL (np. nazwa pola edycji, rzutowanie konfiguracji) trafiają do `ustalenia.md`.

**Contract**: wiersze tabel podsumowania i zmian w planie dla T24 i T26.

### Success Criteria:

#### Automated Verification:

- Lint dokumentów nie zgłasza błędów: `npm run lint`

#### Manual Verification:

- Każda ścieżka pliku i nazwa funkcji wymieniona w README i ADR 0004 istnieje w `git ls-files` albo w kodzie.

**Implementation Note**: Po fazie zatrzymaj się na ręczne potwierdzenie.

---

## Testing Strategy

### Unit Tests:

- Domena: granice limitu, pozostałej kwoty i maksimum.
- Repozytorium w pamięci: kontrakt i RF20.
- Workflow: wykonanie, odrzucenie, ponowienia tasków, RF19, RF20.
- Predykat: `parseAmountsMinor`, `humanAuthorizedRefund` [RF16].
- Narzędzie: rola, sygnał, redakcja, `approvedBy`.
- Graf: przerwanie, approve, edit, reject, limit, ostrzeżenia.
- API: role, idempotencja, RF2 sekwencyjnie i równolegle, `APPROVAL_PENDING`, `ticketNow`.

### Integration Tests:

- `PgTicketRepository`: kontrakt i RF20 na dwóch połączeniach.
- `PgAuditLog`: kontrakt i idempotentna eskalacja.
- Migracje `004` i `005` na pustej bazie.
- Restart rdzenia między przerwaniem a decyzją.

### Manual Testing Steps:

1. `npm run db:up && npm run db:setup && npm run db:seed`, start aplikacji z prawdziwym modelem.
2. Wiadomość ze zwrotem 250 zł dla T-1001 → `approval_required`.
3. `GET` rozmowy → opis z kwotą, stanem ticketu i źródłem, `ticketNow`.
4. `approve` z `refund:approve` → `completed`. W `psql` jeden wiersz w `ticket_refunds` i dwa wpisy w `audit_events`.
5. Powtórzenie `approve` z nowym kluczem → 409.

## Performance Considerations

`GET` rozmowy czyta ticket dla każdego czekającego zatwierdzenia. Zwykle jest jedno, bo `refundRunLimit` wynosi 1, a nowa wiadomość jest blokowana. `FOR UPDATE` blokuje tylko jeden wiersz ticketu na czas krótkiej transakcji.

## Migration Notes

- `004_tickets_refunds` i `005_audit_events` są addytywne. Nie ma danych do przeniesienia, bo tickety istniały tylko w seedzie.
- Po wdrożeniu `npm run db:seed` jest tylko dla środowisk deweloperskich i demo.
- Wycofanie: kod wraca do `InMemoryAuditLog` i `InMemoryTicketRepository`. Tabele zostają, a migracje nie mają `down`, tak jak `001`–`003`.

## References

- Roadmapa: `context/foundation/roadmap.md:244-255` (S-06)
- Plan główny: `docs/plan-implementacji/etap-05-agent.md`, `etap-07-api-nestjs.md:249-300`, `etap-10-uzupelnienia-po-przegladzie.md:101-224`, `etap-11-uzupelnienia-ogloszenia.md:1168-1256, 1627-1880`
- Decyzje: `docs/TO-BE-DISCUSSED.md` T3, T24, T26
- Wzorzec HITL i wznowienia: `src/api/tickets/triage.service.ts:33-203`, `src/graphs/ticket-triage/nodes/escalate.ts:13-38`
- Typy HITL: `node_modules/langchain/dist/agents/middleware/hitl.d.ts`
- Poprzednia zmiana: `context/archive/2026-12-06-ticket-triage/plan.md`

## Aneks: odstępstwa od planu (2026-12-06)

Użytkownik przyjął te zmiany po implementacji i przeglądzie (`reviews/impl-review.md`).

- **Istniejące testy z nowymi oczekiwaniami:**
  - `tests/unit/composition.test.ts` przy `PERSISTENCE=postgres` oczekuje `PgAuditLog` zamiast `InMemoryAuditLog` (faza 2).
  - `tests/graph/ticket-triage.test.ts` i `tests/unit/api/triage.test.ts` podają `interruptId` w wartości wznowienia i oczekują go w `details` eskalacji (faza 2).
  - W `tests/graph/support-agent.test.ts` test bez `get_ticket` oczekuje `needsHuman: true` i `ANSWER_WITHOUT_TOOL_RESULT` (faza 4, T26).
  - W `tests/unit/api/stream-events.test.ts` przypadki `batched` zastąpiono przypadkami `per_call` (faza 4, jak w planie).
- **Pliki spoza list faz:**
  - `src/graphs/ticket-triage/schemas.ts` i `src/api/tickets/triage.service.ts`: LangGraph 1.7.7 nie eksportuje identyfikatora przerwania, więc `interruptId` dla `triage.escalated` przychodzi w wartości wznowienia (ustalenie 80).
  - `src/agents/support/stream.ts` zbiera `ToolMessage` z węzła `ToolCallLimitMiddleware[...].after_model`, bez czego `TOOL_CALL_LIMIT` nie trafia do SSE (ustalenie 82).
- **Poprawki z przeglądu, które zmieniają kontrakty faz 1, 3 i 5:**
  - F1: `refund.executed` powstaje w transakcji `recordRefund` (nowy argument `audit?` w porcie).
  - F2: `edit.args` ma ścisły schemat, więc `amountMinor: 0` daje 400 zamiast 422. Odrzucona edycja zapisuje w audycie `rejectedArgs` (same nazwy pól) zamiast `editedArgs`.
  - F3: `refundId = refundIdFor(thread_id, toolCallId)`. Powtórzony identyfikator z inną kwotą daje `REFUND_ID_CONFLICT`.
  - F4: `approval.decided` ma `outcome: "failed"` przy błędzie biegu.
  - F7: nowe ostrzeżenie `TOOL_ERROR`. `TOOL_CALL_LIMIT` pojawia się tylko przy blokadzie limitu.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Domena i trwałe zwroty

#### Automated

- [x] 1.1 Testy domeny, kontraktu i wyścigu RF20 w pamięci przechodzą: `npm test` — ad22ad2
- [x] 1.2 Kontrakt i RF20 na Postgresie oraz test migracji z `004_tickets_refunds` przechodzą: `npm run test:integration` — ad22ad2
- [x] 1.3 Typy i lint: `npm run typecheck && npm run lint` — ad22ad2

#### Manual

- [x] 1.4 `db:setup` i `db:seed` na pustej bazie: `004_tickets_refunds`, 3 tickety, drugi seed bez duplikatów — ręcznie 2026-12-06, `reviews/manual-checks.md`

### Phase 2: Trwały audyt

#### Automated

- [x] 2.1 Kontrakt na `InMemoryAuditLog` i testy triage przechodzą: `npm test` — 30cdaad
- [x] 2.2 Kontrakt na `PgAuditLog` i migracja `005_audit_events` przechodzą: `npm run test:integration` — 30cdaad
- [x] 2.3 Typy i lint: `npm run typecheck && npm run lint` — 30cdaad

#### Manual

- [x] 2.4 `\d audit_events` pokazuje kolumny, indeksy i indeks unikalny częściowy — ręcznie 2026-12-06, `reviews/manual-checks.md`

### Phase 3: Workflow i narzędzie `request_refund`

#### Automated

- [x] 3.1 Testy workflow (RF19, RF20), predykatu, kontekstu i narzędzia przechodzą: `npm test` — fc260f0
- [x] 3.2 Test architektury przechodzi bez wyjątków dla nowych plików: `npm test` — fc260f0
- [x] 3.3 Typy i lint: `npm run typecheck && npm run lint` — fc260f0

### Phase 4: HITL w agencie

#### Automated

- [x] 4.1 Testy grafu, polityki, opisu, `approvals`, `finalize`, stosu i zgodności fixture'ów przechodzą: `npm test` — e677f91
- [x] 4.2 Typy i lint: `npm run typecheck && npm run lint` — e677f91

### Phase 5: API decyzji

#### Automated

- [x] 5.1 Testy API (w tym RF2 i wyścig zatwierdzeń) przechodzą: `npm test` — b0f2136
- [x] 5.2 Test restartu na Postgresie przechodzi: `npm run test:integration` — b0f2136
- [x] 5.3 Pełna bramka: `npm run typecheck && npm run lint && npm test && npm run test:integration` — b0f2136

#### Manual

- [ ] 5.4 `curl` z prawdziwym modelem: przerwanie, `GET` z opisem i `ticketNow`, `approve` z `refund:approve` → `completed`; wynik w planie
- [ ] 5.5 Ten sam przebieg z `reject`: odpowiedź o ręcznej weryfikacji, brak zwrotu w bazie

### Phase 6: Dokumenty

#### Automated

- [x] 6.1 Lint dokumentów nie zgłasza błędów: `npm run lint` — d32cf52

#### Manual

- [x] 6.2 Ścieżki i nazwy z README i ADR 0004 istnieją w repozytorium — ręcznie 2026-12-06, `reviews/manual-checks.md`
