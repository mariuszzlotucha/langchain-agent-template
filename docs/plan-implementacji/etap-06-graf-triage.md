# Etap 6. Graf triage i time travel

## Zadanie 6.1: Graf triage

**Files:**
- Create: `src/graphs/ticket-triage/state.ts`, `src/graphs/ticket-triage/routing.ts`, `src/graphs/ticket-triage/graph.ts`
- Create: `src/graphs/ticket-triage/nodes/load-ticket.ts`, `classify.ts`, `draft-reply.ts`, `escalate.ts`
- Create: `tests/graph/ticket-triage.test.ts`
- Modify: `src/composition.ts`

**Interfaces:**
- Consumes: `TicketRepository`, `AuditLog`, `Clock` (2.2), `Retriever` (3.1), `ID_SEGMENT` (2.3).
- Produces:

```ts
const TriageState = new StateSchema({
  tenantId: z.string(), ticketId: z.string(),
  ticket: z.object({ id: z.string(), subject: z.string(), status: z.string(), remainingRefundableMinor: z.number() }).optional(),
  category: z.enum(["billing", "technical", "refund", "other"]).default("other"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  draftReply: z.string().optional(),
  assignee: z.string().optional(),
  notes: new ReducedValue(z.array(z.string()).default(() => []), { inputSchema: z.string(), reducer: (a, b) => [...a, b] }),
  outcome: z.enum(["auto_replied", "escalated", "not_found"]).optional(),
});
const TriageClassificationSchema = z.object({
  category: z.enum(["billing", "technical", "refund", "other"]),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  rationale: z.string().max(300),
}).meta({ title: "triage_classification" });
interface EscalationRequest { type: "escalation"; ticketId: string; category: string; priority: string; reason: string }
const EscalationResumeSchema = z.object({ assignee: z.string().regex(ID_SEGMENT) });
function routeAfterClassify(state: { category: string; priority: string }): "draft_reply" | "escalate";
// escalate when priority ∈ {high, urgent} or category === "refund"
function createTicketTriageGraph(deps: { tickets: TicketRepository; retriever: Retriever; model: BaseChatModel; audit: AuditLog; clock: Clock; checkpointer: BaseCheckpointSaver | undefined });
type TriageGraph = ReturnType<typeof createTicketTriageGraph>;
// Core += { triageGraph: TriageGraph } (model = models.utility; checkpointer undefined when platformManagedPersistence)
```

Węzły:
- **`load_ticket`:** zwraca `new Command({ goto: "classify", update: { ticket } })` albo `new Command({ goto: END, update: { outcome: "not_found" } })`. Rejestracja z `ends: ["classify", END]`.
- **`classify`:** `model.withStructuredOutput(TriageClassificationSchema)`. Rejestracja z `retryPolicy: { maxAttempts: 3, initialInterval: 500 }` i `timeout: 30_000` (ustalenie 18).
- **`draft_reply`:** `retriever.retrieve(ticket.subject, { tenantId })`, a potem `model.invoke` z fragmentami jako danymi. Zwraca `{ draftReply, outcome: "auto_replied", notes: "drafted" }`.
- **`escalate`:**
  1. `interrupt<EscalationRequest>({ type: "escalation", ticketId, category, priority, reason })`;
  2. `EscalationResumeSchema.parse` — przy złym payloadzie węzeł rzuca błąd, a przerwanie dalej czeka;
  3. dopiero potem audyt `triage.escalated` i `{ assignee, outcome: "escalated" }`.

  Kod przed `interrupt` uruchamia się ponownie przy wznowieniu, dlatego efekty uboczne są dopiero po nim.

- [ ] **Step 1: Napisz testy**, z `fakeModel().structuredResponse({ … })` i `MemorySaver`.
  - `category` = `"other"` w stanie, gdy żaden węzeł jej nie ustawił. Ten test pilnuje lekcji z błędem `Annotation`.
  - Priorytet `normal`, kategoria `billing` → `outcome: "auto_replied"`, jest `draftReply`.
  - Kategoria `refund` → przerwanie z `value.type === "escalation"`.
  - Wznowienie `{ assignee: "a b" }` → błąd, a przerwanie dalej czeka.
  - Wznowienie `{ assignee: "lead_1" }` → `outcome: "escalated"`, audyt `triage.escalated`.
  - `T-9999` → `outcome: "not_found"`.
  - Wywołanie z `recursionLimit: 25` przechodzi bez `GraphRecursionError`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj i podłącz w `createCore`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(graphs): add ticket triage graph with escalation interrupt`

## Zadanie 6.2: Time travel

**Files:**
- Create: `src/graphs/time-travel.ts`, `scripts/time-travel.ts`, `tests/graph/time-travel.test.ts`

**Interfaces:**
- Consumes: `TriageGraph` (6.1).
- Produces:

```ts
interface CheckpointSummary { checkpointId: string; step: number; next: string[]; createdAt: string }
function listCheckpoints(graph: Pick<TriageGraph, "getStateHistory">, threadId: string): Promise<CheckpointSummary[]>;
function forkFromCheckpoint(graph: Pick<TriageGraph, "updateState">, input: { threadId: string; checkpointId: string; values: Record<string, unknown>; asNode?: string }): Promise<RunnableConfig>;
function replayFromCheckpoint(graph: Pick<TriageGraph, "invoke">, input: { threadId: string; checkpointId: string }, config: RunnableConfig): Promise<unknown>;
```

CLI: `npm run time-travel -- <list|replay|fork> --thread <id> [--checkpoint <id>] [--set key=value]…`. Działa na rdzeniu z Postgres.

- [ ] **Step 1: Napisz test.**
  1. Pełny bieg ścieżką `auto_replied`.
  2. `listCheckpoints` zawiera checkpoint z `next: ["classify"]`.
  3. `forkFromCheckpoint` z `{ category: "refund", priority: "high" }` i `asNode: "classify"`.
  4. `invoke(null, forkConfig)` kończy się przerwaniem eskalacji z `category: "refund"`.
  5. Oryginalna gałąź ma nadal `outcome: "auto_replied"`.
  6. `replayFromCheckpoint` z tego samego checkpointu (model z kolejną odpowiedzią w kolejce) kończy się znowu `outcome: "auto_replied"`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(graphs): add time travel helpers and CLI`
