# Klucz API i tożsamość z guarda (S-09) — plan implementacji

## Overview

Każde żądanie do API, poza `GET /v1/health` i `GET /v1/ready`, przechodzi przez globalny guard klucza API. Bez poprawnego klucza i nagłówków tożsamości klient dostaje `401 UNAUTHENTICATED` z tym samym body. Guard buduje `Identity` z nagłówków `x-tenant-id`, `x-user-id` i `x-user-roles`, a `userIdHash = hmacId(userId, REDACTION_HMAC_SECRET)`. Tożsamość z guarda zastępuje stały kontekst demo (`demoToolContext`, `DEMO_USER_ID_HASH`) w kontekście narzędzi i w metadanych biegu agenta.

To wycinek S-09 `api-auth` z `context/foundation/roadmap.md:189-199`, czyli zadanie 7.2 (`docs/plan-implementacji/etap-07-api-nestjs.md:90-124`) i z zadania 2.1 tylko część `Identity`, `ROLES` i `hasRole`.

## Current State Analysis

- Żaden endpoint nie ma guarda. `POST /v1/chat` odpowiada każdemu (`src/api/chat/chat.controller.ts:21-27`).
- `ChatService.reply` podaje agentowi `demoToolContext(env.DEMO_TENANT_ID, requestId)` (`src/api/chat/chat.service.ts:22-23`). `demoToolContext` wstawia stały `DEMO_USER_ID_HASH = "h_" + "0".repeat(32)` (`src/tools/tool-context.ts:14-20`).
- `buildSupportRunConfig` już przenosi `requestId`, `tenantId` i `userIdHash` z kontekstu do `metadata` (`src/agents/support/run-config.ts:25-33`). Anonymizer LangSmith przepuszcza te trzy klucze bez maskowania (`src/observability/langsmith.ts:24`).
- `hmacId(value, secret)` daje `h_` i 32 znaki hex (`src/observability/redact.ts:50-52`), ale nikt go nie woła.
- `env.API_KEY` i `env.REDACTION_HMAC_SECRET` są wymagane i mają co najmniej 32 znaki (`src/config/env.ts:82-83`).
- `DEMO_TENANT_ID` (domyślnie `t1`) ma dwie role: tenant kontekstu czatu i tenant ticketów seed w pamięci (`src/composition.ts:128-129`).
- `AppError` ma kody `UNAUTHENTICATED` (401) i `FORBIDDEN` (403) (`src/errors/app-error.ts:7-8,26-27`). `AppExceptionFilter` zamienia `AppError` na `{ error: { code, message, requestId } }`.
- Nie ma `src/domain/identity.ts`. W domenie jest tylko `ticket.ts`.
- Testy budują kontekst przez `TEST_CONTEXT = demoToolContext("t1", TEST_REQUEST_ID)` (`tests/support/test-identity.ts:6`), z którego korzysta `runToolViaAgent` i testy narzędzi, middleware, agenta i grafu.
- `tests/unit/api/exception-filter.test.ts:11-35` montuje własny `ErrorTestController` przez `startTestApp({ controllers })`. Pod globalnym guardem ten kontroler dostałby 401.

## Desired End State

- `POST /v1/chat` bez nagłówka `authorization`, ze złym kluczem albo z kluczem innej długości dostaje `401` i identyczne body `{ error: { code: "UNAUTHENTICATED", message: "Unauthenticated", requestId } }`. Model nie jest wołany.
- `x-tenant-id` albo `x-user-id` spoza `ID_SEGMENT` (np. `a:b`), brak któregoś z nich albo rola spoza `^[a-z]+:[a-z]+$` w `x-user-roles` daje to samo `401`.
- `GET /v1/me` z poprawnymi nagłówkami zwraca `200 { tenantId, userIdHash, roles }`. `userIdHash` pasuje do `^h_[0-9a-f]{32}$`, a surowy `userId` nie występuje w body.
- `GET /v1/health` i `GET /v1/ready` działają bez klucza. Nieznana trasa nadal daje `404`.
- `POST /v1/chat` z poprawnymi nagłówkami odpowiada jak dziś. Metadane każdego biegu modelu i narzędzia niosą `tenantId` z nagłówka i `userIdHash = hmacId(userId)`, a nie `DEMO_USER_ID_HASH`.
- W `src/` nie ma `DEMO_USER_ID_HASH`, `demoToolContext` ani `DEMO_TENANT_ID`. Tenant ticketów seed ustawia `SEED_TENANT_ID` (domyślnie `t1`).
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona.

### Key Discoveries:

- Guard globalny (`APP_GUARD`) działa tylko na trasach, które istnieją. `GET /v1/nope` nadal daje 404 z filtra (`tests/unit/api/errors.test.ts:24`).
- Body parser działa przed guardami. Body 70 KB bez klucza dostaje więc 413 `PAYLOAD_TOO_LARGE`, nie 401. Testy 413 i 400 z parsera nie potrzebują nagłówków.
- pino-http działa przed guardem, więc `req.id` jest ustawione, a body 401 ma `requestId`.
- Kod Nest w repo wstrzykuje zależności przez jawne `@Inject(...)` (`chat.controller.ts:15-16`, `core.module.ts:15`). Guard robi to samo dla `CORE` i `Reflector`.
- `loadEnv` pomija nieznane klucze. Stare `DEMO_TENANT_ID` w lokalnym `.env` zostanie po cichu zignorowane i nie zatrzyma startu.

## What We're NOT Doing

- Sprawdzanie ról na endpointach i w narzędziach (`assertRole(identity, ROLES.supportAgent)`, rola w `ToolContext`): zadanie 10.3. Teraz powstaje sam `assertRole` z testem.
- `roles` w `ToolContextSchema` i w metadanych biegu: zadanie 10.3.
- `thread_id` z `userIdHash` (`threadIds.conversation`): S-03 i S-04. W tej zmianie `userIdHash` trafia do kontekstu narzędzi i metadanych biegu.
- Limit żądań: S-10. Idempotencja: S-06.
- JWT, wiele kluczy, rotacja klucza i klucz per tenant. Komentarz w guardzie mówi, że aplikacja docelowa podmienia go na własny.
- Logowanie nieudanych prób uwierzytelnienia poza istniejącym logiem żądania pino-http i logiem `info` z `AppExceptionFilter`.
- Seed ticketów dla każdego tenanta. Izolacja tenantów zostaje: inny `x-tenant-id` niż `SEED_TENANT_ID` daje `TICKET_NOT_FOUND`.

## Implementation Approach

Od wejścia do biegu, każda faza z testami Vitest pisanymi najpierw jako FAIL (`docs/plan-implementacji/zasady.md`). Faza 1 dodaje typ domenowy, guard globalny z `@Public()`, dekorator tożsamości, `assertRole` i `GET /v1/me`. Od tej fazy testy czatu wysyłają `authHeaders()`, a czat nadal używa kontekstu demo. Faza 2 przepina czat na tożsamość z guarda, usuwa kontekst demo i zmienia nazwę zmiennej seed. Nest zostaje w `src/api/**`. Typ `Identity` jest w `src/domain/` bez zależności od frameworka, a mapowanie tożsamości na kontekst narzędzi w `src/tools/`.

## Critical Implementation Details

- **Porównanie klucza.** Porównuj `timingSafeEqual` na skrótach SHA-256 obu wartości. Bez skrótu `timingSafeEqual` rzuca przy różnej długości, a długość klucza wycieka czasem odpowiedzi. Każda porażka (brak nagłówka, zły schemat `Bearer`, zły klucz, zły nagłówek tożsamości) rzuca ten sam `AppError("UNAUTHENTICATED", "Unauthenticated")`, bez `details`.
- **Kontroler testowy filtra.** `ErrorTestController` w `tests/unit/api/exception-filter.test.ts` dostaje `@Public()`. Ten test sprawdza filtr, nie uwierzytelnianie.

## Phase 1: Guard i tożsamość na wejściu

### Overview

Globalny guard klucza API ustawia `request.identity`, a health i ready są publiczne. Powstaje `GET /v1/me` do sprawdzenia guarda bez modelu oraz `assertRole` na potrzeby 10.3. Czat jest już chroniony, ale nadal używa kontekstu demo.

### Changes Required:

#### 1. Tożsamość w domenie

**File**: `src/domain/identity.ts` (nowy), `tests/unit/domain/identity.test.ts` (nowy)

**Intent**: Typ tożsamości i role bez zależności od frameworka, wspólne dla guarda, `assertRole` i późniejszego 10.3.

**Contract**: Według zadania 2.1:
`export const ROLES = { refundApprove: "refund:approve", supportAgent: "support:agent", supportLead: "support:lead" } as const;`
`export interface Identity { tenantId: string; userId: string; userIdHash: string; roles: readonly string[] }`
`export function hasRole(identity: Pick<Identity, "roles">, role: string): boolean;`
Test: `hasRole` zwraca `true` dla roli z listy i `false` dla pustej listy i innej roli.

#### 2. Guard klucza API i dekorator publiczny

**File**: `src/api/common/auth/api-key-identity.guard.ts`, `src/api/common/auth/public.decorator.ts` (nowe)

**Intent**: Guard sprawdza klucz i nagłówki tożsamości według zadania 7.2 i ustawia `request.identity`. Trasa z `@Public()` przechodzi bez sprawdzania. Komentarz w guardzie mówi, że aplikacja docelowa podmienia go na własny (np. JWT), który ustawia `request.identity`.

**Contract**:
- `ApiKeyIdentityGuard implements CanActivate`, wstrzykuje `@Inject(CORE)` i `@Inject(Reflector)`.
- `Public = () => SetMetadata(IS_PUBLIC, true)`. Guard czyta metadane przez `reflector.getAllAndOverride(IS_PUBLIC, [handler, class])`.
- Kolejno: `authorization: Bearer <klucz>` porównany z `env.API_KEY` (szczegóły w Critical Implementation Details). Potem `x-tenant-id` i `x-user-id` zgodne z `ID_SEGMENT` (`src/memory/thread-id.ts:2`). Potem `x-user-roles` jako opcjonalna lista po przecinku. Każda rola po `trim` pasuje do `^[a-z]+:[a-z]+$`, a brak nagłówka albo pusta wartość daje `roles: []`.
- `userIdHash = hmacId(userId, env.REDACTION_HMAC_SECRET)`.
- Typ `request.identity` przez rozszerzenie typu `Request` z Express w `src/api/common/auth/`.

#### 3. Dekorator tożsamości i `assertRole`

**File**: `src/api/common/auth/current-identity.decorator.ts`, `src/api/common/auth/assert-role.ts` (nowe)

**Intent**: Handler dostaje tożsamość z guarda parametrem. `assertRole` daje 403, gdy roli brak. Na razie nikt go nie woła (10.3).

**Contract**:
- `CurrentIdentity = createParamDecorator(...)` zwraca `request.identity`. Brak tożsamości (trasa `@Public()` z tym dekoratorem) rzuca `AppError("INTERNAL", ...)` zamiast przepuścić `undefined`.
- `assertRole(identity: Identity, role: string): void` rzuca `AppError("FORBIDDEN", "Forbidden")`, gdy `!hasRole(identity, role)`.

#### 4. Rejestracja guarda, publiczne health i `GET /v1/me`

**File**: `src/api/app.module.ts`, `src/api/health/health.controller.ts`, `src/api/me/me.controller.ts`, `src/api/me/me.module.ts` (nowe dwa ostatnie)

**Intent**: Guard działa na całej aplikacji, a nowy endpoint jest domyślnie chroniony. `GET /v1/me` zostaje jako endpoint diagnostyczny.

**Contract**:
- `AppModule` dostaje provider `{ provide: APP_GUARD, useClass: ApiKeyIdentityGuard }` i importuje `MeModule`.
- `HealthController` dostaje `@Public()` na klasie.
- `GET /v1/me` zwraca `{ tenantId, userIdHash, roles }` z `@CurrentIdentity()`, bez `userId`.

#### 5. Nagłówki w testach

**File**: `tests/support/auth-headers.ts` (nowy), `tests/unit/api/chat.test.ts`, `tests/unit/api/exception-filter.test.ts`, `tests/unit/api/auth.test.ts` (nowy), `tests/unit/api/assert-role.test.ts` (nowy)

**Intent**: Testy API wysyłają poprawne nagłówki jednym helperem. Nowe testy pokrywają guard, `/v1/me` i `assertRole`.

**Contract**:
- `authHeaders(overrides?: { tenantId?: string; userId?: string; roles?: string[]; apiKey?: string }): Record<string, string>`. Domyślnie klucz `testEnvSource().API_KEY`, tenant `t1`, user `u1` i `roles: []` (10.3 zmieni domyślne role na `[ROLES.supportAgent]`).
- `chat.test.ts`: każde żądanie do `/v1/chat` wysyła `authHeaders()`. Nowy przypadek: `POST /v1/chat` bez klucza daje 401, a `model.callCount` się nie zmienia.
- `exception-filter.test.ts`: `ErrorTestController` dostaje `@Public()`.
- `auth.test.ts` (wszystko na `GET /v1/me`):
  - brak `authorization`, zły klucz tej samej długości, klucz innej długości i schemat inny niż `Bearer` dają 401 z identycznym `code` i `message`;
  - `x-user-id: a:b`, brak `x-tenant-id` i rola `Support:Agent` dają 401;
  - poprawne nagłówki dają 200, `userIdHash` równy `hmacId("u1", REDACTION_HMAC_SECRET)` z `testEnvSource()`, `roles` z nagłówka, a body nie zawiera `userId` ani jego wartości;
  - `GET /v1/health` i `GET /v1/ready` bez nagłówków dają 200.
- `assert-role.test.ts`: brak roli daje `AppError` z kodem `FORBIDDEN` i `httpStatus` 403, a obecna rola przechodzi.

### Success Criteria:

#### Automated Verification:

- Nowe testy z `auth.test.ts`, `assert-role.test.ts` i `identity.test.ts` najpierw nie przechodzą: `npx vitest run tests/unit/api/auth.test.ts tests/unit/api/assert-role.test.ts tests/unit/domain/identity.test.ts`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`
- Test architektury przechodzi bez zmian reguł: `npx vitest run tests/unit/architecture.test.ts`

#### Manual Verification:

- `npm run build && npm start`, potem `curl -i localhost:3000/v1/me` daje 401. To samo z nagłówkami `authorization: Bearer $API_KEY`, `x-tenant-id: t1`, `x-user-id: u1` daje 200 z `userIdHash` `h_…`. `curl localhost:3000/v1/health` daje 200. Wynik zapisany w `plan.md`.

**Implementation Note**: po zielonych kryteriach automatycznych zrób commit `feat(api): add API key identity guard` na gałęzi `api-auth`.

---

## Phase 2: Tożsamość w biegu agenta

### Overview

Czat bierze tożsamość z guarda. Kontekst narzędzi i metadane biegu niosą tenant z nagłówka i prawdziwy `userIdHash`. Kontekst demo znika, a zmienna seed ma nazwę zgodną z rolą.

### Changes Required:

#### 1. Kontekst narzędzi z tożsamości

**File**: `src/tools/tool-context.ts`

**Intent**: Jedna funkcja buduje kontekst narzędzi z tożsamości, a stały kontekst demo znika.

**Contract**: Usuń `DEMO_USER_ID_HASH` i `demoToolContext`. Dodaj `toolContextFor(identity: Pick<Identity, "tenantId" | "userIdHash">, requestId: string): ToolContext` z `ToolContextSchema.parse`. `ToolContextSchema` bez zmian.

#### 2. Czat z tożsamością z guarda

**File**: `src/api/chat/chat.controller.ts`, `src/api/chat/chat.service.ts`

**Intent**: Kontroler przekazuje tożsamość do serwisu, a serwis buduje z niej kontekst biegu. Log `chat reply` dostaje `tenantId` i `userIdHash`, bez `userId`.

**Contract**: `reply(@Body() body, @Req() req, @CurrentIdentity() identity: Identity)`. `ChatService.reply(message: string, identity: Identity, requestId: string)` podaje `context: toolContextFor(identity, requestId)`. Usuń komentarz „Until S-09”.

#### 3. Zmienna tenanta seed

**File**: `src/config/env.ts`, `src/composition.ts`, `.env.example`, `tests/unit/config/env.test.ts`

**Intent**: Nazwa mówi, do czego zmienna jeszcze służy: tenant ticketów przykładowych w pamięci.

**Contract**: `DEMO_TENANT_ID` zmienia nazwę na `SEED_TENANT_ID` (ten sam schemat i domyślne `t1`). Komentarz w `env.ts` i `.env.example`: „Tenant ticketów przykładowych w repozytorium w pamięci (do S-04). Żądanie z innym x-tenant-id ich nie widzi.” `createCore` czyta `env.SEED_TENANT_ID`. Testy env sprawdzają nową nazwę.

#### 4. Tożsamość testowa

**File**: `tests/support/test-identity.ts`, `tests/support/auth-headers.ts`, testy używające `TEST_CONTEXT` lub `DEMO_USER_ID_HASH` (`tests/unit/agents/run-config.test.ts`, `tests/unit/agents/ask.test.ts`, `tests/unit/models/provider-timeouts.test.ts`, `tests/unit/middleware/tool-error-sanitizer.test.ts`, `tests/unit/tools/get-ticket.test.ts`, `tests/graph/support-agent.test.ts`, `tests/support/run-tool.ts`)

**Intent**: Testy używają jednej tożsamości testowej zgodnej z `authHeaders()`, z prawdziwym `hmacId`.

**Contract**: `TEST_IDENTITY: Identity = { tenantId: "t1", userId: "u1", userIdHash: hmacId("u1", testEnvSource().REDACTION_HMAC_SECRET), roles: [] }`. `TEST_CONTEXT = toolContextFor(TEST_IDENTITY, TEST_REQUEST_ID)`. `authHeaders()` bierze domyślne wartości z `TEST_IDENTITY`. `run-config.test.ts` sprawdza `userIdHash: TEST_IDENTITY.userIdHash` zamiast `DEMO_USER_ID_HASH`.

#### 5. Test metadanych biegu

**File**: `tests/unit/api/chat.test.ts`

**Intent**: Dowód, że tożsamość z guarda trafia do metadanych każdego biegu modelu i narzędzia.

**Contract**: Test „passes the x-request-id…” (dziś `chat.test.ts:187-201`) wysyła `authHeaders({ tenantId: "t1", userId: "u-meta" })` i sprawdza w każdym `start.metadata` `{ requestId, tenantId: "t1", userIdHash: hmacId("u-meta", secret) }`. Nowy przypadek: `authHeaders({ tenantId: "t2" })` z pytaniem o `T-1001` kończy się 200, a narzędzie zwraca brak ticketu, bo seed jest w `t1`.

### Success Criteria:

#### Automated Verification:

- Nowy test metadanych najpierw nie przechodzi: `npx vitest run tests/unit/api/chat.test.ts`
- Bramka przechodzi: `npm run typecheck && npm run lint && npm test`
- W `src/` nie ma kontekstu demo: `! grep -rnE "DEMO_USER_ID_HASH|demoToolContext|DEMO_TENANT_ID" src .env.example`

#### Manual Verification:

- Z `LANGSMITH_TRACING=true`: `POST /v1/chat` z nagłówkami tożsamości tworzy w LangSmith bieg `support-agent`, którego metadane mają `tenantId` z nagłówka i `userIdHash` różny od `h_000…0`. Wynik zapisany w `plan.md`.

**Implementation Note**: po zielonych kryteriach automatycznych zrób commit `feat(api): use guard identity in support agent runs` na gałęzi `api-auth`.

---

## Testing Strategy

### Unit Tests:

- `hasRole` i `assertRole` (403 `FORBIDDEN`).
- Guard przez `GET /v1/me`: każda przyczyna 401 daje identyczne body, poprawne nagłówki dają `userIdHash` z `hmacId`, a body nie zawiera `userId`.
- Publiczne `health` i `ready`, 404 dla nieznanej trasy pod guardem.
- `POST /v1/chat` bez klucza nie woła modelu.
- Metadane biegu z `tenantId` i `userIdHash` z nagłówków, izolacja tenanta seed (`t2` nie widzi `T-1001`).

### Integration Tests:

- Brak. Zmiana nie dotyka Postgresa.

### Manual Testing Steps:

1. `npm run build && npm start` z `.env` (`API_KEY` i `REDACTION_HMAC_SECRET` ustawione).
2. `curl -i localhost:3000/v1/me` daje 401 `UNAUTHENTICATED`.
3. `curl -i -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: u1" -H "x-user-roles: support:agent" localhost:3000/v1/me` daje 200 z `userIdHash` i `roles`.
4. `curl -i localhost:3000/v1/health` daje 200 bez nagłówków.
5. `POST /v1/chat` z tymi nagłówkami i pytaniem o `T-1001` zwraca odpowiedź agenta. Z `LANGSMITH_TRACING=true` metadane biegu mają ten sam `userIdHash` co `/v1/me`.

## Migration Notes

- `DEMO_TENANT_ID` zmienia nazwę na `SEED_TENANT_ID`. Lokalne `.env` z `DEMO_TENANT_ID` nadal startuje, bo `loadEnv` pomija nieznane klucze. Własna wartość zostaje jednak zignorowana, aż do zmiany nazwy w `.env`.
- Klienci `POST /v1/chat` (curl, skrypty) muszą wysyłać `authorization`, `x-tenant-id` i `x-user-id`.

## References

- Zadanie 7.2: `docs/plan-implementacji/etap-07-api-nestjs.md:90-124`
- Zadanie 2.1 (`Identity`, `ROLES`, `hasRole`): `docs/plan-implementacji/etap-02-domena-porty-watki.md:3-14`
- Zadanie 10.3 (role na endpointach i w narzędziach, później): `docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md:157-210`
- Roadmapa S-09: `context/foundation/roadmap.md:189-199`
- Wzór kontekstu i metadanych biegu: `src/agents/support/run-config.ts:23-35`, `context/archive/2026-12-05-langsmith-tracing/plan.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Guard i tożsamość na wejściu

#### Automated

- [x] 1.1 Nowe testy z `auth.test.ts`, `assert-role.test.ts` i `identity.test.ts` najpierw nie przechodzą — 1c9b45e
- [x] 1.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — 1c9b45e
- [x] 1.3 Test architektury przechodzi bez zmian reguł — 1c9b45e

#### Manual

- [x] 1.4 `curl` na `/v1/me` bez klucza daje 401, z nagłówkami 200, a `/v1/health` 200

### Phase 2: Tożsamość w biegu agenta

#### Automated

- [x] 2.1 Nowy test metadanych najpierw nie przechodzi — ea428a1
- [x] 2.2 Bramka przechodzi: `npm run typecheck && npm run lint && npm test` — ea428a1
- [x] 2.3 W `src/` nie ma kontekstu demo — ea428a1

#### Manual

- [ ] 2.4 Bieg w LangSmith ma `tenantId` z nagłówka i `userIdHash` różny od `h_000…0`

## Manual verification results

2026-12-05, `npm run build`, `node --env-file=.env dist/api/main.js` (z `EMBEDDING_MODEL=openai:text-embedding-3-small` z linii poleceń, bo lokalne `.env` ma wartość bez prefiksu dostawcy), model `openai:gpt-4.1-mini`.

- 1.4: `GET /v1/me` bez nagłówków → `401 {"error":{"code":"UNAUTHENTICATED","message":"Unauthenticated",...}}`. Z `authorization: Bearer $API_KEY`, `x-tenant-id: t1`, `x-user-id: u1`, `x-user-roles: support:agent` → `200 {"tenantId":"t1","userIdHash":"h_55e26be6a5d1ba4d9aa15c2245b9d98b","roles":["support:agent"]}`. `GET /v1/health` → `200 {"status":"ok"}`.
- Dodatkowo: `POST /v1/chat` bez klucza → 401. Z nagłówkami i `x-tenant-id: t1` agent podaje status T-1001. Z `x-tenant-id: t2` odpowiada, że ticket nie istnieje. Log `request completed` ma `"x-user-id":"[REDACTED]"` (0 wystąpień surowego `u1`), a log `chat reply` ma `tenantId` z nagłówka i `userIdHash` równy temu z `/v1/me`.
- 2.4: niesprawdzone w LangSmith. Lokalne `.env` ma pusty `LANGSMITH_API_KEY`, więc start z `LANGSMITH_TRACING=true` kończy się błędem walidacji. Metadane biegu (`tenantId`, `userIdHash = hmacId(userId)`) pokrywa test `tests/unit/api/chat.test.ts` („passes the x-request-id of the request into the run metadata”).
