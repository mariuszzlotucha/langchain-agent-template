# Etap 7. API NestJS

## Zadanie 7.1: Bootstrap NestJS

**Files:**
- Modify: `package.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`
- Create: `src/api/main.ts`, `src/api/configure-app.ts`, `src/api/app.module.ts`, `src/api/core.module.ts`, `src/api/tokens.ts`
- Create: `src/api/common/filters/app-exception.filter.ts`, `src/api/common/pipes/zod-validation.pipe.ts`
- Create: `src/api/health/health.controller.ts`, `src/api/health/health.module.ts`
- Create: `tests/support/setup.ts`, `tests/support/test-app.ts`, `tests/api/health.test.ts`

**Interfaces:**
- Consumes: `createCore`, `Core` (1.3 i dalej), `loadEnv` (0.2), `toAppError` (0.3), `buildStartupSummary` (0.2).
- Produces:
  - `CORE = Symbol("CORE")`
  - `CoreModule` (`@Global`, provider `CORE` z `useFactory: () => createCore(loadEnv(process.env))`, `CoreLifecycle.onApplicationShutdown` wywołuje `core.close()`)
  - `AppModule`
  - `configureApp(app: NestExpressApplication): void`
  - `class ZodValidationPipe<T> implements PipeTransform { constructor(schema: z.ZodType<T>) }` — przy błędzie `AppError("VALIDATION_FAILED", "Invalid request", { paths })`
  - `AppExceptionFilter`
  - (testy) `createTestApp(core: Core): Promise<NestExpressApplication>`

Zmiany w narzędziach (ustalenia 9–12):
- **`package.json` dependencies:**
  - `"@nestjs/common": "12.6.3"`, `"@nestjs/core": "12.6.3"`, `"@nestjs/platform-express": "12.6.3"`;
  - `"nestjs-pino": "5.3.2"`, `"pino-http": "11.0.0"`;
  - `"reflect-metadata": "0.2.2"`, `"rxjs": "7.8.2"`.
- **`package.json` devDependencies:**
  - `"@nestjs/testing": "12.6.0"`;
  - `"supertest": "7.3.2"`, `"@types/supertest": "7.2.1"`, `"@types/express": "5.0.6"`;
  - `"concurrently": "10.1.0"`.
- **`engines.node`:** `">=22.12"`.
- **Skrypty:**
  - `"build": "tsc -p tsconfig.build.json"`;
  - `"build:watch": "tsc -p tsconfig.build.json --watch --preserveWatchOutput"`;
  - `"start": "node --enable-source-maps --env-file=.env dist/api/main.js"`;
  - `"start:watch": "node --enable-source-maps --env-file=.env --watch-path=dist dist/api/main.js"`;
  - `"dev": "npm run build && concurrently -k -n tsc,api \"npm:build:watch\" \"npm:start:watch\""`;
  - `"db:setup": "tsx --env-file=.env scripts/db-setup.ts"`, `"ingest": "tsx --env-file=.env scripts/ingest.ts"`;
  - `"time-travel": "tsx --env-file=.env scripts/time-travel.ts"`, `"evals:sync": "tsx --env-file=.env scripts/sync-dataset.ts"`.
- **`tsconfig.json`:** `"experimentalDecorators": true`, `"emitDecoratorMetadata": true`. `verbatimModuleSyntax` zostaje (ustalenie 9).
- **`biome.json`:**
  - `"javascript": { "parser": { "unsafeParameterDecoratorsEnabled": true } }`;
  - `"overrides": [{ "includes": ["src/api/**", "tests/api/**"], "linter": { "rules": { "style": { "useImportType": "off" } } } }]` (składnia sprawdzona).
- **`vitest.config.ts`:** projekt `unit` dostaje `setupFiles: ["tests/support/setup.ts"]`. Plik zawiera tylko `import "reflect-metadata";`.

Szczegóły aplikacji:
- **`configureApp`:**
  - `app.setGlobalPrefix("v1")`;
  - `app.useBodyParser("json", { limit: "64kb" })`;
  - wyłączenie nagłówka `x-powered-by`;
  - `app.useGlobalFilters(new AppExceptionFilter(app.get(Logger)))`.
- **`AppExceptionFilter`:**
  - gdy `res.headersSent`, tylko `res.end()`;
  - `HttpException` z Nest: 404 → `NOT_FOUND`, 413 → `PAYLOAD_TOO_LARGE`, 400 → `VALIDATION_FAILED`;
  - inne błędy przez `toAppError`;
  - odpowiedź `{ error: { code, message, requestId } }`;
  - błędy 5xx logowane jako `error`, pozostałe jako `info`.
- **Logger:** `LoggerModule.forRootAsync({ inject: [CORE], useFactory: (core: Core) => ({ pinoHttp: { logger: core.logger, genReqId } }) })`. `genReqId` przyjmuje nagłówek `x-request-id` zgodny z `^[A-Za-z0-9_-]{8,64}$`, w przeciwnym razie generuje `randomUUID()`. Wartość wraca w nagłówku odpowiedzi.
- **`main.ts`:**
  1. `import "reflect-metadata"` jako pierwszy import;
  2. `NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true })`;
  3. `useLogger`, `configureApp`, `enableShutdownHooks`;
  4. log `buildStartupSummary`;
  5. `listen(core.env.PORT)`.
- **Health:**
  - `GET /v1/health` → `{ status: "ok" }`;
  - `GET /v1/ready` wykonuje `SELECT 1`, gdy `core.persistence.pool` istnieje → `{ status: "ready" }` albo 503 `UPSTREAM_UNAVAILABLE`.

- [ ] **Step 1:** Wprowadź zmiany w narzędziach, `npm install`, `rm -rf node_modules/.vitest-cache`.
- [ ] **Step 2: Napisz testy.**
  - `GET /v1/health` → 200 `{ status: "ok" }`.
  - `GET /v1/nope` → 404 `{ error: { code: "NOT_FOUND" } }` z nagłówkiem `x-request-id`.
  - Body JSON 70 KB → 413 `PAYLOAD_TOO_LARGE`.
- [ ] **Step 3:** Run `npx vitest run tests/api` → FAIL.
- [ ] **Step 4:** Zaimplementuj.
- [ ] **Step 5:** Run `npm run typecheck && npm run lint && npm test` → PASS. Ręcznie: `npm run build && npm start` (z `.env` i bazą) → `curl localhost:3000/v1/health`, a `Ctrl+C` loguje zamknięcie rdzenia.
- [x] **Step 6: Dopisz do `docs/archive/NESTJS.md` sekcję „5. Korekty po weryfikacji (2026-11-20)”.** Wykonane 2026-12-03 przy przeniesieniu dokumentu do archiwum. Treść:
  1. Pkt 2 jest nieaktualny: `verbatimModuleSyntax` nie psuje DI. Problemem jest tylko `import type` klasy, który wymusza reguła Biome `useImportType`.
  2. Pkt 4: Vitest 5 emituje metadane według `tsconfig`, więc SWC jest zbędne. `tsx` metadanych nie emituje.
  3. Pkt 5: TS 7.0.2 obsługuje `emitDecoratorMetadata`. Natomiast `@nestjs/cli` nie zadziała, bo TS 7 nie ma API kompilatora.
  4. Pkt 6: NestJS 12.6.0 jest natywnie ESM.
  5. Tabela w sekcji 1: rozłączenie klienta wykrywa `res.on("close")`, a nie `req.on("close")`.
  6. Biome wymaga `unsafeParameterDecoratorsEnabled`.
  7. Pakiety: bez `@nestjs/config`, `@nestjs/cli` i `@swc/core`.

  Na końcu dodaj odnośnik do sekcji „Ustalenia z weryfikacji” w tym planie.
- [ ] **Step 7: Commit** — `feat(api): bootstrap NestJS 12 with core module, health and error filter`

## Zadanie 7.2: Uwierzytelnianie i tożsamość

**Files:**
- Create: `src/api/common/auth/api-key-identity.guard.ts`, `src/api/common/auth/current-identity.decorator.ts`, `src/api/common/auth/assert-role.ts`
- Create: `tests/api/auth.test.ts`

**Interfaces:**
- Consumes: `Identity`, `ROLES`, `hasRole` (2.1), `hmacId` (1.2), `ID_SEGMENT` (2.3).
- Produces:
  - `ApiKeyIdentityGuard implements CanActivate`, który ustawia `request.identity: Identity`
  - `CurrentIdentity` (`createParamDecorator`)
  - `assertRole(identity: Identity, role: string): void` — rzuca `AppError("FORBIDDEN", …)`
  - (testy) `authHeaders(overrides?: { tenantId?: string; userId?: string; roles?: string[]; apiKey?: string }): Record<string, string>`

Guard:
1. `authorization: Bearer <klucz>` porównany przez `timingSafeEqual` na skrótach SHA-256 obu wartości, żeby długość nie wyciekała.
2. Nagłówki `x-tenant-id` i `x-user-id` zgodne z `ID_SEGMENT`.
3. `x-user-roles` to lista po przecinku, każda rola zgodna z `^[a-z]+:[a-z]+$`.
4. Każdy błąd → `401 UNAUTHENTICATED` z tym samym komunikatem `"Unauthenticated"`.
5. `userIdHash = hmacId(userId, env.REDACTION_HMAC_SECRET)`.

Komentarz w kodzie: w aplikacji docelowej podmień ten guard na własny (JWT), który ustawia `request.identity`.

Na potrzeby testu dodaj w tym zadaniu `GET /v1/me` (zwraca `{ tenantId, userIdHash, roles }`). Zostaje jako endpoint diagnostyczny.

- [ ] **Step 1: Napisz testy.**
  - Brak nagłówka, zły klucz, klucz innej długości → 401 z identycznym body.
  - `x-user-id: a:b` → 401 (Review Focus 5).
  - Poprawne nagłówki → 200 i `userIdHash` w formacie `h_…`, bez surowego `userId` w body.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): add API key identity guard`

## Zadanie 7.3: Interceptor idempotencji

**Files:**
- Create: `src/api/common/idempotency/idempotency.interceptor.ts`, `tests/api/idempotency.test.ts`

**Interfaces:**
- Consumes: `IdempotencyStore` (4.3), `Identity` z guarda (7.2).
- Produces:
  - `IdempotencyInterceptor implements NestInterceptor` (wstrzykuje `CORE`)
  - `requestHash(method: string, path: string, body: unknown): string` — `sha256(\`${method} ${path}\n${stableStringify(body)}\`)`, klucze obiektów posortowane

Działanie:
- Nagłówek `idempotency-key` jest wymagany i musi pasować do `^[A-Za-z0-9_-]{8,128}$`. Brak albo zły format → 400 `VALIDATION_FAILED`.
- Wynik `begin`:
  - `new` → wykonaj handler, potem `complete(statusCode, body)`; przy błędzie `abandon` i przekaż błąd dalej;
  - `in_progress` → 409 `IDEMPOTENCY_IN_PROGRESS`;
  - `completed` → odtwórz status i body bez wywołania handlera;
  - `mismatch` → 422 `IDEMPOTENCY_KEY_REUSED`.

Guard uruchamia się przed interceptorem, więc `tenantId` jest znany.

Czyszczenie wygasłych kluczy (przegląd S-04, F4):
- `PgIdempotencyStore` usuwa wpis starszy niż `IDEMPOTENCY_TTL_MS` tylko wtedy, gdy wraca ten sam klucz, więc tabela `idempotency_keys` rośnie bez końca.
- Dodaj okresowe `DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'` z indeksem na `created_at` (nowa migracja `002_idempotency_created_at`).
- Uruchamiaj je przy starcie i co godzinę, z testem integracyjnym.
- `complete` zapisuje wynik tylko przy stanie `in_progress` (kontrakt `tests/support/contracts/idempotency-store.contract.ts`).

- [ ] **Step 1: Napisz testy** na kontrolerze testowym zdefiniowanym w pliku testu (`POST /v1/test/echo` z licznikiem wywołań).
  - Powtórzenie z tym samym kluczem → to samo body, licznik = 1.
  - Inne body z tym samym kluczem → 422.
  - Klucz w stanie `in_progress` (ustawiony przez `store.begin` w teście) → 409.
  - Handler rzuca wyjątek, potem ponowienie z tym samym kluczem → wykonuje się, licznik = 2.
  - Brak nagłówka → 400.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): add Idempotency-Key interceptor`

## Zadanie 7.4: Rozmowa ze strumieniem SSE

**Files:**
- Create: `src/api/common/sse/sse-writer.ts`, `src/api/common/active-runs.ts`
- Create: `src/api/conversations/stream-events.ts`, `src/api/conversations/dto.ts`, `src/api/conversations/conversations.service.ts`, `src/api/conversations/conversations.controller.ts`, `src/api/conversations/conversations.module.ts`
- Create: `tests/support/sse.ts`, `tests/api/stream-events.test.ts`, `tests/api/conversations.test.ts`, `tests/api/conversations.service.test.ts`

**Interfaces:**
- Consumes: `SupportAgent`, `buildSupportRunConfig`, `toPendingApprovals`, `getPendingApprovals`, `finalizeSupportAnswer`, `SUPPORT_ANSWER_TOOL` (5.4), `ThreadLease` (4.3), `threadIds` (2.3), `toAppError` (0.3).
- Produces:

```ts
type SseEvent =
  | { type: "token"; data: { text: string } }
  | { type: "progress"; data: { stage: string; detail?: string } }
  | { type: "tool_call"; data: { name: string } }
  | { type: "tool_result"; data: { name: string; ok: boolean } }
  | { type: "approval_required"; data: PendingApproval }
  | { type: "final"; data: FinalAnswer }
  | { type: "error"; data: { code: AppErrorCode; message: string; requestId: string } }
  | { type: "done"; data: Record<string, never> };
function mapStreamChunk(chunk: readonly [string, unknown]): SseEvent[];
interface SseTarget {
  status(code: number): unknown; setHeader(name: string, value: string): unknown; flushHeaders(): void;
  write(chunk: string): boolean; end(): void; on(event: "close", listener: () => void): unknown;
  readonly writableFinished: boolean; readonly headersSent: boolean;
}
function formatSseEvent(event: SseEvent, id: number): string; // `event: ${type}\nid: ${id}\ndata: ${json}\n\n`
class SseWriter { constructor(target: SseTarget, options?: { heartbeatMs?: number /* 15000 */ }); open(): void; send(event: SseEvent): void; close(): void; onClientClose(listener: () => void): void; readonly closed: boolean }
class ActiveRuns { register(controller: AbortController): () => void; abortAll(reason: string): void; readonly size: number }
const SendMessageBodySchema = z.object({ message: z.string().trim().min(1).max(20_000) });
class ConversationsService { streamMessage(identity: Identity, conversationId: string, message: string, target: SseTarget, requestId: string): Promise<void> }
// POST /v1/conversations/:conversationId/messages  (guard ApiKeyIdentityGuard, @Res() → SSE)
```

Reguły `mapStreamChunk` (ustalenie 19):
- **`messages`:** `AIMessage` albo `AIMessageChunk` z węzła `model_request` z niepustym `.text` → `token`. Wiadomości `ToolMessage` są pomijane, żeby surowe wyniki narzędzi nie trafiały do klienta.
- **`updates.__interrupt__`:** `toPendingApprovals(value)` → `approval_required`.
- **`updates.model_request.messages`:** każde wywołanie narzędzia o nazwie innej niż `support_answer` → `tool_call`.
- **`updates.tools.messages`:** każda `ToolMessage` o nazwie innej niż `support_answer` → `tool_result` z `ok: status !== "error"`.
- **`custom`:** gdy payload przechodzi `z.object({ type: z.literal("progress"), stage: z.string().max(40), detail: z.string().max(200).optional() })` → `progress`.
- Wszystko inne → `[]`.

`SseWriter`:
- `open()` ustawia status 200 i nagłówki:
  - `Content-Type: text/event-stream; charset=utf-8`;
  - `Cache-Control: no-cache, no-transform`;
  - `Connection: keep-alive`;
  - `X-Accel-Buffering: no`.
- Następnie wywołuje `flushHeaders()` i co `heartbeatMs` wysyła `: ping\n\n`.
- `target.on("close")` przy `!writableFinished` oznacza zamknięcie i wywołuje słuchaczy (ustalenie 13).

`streamMessage` w tej kolejności:
1. `threadId` z `threadIds.conversation`.
2. `threadLease.acquire(threadId, env.RUN_TIMEOUT_MS + 30_000)`. Brak lease → `AppError THREAD_BUSY`, jeszcze przed otwarciem SSE, więc klient dostaje zwykłe 409.
3. Czekające zatwierdzenie → zwolnij lease i rzuć `APPROVAL_PENDING`.
4. `writer.open()`. Dalej: `controller` do `onClientClose`, `activeRuns.register(controller)`, `signal = AbortSignal.any([controller.signal, AbortSignal.timeout(env.RUN_TIMEOUT_MS)])`.
5. `agent.stream({ messages: [{ role: "user", content: message }] }, { ...buildSupportRunConfig(…), streamMode: ["updates", "messages", "custom"] })`. Każdy element przechodzi przez `mapStreamChunk` i `writer.send`, dopóki `!writer.closed`.
6. Bez `approval_required`: `agent.graph.getState(config)` → `final` z `finalizeSupportAnswer(state.values)`.
7. Błąd → zdarzenie `error` z `toAppError`, jeśli writer jest otwarty.
8. `finally`: `done`, `writer.close()`, wyrejestrowanie z `ActiveRuns`, `lease.release()`.
9. Log startu i końca z `requestId`, `conversationId`, `durationMs` i wynikiem. Bez `thread_id`, bo zawiera hash użytkownika.

`CoreLifecycle.beforeApplicationShutdown` wywołuje `activeRuns.abortAll("shutdown")`.

- [ ] **Step 1: Napisz testy jednostkowe `mapStreamChunk`** na obiektach o kształcie z ustalenia 19.
  - Token z `model_request`.
  - `ToolMessage` w trybie `messages` → `[]`.
  - `__interrupt__` → `approval_required` z `toolName: "request_refund"`.
  - `support_answer` jest odfiltrowane.
  - `custom` z błędnym kształtem → `[]`.
- [ ] **Step 2: Napisz testy e2e w `tests/api/conversations.test.ts`** (`createTestApp(core)` + supertest, `parseSse` z `tests/support/sse.ts`).
  - Pytanie do bazy wiedzy: zdarzenia `tool_call` → `tool_result` → `final` → `done` w tej kolejności, a `final.data.citations[0].sourceId === "zwroty.md"`.
  - Zwrot 25000: jest `approval_required` z `allowedDecisions: ["approve", "edit", "reject"]` i nie ma `final`.
  - Kolejna wiadomość, gdy zatwierdzenie czeka → 409 `APPROVAL_PENDING`.
  - **[RF1]** lease zajęty wcześniej przez `core.ports.threadLease.acquire(threadId, 60_000)` → 409 `THREAD_BUSY` jako JSON.
  - Wiadomość pusta → 400. Wiadomość 4001 znaków przy `MAX_INPUT_CHARS=4000` → `final.data.answer === GUARDRAIL_TEXTS.tooLong(4000)` i model nie został wywołany.
- [ ] **Step 3: Napisz test jednostkowy serwisu [RF3]** w `tests/api/conversations.service.test.ts`.
  - Fałszywy `SseTarget` (`EventEmitter`, `writableFinished = false`).
  - Agent-zaślepka, którego `stream` wysyła jeden element i czeka na `signal`.
  - Po `target.emit("close")`: zaślepka widzi `signal.aborted === true`, fałszywy lease nie jest trzymany, a po zamknięciu nie ma kolejnych `write`.
  - Drugi test: `activeRuns.abortAll("shutdown")` kończy strumień zdarzeniem `error` z kodem `RUN_ABORTED`.
- [ ] **Step 4:** Run → FAIL.
- [ ] **Step 5:** Zaimplementuj.
- [ ] **Step 6:** Run → PASS. Ręcznie: `curl -N -X POST localhost:3000/v1/conversations/c1/messages -H 'content-type: application/json' -H "authorization: Bearer $API_KEY" -H 'x-tenant-id: demo' -H 'x-user-id: u1' -d '{"message":"Jak zwrócić towar?"}'`, a potem przerwij `Ctrl+C` i sprawdź w logu `RUN_ABORTED`.
- [ ] **Step 7: Commit** — `feat(api): stream support conversations over SSE`

## Zadanie 7.5: Zatwierdzanie, odczyt i usuwanie rozmowy

**Files:**
- Create: `src/api/conversations/approvals.service.ts`, `tests/api/approvals.test.ts`
- Modify: `src/api/conversations/conversations.controller.ts`, `src/api/conversations/dto.ts`, `src/api/conversations/conversations.service.ts`

**Interfaces:**
- Consumes: `canDecide` (5.3), `getPendingApprovals`, `finalizeSupportAnswer`, `toTranscript` (5.4), `IdempotencyInterceptor` (7.3), `AuditLog` (2.2).
- Produces:

```ts
const ApprovalDecisionBodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve") }),
  z.object({ type: z.literal("edit"), args: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("reject"), message: z.string().max(500).optional() }),
]);
const InterruptIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
type ApprovalResult = { status: "completed"; final: FinalAnswer } | { status: "awaiting_approval"; approvals: PendingApproval[] };
class ApprovalsService { decide(identity: Identity, conversationId: string, interruptId: string, body: ApprovalDecision): Promise<ApprovalResult> }
// POST   /v1/conversations/:conversationId/approvals/:interruptId  (IdempotencyInterceptor, 200)
// GET    /v1/conversations/:conversationId → { conversationId, messages: toTranscript(...), pendingApprovals } | 404
// DELETE /v1/conversations/:conversationId → 204 (lease + checkpointer.deleteThread)
```

`decide` w tej kolejności:
1. Znajdź `interruptId` wśród `getPendingApprovals`. Nie ma go → `NO_PENDING_APPROVAL` (ustalenie 4).
2. `canDecide` zwraca `false` → `FORBIDDEN`.
3. Lease. Zajęty → `THREAD_BUSY`.
4. `agent.invoke(new Command({ resume: { [interruptId]: decision } }), runConfig)`, gdzie `decision` to:
   - `{ type: "approve" }`;
   - `{ type: "edit", edited_action: { name: toolName, args } }`;
   - `{ type: "reject", message }`.
5. `MiddlewareError` z `cause` `ZodError` → `INVALID_DECISION`.
6. Wynik: `__interrupt__` → `awaiting_approval`, w przeciwnym razie `completed` z `finalizeSupportAnswer(result)`.
7. Audyt `approval.decided` z `details: { toolName, decision: type, outcome: "applied" | "invalid" }` w `finally`.
8. Zwolnienie lease.

- [ ] **Step 1: Napisz testy.** Rozmowę doprowadź do przerwania przy zwrocie 25000 przez endpoint z 7.4.
  - Zatwierdzenie z rolą `refund:approve` → 200 `completed`, w repozytorium jeden zwrot, audyt `approval.decided` z decyzją `approve`.
  - Zatwierdzenie bez roli → 403, a `GET` pokazuje nadal jedno oczekujące zatwierdzenie.
  - Odrzucenie bez roli → 200 `completed`, bez zwrotu.
  - Edycja `{ amountMinor: 0 }` z rolą → 422 `INVALID_DECISION`, a `GET` pokazuje nadal jedno oczekujące zatwierdzenie.
  - **[RF2]** ponowne zatwierdzenie z nowym `Idempotency-Key` → 409 `NO_PENDING_APPROVAL`, nadal jeden zwrot.
  - Powtórzenie z tym samym kluczem → 200 z tym samym body, `agentModel.callCount` bez zmian.
  - `GET` → transkrypt z rolami `user` i `assistant`.
  - `DELETE` → 204, potem `GET` → 404.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): add approval decisions, transcript and conversation deletion`

## Zadanie 7.6: Endpointy triage

**Files:**
- Create: `src/api/tickets/triage.controller.ts`, `src/api/tickets/triage.service.ts`, `src/api/tickets/dto.ts`, `src/api/tickets/tickets.module.ts`
- Create: `tests/api/triage.test.ts`

**Interfaces:**
- Consumes: `TriageGraph`, `EscalationRequest` (6.1), `threadIds.triage` (2.3), `assertRole` (7.2), `IdempotencyInterceptor` (7.3).
- Produces:
  - `type TriageResult = { status: "completed"; outcome: "auto_replied" | "escalated" | "not_found"; category: string; priority: string; draftReply?: string; assignee?: string } | { status: "awaiting_input"; interruptId: string; request: EscalationRequest }`
  - `POST /v1/tickets/:ticketId/triage` — rola `support:agent`. Gdy przerwanie już czeka, zwraca `awaiting_input` bez nowego biegu.
  - `POST /v1/tickets/:ticketId/triage/resume` — body `{ interruptId, assignee }`, rola `support:lead`, `IdempotencyInterceptor`, wznowienie przez `Command({ resume: { [interruptId]: { assignee } } })`.

`ticketId` jest walidowany przez `/^T-\d{4,}$/`. Każde wywołanie ma pełną konfigurację z „Global Constraints”: `runName: "ticket-triage"`, `metadata: { tenantId, ticketId }`.

- [ ] **Step 1: Napisz testy.**
  - Bez roli `support:agent` → 403.
  - Kategoria `billing` → `completed` i `auto_replied`.
  - Kategoria `refund` → `awaiting_input`. Ponowny `POST` triage → to samo `interruptId`.
  - Wznowienie przez `support:agent` → 403. Przez `support:lead` → `escalated` z `assignee`.
  - Ponowne wznowienie z nowym kluczem → 409 `NO_PENDING_APPROVAL`.
  - `assignee` z `:` → 400.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): expose ticket triage with escalation resume`
