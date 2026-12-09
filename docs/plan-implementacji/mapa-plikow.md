# Mapa plików (stan docelowy)

```
src/
  composition.ts                 createCore(env, overrides): Core — jedyne miejsce składania rdzenia
  studio.ts                      wejście dla langgraph.json (bez Nest)
  studio/studio-graphs.ts        createStudioGraphs(core): grafy dla serwera dev (kontekst domyślny, tracer rdzenia)
  studio/close-on-signal.ts      closeCoreOnSignal(core): zamyka rdzeń na SIGTERM i SIGINT
  config/env.ts                  schemat Zod, loadEnv, ConfigError
  config/model-retry.ts          MODEL_RETRY, worstCaseModelCallMs (budżet czasu w loadEnv)
  config/startup-summary.ts      podsumowanie konfiguracji bez sekretów
  errors/app-error.ts            AppError, kody, toAppError
  domain/identity.ts             Identity, ROLES, hasRole
  domain/ticket.ts               Ticket, Refund, remainingRefundableMinor, applyRefund
  domain/refund-policy.ts        RefundPolicy, evaluateRefund, requiresHumanApproval
  domain/usage-day.ts            utcDay, secondsUntilNextUtcDay (S-12)
  ports/*.ts                     TicketRepository, AuditLog, Clock, PreferencesRepository,
                                 VectorIndex, Retriever, ThreadLease, IdempotencyStore, RateLimiter,
                                 UsageLedger (S-12)
  adapters/in-memory-ticket-repository.ts, seed-tickets.ts, system-clock.ts,
           logger-audit-log.ts, store-preferences-repository.ts,
           pg-vector-index.ts, pg-thread-lease.ts, pg-idempotency-store.ts,
           in-memory-rate-limiter.ts, pg-rate-limiter.ts,
           in-memory-usage-ledger.ts, pg-usage-ledger.ts
  models/create-chat-model.ts, create-embeddings.ts
  observability/redact.ts, langsmith.ts, logger.ts
  memory/thread-id.ts, postgres.ts, migrations.ts
  retrieval/fusion.ts, quality-gate.ts, query-transforms.ts, retriever.ts, citations.ts
  ingestion/load-markdown.ts, split.ts, ingest.ts
  workflows/refund.workflow.ts   Functional API nad domain/
  tools/tool-context.ts, tool-names.ts, *.tool.ts (4 narzędzia)
  middleware/guardrails.ts, trim-messages.ts, stack.ts, model-attempt-reset.ts, pii-redaction.ts,
             circuit-breaker.ts, run-token-budget.ts
  agents/support/support.prompt.ts, support.schema.ts, support.tools.ts, support.agent.ts,
                 approval-policy.ts, run-config.ts, approvals.ts, finalize.ts, transcript.ts
  graphs/time-travel.ts
  graphs/ticket-triage/state.ts, routing.ts, graph.ts, nodes/{load-ticket,classify,draft-reply,escalate}.ts
  api/main.ts, configure-app.ts, app.module.ts, core.module.ts, tokens.ts
  api/common/auth/{api-key-identity.guard,current-identity.decorator,access.decorator,roles.guard}.ts
  api/common/idempotency/idempotency.interceptor.ts
  api/common/rate-limit/rate-limit.guard.ts
  api/common/budget/tenant-budget.guard.ts
  api/common/security/security-headers.ts
  api/common/filters/app-exception.filter.ts
  api/common/pipes/zod-validation.pipe.ts
  api/common/sse/sse-writer.ts
  api/common/active-runs.ts
  api/health/{health.controller,health.module}.ts
  api/conversations/{conversations.controller,conversations.service,approvals.service,
                     stream-events,dto,conversations.module}.ts
  api/tickets/{triage.controller,triage.service,dto,tickets.module}.ts
tests/
  support/   test-env.ts, test-identity.ts, test-core.ts, test-app.ts, import-graph.ts,
             run-tool.ts, sse.ts, setup.ts, contracts/*.contract.ts
  fakes/     static-vector-index.ts, in-memory-vector-index.ts, counting-embeddings.ts,
             recording-audit-log.ts, fixed-clock.ts, in-memory-thread-lease.ts,
             in-memory-idempotency-store.ts
  fixtures/kb/*.md
  unit/ graph/ api/ integration/
             S-10: unit/middleware/model-attempt-reset.test.ts, unit/adapters/in-memory-rate-limiter.test.ts,
             unit/api/rate-limit.test.ts, integration/pg-rate-limiter.test.ts,
             support/contracts/rate-limiter.contract.ts, unit/middleware/pii-redaction.test.ts,
             unit/adapters/pg-rate-limiter.test.ts
             S-11: unit/middleware/circuit-breaker.test.ts, unit/models/provider-failures.test.ts
             S-12: unit/middleware/run-token-budget.test.ts, unit/domain/usage-day.test.ts,
             unit/adapters/in-memory-usage-ledger.test.ts, integration/pg-usage-ledger.test.ts,
             support/contracts/usage-ledger.contract.ts, unit/api/run-budget.test.ts,
             unit/api/usage-ledger.test.ts, unit/api/tenant-budget.test.ts
evals/       datasets/support-qa.jsonl, fixtures/kb/*.md, evaluators/*.ts, target.ts,
             thresholds.ts, check-thresholds.ts, run-evals.ts
scripts/     db-setup.ts, ingest.ts, sync-dataset.ts, time-travel.ts
docs/adr/    0002-kompozycja-rdzenia-poza-nest.md, 0003-deduplikacja-bez-record-managera.md,
             0004-hitl-per-call.md
docs/THREAT-MODEL.md            model zagrożeń: zasoby, granice zaufania, zabezpieczenia i luki (T)
```

Kształt `Core` po ostatnim etapie (każde zadanie dopisuje swoją część):

```ts
interface CoreModels { agent: BaseChatModel; utility: BaseChatModel; summary: BaseChatModel; fallback: BaseChatModel | null }
interface CorePorts {
  tickets: TicketRepository; audit: AuditLog; clock: Clock; preferences: PreferencesRepository;
  vectorIndex: VectorIndex; threadLease: ThreadLease; idempotency: IdempotencyStore; rateLimiter: RateLimiter;
}
interface Core {
  env: Env; logger: Logger; models: CoreModels; embeddings: EmbeddingsInterface; tracing: Tracing;
  persistence: { pool: pg.Pool | null; checkpointer: BaseCheckpointSaver; store: BaseStore };
  ports: CorePorts; refundPolicy: RefundPolicy; retriever: Retriever;
  refundWorkflow: RefundWorkflow; supportAgent: SupportAgent; triageGraph: TriageGraph;
  close(): Promise<void>;
}
```
