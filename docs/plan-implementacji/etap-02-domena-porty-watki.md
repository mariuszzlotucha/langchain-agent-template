# Etap 2. Domena, porty, identyfikatory wątków

## Zadanie 2.1: Domena zwrotów

**Files:**
- Create: `src/domain/identity.ts`, `src/domain/ticket.ts`, `src/domain/refund-policy.ts`, `tests/unit/domain/*.test.ts`

**Interfaces:**
- Produces:

```ts
export const ROLES = { refundApprove: "refund:approve", supportAgent: "support:agent", supportLead: "support:lead" } as const;
export interface Identity { tenantId: string; userId: string; userIdHash: string; roles: readonly string[] }
export function hasRole(identity: Pick<Identity, "roles">, role: string): boolean;

export type TicketStatus = "open" | "pending" | "resolved" | "closed";
export interface Refund { id: string; amountMinor: number; reason: string; approvedBy: "auto" | "human"; createdAt: Date }
export interface Ticket { id: string; tenantId: string; subject: string; status: TicketStatus; orderTotalMinor: number; refunds: readonly Refund[]; createdAt: Date }
export function remainingRefundableMinor(ticket: Ticket): number;
export function applyRefund(ticket: Ticket, refund: Refund): Ticket; // no-op when refund.id already present

export interface RefundPolicy { autoApproveLimitMinor: number; maxAmountMinor: number }
export type RefundRejectionReason = "TICKET_NOT_REFUNDABLE" | "NON_POSITIVE_AMOUNT" | "EXCEEDS_MAX_AMOUNT" | "EXCEEDS_REMAINING";
export type RefundEvaluation = { kind: "allowed"; requiresApproval: boolean } | { kind: "rejected"; reason: RefundRejectionReason };
export function requiresHumanApproval(amountMinor: number, policy: RefundPolicy): boolean; // !(Number.isInteger(a) && a <= limit)
export function evaluateRefund(input: { ticket: Ticket; amountMinor: number; policy: RefundPolicy }): RefundEvaluation;
```

`evaluateRefund` sprawdza w tej kolejności:
1. Status inny niż `open` i `pending` → `TICKET_NOT_REFUNDABLE`.
2. Kwota nie jest dodatnią liczbą całkowitą → `NON_POSITIVE_AMOUNT`.
3. Kwota > `maxAmountMinor` → `EXCEEDS_MAX_AMOUNT`.
4. Kwota > pozostała kwota do zwrotu → `EXCEEDS_REMAINING`.
5. W pozostałych przypadkach → `allowed`.

- [ ] **Step 1: Napisz testy tabelaryczne.** Polityka `{ autoApproveLimitMinor: 10000, maxAmountMinor: 100000 }`, ticket `open`, `orderTotalMinor: 25000`, bez zwrotów.

| Kwota | Wynik |
|---|---|
| `5000` | allowed, `requiresApproval: false` |
| `10000` | allowed, `false` (granica włącznie) |
| `10001` | allowed, `true` |
| `0`, `12.5` | `NON_POSITIVE_AMOUNT` |
| `30000` | `EXCEEDS_REMAINING` |
| `100001` przy `orderTotalMinor: 200000` | `EXCEEDS_MAX_AMOUNT` |
| ticket `closed` | `TICKET_NOT_REFUNDABLE` |

Dodatkowo: `requiresHumanApproval(Number.NaN, policy)` zwraca `true`, a dwukrotne `applyRefund` z tym samym `id` daje jeden zwrot.

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj jako czyste funkcje, bez importów spoza `src/domain`.
- [ ] **Step 4:** Run → PASS. Test architektury też przechodzi.
- [ ] **Step 5: Commit** — `feat(domain): add tickets, identity and refund policy`

## Zadanie 2.2: Porty i adaptery w pamięci

**Files:**
- Create: `src/ports/ticket-repository.ts`, `src/ports/audit-log.ts`, `src/ports/clock.ts`, `src/ports/preferences-repository.ts`
- Create: `src/adapters/in-memory-ticket-repository.ts`, `src/adapters/seed-tickets.ts`, `src/adapters/system-clock.ts`, `src/adapters/logger-audit-log.ts`, `src/adapters/store-preferences-repository.ts`
- Create: `tests/fakes/recording-audit-log.ts`, `tests/fakes/fixed-clock.ts`, `tests/unit/adapters/*.test.ts`

**Interfaces:**
- Produces:

```ts
interface TicketRepository {
  findById(tenantId: string, ticketId: string): Promise<Ticket | null>;
  recordRefund(tenantId: string, ticketId: string, refund: Refund): Promise<Ticket>; // idempotent by refund.id; NOT_FOUND AppError
}
type AuditEventType = "approval.decided" | "refund.executed" | "refund.rejected" | "triage.escalated";
interface AuditEvent { type: AuditEventType; tenantId: string; actorIdHash: string; subjectId: string; at: Date; details?: Record<string, string | number | boolean> }
interface AuditLog { record(event: AuditEvent): Promise<void> }
interface Clock { now(): Date }
interface UserPreferences { language?: "pl" | "en"; tone?: "formal" | "casual" }
interface PreferencesRepository {
  get(tenantId: string, userIdHash: string): Promise<UserPreferences>;
  update(tenantId: string, userIdHash: string, patch: UserPreferences): Promise<UserPreferences>;
}
class InMemoryTicketRepository implements TicketRepository { constructor(seed: readonly Ticket[]) }
function seedTickets(tenantId: string): Ticket[];
// T-1001: open, 25000, no refunds; T-1002: closed, 9900; T-1003: pending, 50000, refund R-1 of 10000
class SystemClock implements Clock {}
class LoggerAuditLog implements AuditLog { constructor(logger: Logger) } // logger.info({ audit: event }, "audit")
class StorePreferencesRepository implements PreferencesRepository { constructor(store: BaseStore) }
// namespace [tenantId, userIdHash, "preferences"], key "profile"
// tests/fakes: RecordingAuditLog { readonly events: AuditEvent[] }, FixedClock(now: Date)
```

- [ ] **Step 1: Napisz testy.**
  - Ticket innego tenanta → `null`.
  - Dwukrotny `recordRefund` z tym samym `id` → `refunds.length === 1`.
  - `recordRefund` dla nieistniejącego ticketu → `AppError` z kodem `NOT_FOUND`.
  - Preferencje (`InMemoryStore` z `@langchain/langgraph`): `update` scala, a `get` po `update` zwraca `{ language: "en", tone: "formal" }`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(ports): add repositories, audit log, clock and preferences`

## Zadanie 2.3: Identyfikatory wątków

**Files:** Create: `src/memory/thread-id.ts`, `tests/unit/memory/thread-id.test.ts`

**Interfaces:**
- Produces:
  - `ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/`
  - `assertIdSegment(field: string, value: string): string` — przy błędzie rzuca `AppError("VALIDATION_FAILED", …, { field })`
  - `threadIds.conversation(identity: Pick<Identity, "tenantId" | "userIdHash">, conversationId: string): string` → `conv:${tenantId}:${userIdHash}:${conversationId}`
  - `threadIds.triage(tenantId: string, ticketId: string): string` → `triage:${tenantId}:${ticketId}`

- [ ] **Step 1: Napisz testy** (Review Focus 5):

```ts
it("builds conversation ids", () => expect(threadIds.conversation({ tenantId: "t1", userIdHash: "h_ab" }, "c1")).toBe("conv:t1:h_ab:c1"));
it.each(["a:b", "", "x".repeat(65), "a b", "ą"])("rejects segment %j", (bad) =>
  expect(() => threadIds.triage(bad, "T-1001")).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" })));
it("different users never share a thread", () =>
  expect(threadIds.conversation({ tenantId: "t1", userIdHash: "h_a" }, "c")).not.toBe(threadIds.conversation({ tenantId: "t1", userIdHash: "h_b" }, "c")));
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(memory): add validated thread id builders`
