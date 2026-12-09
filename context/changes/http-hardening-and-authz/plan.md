# Nagłówki bezpieczeństwa i macierz autoryzacji tras — plan implementacji

## Overview

Wycinek S-29 (kotwica MS-19) zamyka granicę HTTP z dwóch stron:

- **Autoryzacja.** Każda trasa deklaruje dostęp dekoratorem (`@Public()`, `@AnyIdentity()` albo `@RequireRole(rola)`), a rolę egzekwuje globalny guard. Test-macierz sam wylicza trasy aplikacji i dla każdej sprawdza: brak tożsamości (401), brak roli (403) i cudzy tenant (odpowiedź jak dla zasobu, którego nie ma). Nowa trasa bez deklaracji albo bez fixtury wywala test.
- **Nagłówki.** Każda odpowiedź, także błąd, strumień SSE i `/metrics`, ma nagłówki bezpieczeństwa z `helmet` i `Cache-Control: no-store`. CORS jest jawny: lista originów w `CORS_ALLOWED_ORIGINS`, domyślnie pusta.

## Current State Analysis

- `configureApp` (`src/api/configure-app.ts:9-18`) ustawia prefiks `v1`, middleware metryk, parser JSON 64 KB, wyłącza `x-powered-by` i rejestruje filtr wyjątków. Nie ma nagłówków bezpieczeństwa ani CORS. `OPTIONS /v1/chat` z nagłówkiem `Origin` daje dziś 404 bez `access-control-allow-origin` (próba z planowania).
- `helmet` nie jest zainstalowany. Pakiet `cors` 2.8.6 jest zależnością `@nestjs/platform-express`, a `enableCors(options)` adaptera to `this.use(cors(options))` (`node_modules/@nestjs/platform-express/adapters/express-adapter.js:302-304`), czyli zwykły middleware zależny od kolejności rejestracji.
- Tożsamość: globalny `ApiKeyIdentityGuard` jako `APP_GUARD` (`src/api/app.module.ts:46`). Wyjątek `@Public()` czyta klucz metadanych `IS_PUBLIC` (`src/api/common/auth/public.decorator.ts:4-7`, `api-key-identity.guard.ts:37-41`). Publiczne są `GET /v1/health`, `GET /v1/ready` i `GET /metrics` (ta ostatnia ma własny token `METRICS_TOKEN`, `src/api/metrics/metrics.controller.ts:28-35`).
- Role nie są deklaratywne. `assertRole` (`src/api/common/auth/assert-role.ts`) jest wołane w serwisach: `conversations.service.ts:71,228` (`support:agent`), `approvals.service.ts:161` (`support:agent`), `triage.service.ts:98` (`support:agent`) i `triage.service.ts:119` (`support:lead`). Z kodu trasy nie da się odczytać, jakiej roli wymaga.
- `POST /v1/chat` nie sprawdza żadnej roli (`src/api/chat/chat.service.ts:27`), choć README mówi, że czat jest dla pracowników z rolą `support:agent` (`README.md:428`). `GET /v1/me` też nie sprawdza roli: to diagnostyka.
- Kolejność odmów dziś: 401 (guard globalny) → 429 (`RateLimitGuard`, `TenantBudgetGuard` na trasie) → 400 z pipe'ów parametrów → 403 i reszta w serwisie. Test `tests/unit/api/tenant-budget.test.ts:182-188` i `README.md:235` zapisują „429 przed rolą”.
- Decyzja o zwrocie ma drugą, dynamiczną kontrolę: `canDecide` zależne od typu decyzji i roli `refund:approve` (`approvals.service.ts:176-178`).
- Cudzy tenant: jest jeden `API_KEY`, a klient z kluczem podaje dowolny `x-tenant-id` (model zaufania w `docs/THREAT-MODEL.md:69`). Izolacja wynika z danych: wątek `conv:<tenantId>:<userIdHash>:<conversationId>` i `triage:<tenantId>:<ticketId>` (`src/memory/thread-id.ts:16-27`), `findById(tenantId, ticketId)` (`src/ports/ticket-repository.ts:21-22`). Skutek dla żądania tenanta `t2` po identyfikatory `t1` różni się per trasa: `GET` rozmowy → 404, `POST …/messages` → nowy, pusty wątek `t2`, decyzje → 409 `NO_PENDING_APPROVAL`, triage → wynik jak dla ticketu, którego nie ma. Testy tego są rozproszone (`conversations.test.ts:402-412`, `chat.test.ts:378`, kontrakty adapterów) i nie obejmują każdej trasy.
- 10 tras aplikacji da się wyliczyć na dwa niezależne sposoby (próba z planowania na `startTestApp`): z metadanych Nest (`ModulesContainer` → kontrolery → `PATH_METADATA` i `METHOD_METADATA` z `@nestjs/common/constants.js`) oraz z routera Express 5 (`app.getHttpAdapter().getInstance().router.stack`, warstwy kontrolerów mają pełną ścieżkę, np. `/v1/chat`, i handler o nazwie `<Kontroler>.<metoda>`). Oba zbiory są zgodne. `GET /metrics` ma drugą warstwę GET z middleware nestjs-pino dla ścieżki wyłączonej z prefiksu, więc sama para metoda i ścieżka nie wskazuje jednej warstwy.
- `TestApp` z `tests/support/http-app.ts:15` oddaje tylko `url`, `core` i `close`; test nie ma dostępu do aplikacji Nest.

## Desired End State

- Każda trasa ma dokładnie jedną deklarację dostępu. Trasa bez deklaracji odpowiada 401 bez tożsamości i 500 `INTERNAL` z tożsamością, nigdy 200.
- Kolejność odmów: 401 → 403 → 429 → 400. Użytkownik bez wymaganej roli dostaje 403 także przy wyczerpanym budżecie tenanta, nie zużywa limitu żądań i nie zajmuje klucza idempotencji.
- `POST /v1/chat` wymaga roli `support:agent`.
- `tests/unit/api/authz-matrix.test.ts` przechodzi i obejmuje wszystkie trasy wykryte w aplikacji. Dodanie kontrolera bez dekoratora, trasy bez wiersza w tabeli dostępu testu albo trasy z parametrem bez fixtury cudzego tenanta kończy się czerwonym testem z nazwą trasy. To samo daje zmiana deklaracji dostępu bez zmiany tabeli.
- Każda odpowiedź ma: `content-security-policy: default-src 'none';frame-ancestors 'none'`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, `strict-transport-security: max-age=31536000; includeSubDomains`, `cross-origin-resource-policy: same-origin` i `cache-control: no-store`. Strumień SSE zachowuje własne `cache-control: no-cache, no-transform`, a `/metrics` własny `content-type`.
- Bez `CORS_ALLOWED_ORIGINS` żadna odpowiedź nie ma nagłówków `access-control-*`, a preflight daje 404. Z listą originów dozwolony origin dostaje `access-control-allow-origin` równe swojemu originowi (także na 401 i 429), a origin spoza listy nie dostaje go wcale; żądanie spoza listy dalej podlega zwykłym regułom tożsamości i ról.

Weryfikacja: testy jednostkowe guarda i dekoratorów, test macierzy, testy nagłówków i CORS przez `startTestApp`, testy schematu env, pełna bramka oraz sprawdzenie ręczne `curl -i` na uruchomionej aplikacji.

### Key Discoveries:

- Guardy globalne działają przed guardami kontrolera i trasy, więc `RolesGuard` jako `APP_GUARD` da 403 przed `RateLimitGuard` i `TenantBudgetGuard` bez dotykania tras. Kolejność dwóch `APP_GUARD` między sobą ma wynikać z kolejności w `providers` (`src/api/app.module.ts:46`); plan wymaga testu, który to potwierdza (401, a nie 500, dla trasy bez tożsamości).
- Jeden klucz metadanych dla trzech rodzajów dostępu daje „dokładnie jedną deklarację” z konstrukcji: deklaracja na metodzie wygrywa z deklaracją na klasie (`getAllAndOverride`, wzór w `api-key-identity.guard.ts:37-40`).
- Guard ról działa przed interceptorami, więc odmowa 403 nie zapisuje już wpisu idempotencji. Komentarz w `src/api/common/idempotency/request-hash.ts:26` opisuje stary porządek.
- Middleware `helmet` ustawia nagłówki na obiekcie odpowiedzi, zanim ruszy routing. Dlatego odpowiedź 413 z parsera, 404 z Nest i 401 z guarda dostaną je tylko wtedy, gdy `helmet` jest zarejestrowany przed parserem JSON (`configure-app.ts:15`).
- `SseWriter.open()` ustawia `Cache-Control` przez `setHeader` po middleware (`src/api/common/sse/sse-writer.ts:51`), więc nadpisze domyślne `no-store`. Kontroler metryk ustawia `content-type` tak samo (`metrics.controller.ts:38`).
- Middleware metryk mierzy żądanie od rejestracji do `close` (`src/api/common/metrics/http-metrics.middleware.ts:29-55`). Preflight obsłużony przez `cors` nie dochodzi do routingu, więc dostaje etykietę `unmatched`: zbiór etykiet zostaje ograniczony, o ile middleware metryk stoi przed `cors`.
- `buildStartupSummary` iteruje po kluczach schematu i drukuje listy przez `join(",")` (`src/config/startup-summary.ts:37-39`), więc `CORS_ALLOWED_ORIGINS` trafi do logu startu bez zmian w tym pliku.
- `TEST_IDENTITY` ma rolę `support:agent` (`tests/support/test-identity.ts:14`), więc istniejące testy `/v1/chat` z domyślnym `authHeaders()` przejdą po dodaniu wymogu roli.
- Fixtury do kolumny cudzego tenanta już istnieją w testach jako lokalne funkcje: czekające zatwierdzenie (`proposeRefund`, `tests/unit/api/approvals.test.ts:174`) i czekająca eskalacja (`escalate`, `tests/unit/api/triage.test.ts:72`).
- `helmet` 9.0.0 (wydany 2026-12-08) nie ma zależności, wymaga Node ≥ 22 i ma typy dla NodeNext (`index.d.mts`). Wartości domyślne są takie jak w v8; zmiany w v9 to ostrzejsza walidacja opcji.

## What We're NOT Doing

- Przypinanie klucza API do tenanta. `x-tenant-id` spoza „swojej” listy nie dostaje 403: klucz jest jeden i ufa klientowi (decyzja z planowania). Macierz gwarantuje izolację danych, nie odmowę.
- Wymiana guarda tożsamości na JWT albo wiele kluczy API.
- Kolumna „inny użytkownik tego samego tenanta” w macierzy. Rozmowy mają ten przypadek w `conversations.test.ts:402-412`; tickety są wspólne dla tenanta z założenia.
- Odmowa 403 po stronie serwera dla żądania z `Origin` spoza listy. CORS działa standardowo: brak nagłówków, blokuje przeglądarka (decyzja z planowania).
- Wartości `CORS_ALLOWED_ORIGINS` dla środowiska docelowego. To część T5; domyślnie lista jest pusta i API jest tylko dla serwerów.
- Wymóg `https` dla originów w produkcji, wzorce originów (wildcard, regex) i CORS z ciasteczkami (`credentials`).
- Sprawdzanie deklaracji dostępu przy starcie aplikacji. Trasa bez deklaracji jest odrzucana w ruchu (500) i łapana przez test (decyzja z planowania).
- Macierz na Postgresie. Izolację tenantów w adapterach `pg-*` sprawdzają testy kontraktowe w `tests/integration/`.
- Zabezpieczenia serwera LangGraph Studio (`langgraphjs dev`). Zostaje znaną luką z `docs/THREAT-MODEL.md:71`.
- SAST i skan sekretów (S-30) oraz mapa OWASP LLM Top 10 (S-31).

## Implementation Approach

Najpierw rola przechodzi z serwisów do deklaracji na trasie i globalnego guarda, bo macierz ma czytać wymaganą rolę z metadanych. Potem powstaje wykrywanie tras w `tests/support/` i sam test macierzy. Nagłówki i CORS są niezależne od autoryzacji i idą trzecie; ich testy korzystają z tej samej listy wykrytych tras. Dokumentacja i sprawdzenie ręczne zamykają zmianę.

Każda faza kończy się zieloną bramką `npm run typecheck && npm run lint && npm test && npm run test:integration` i własnym commitem na gałęzi `http-hardening-and-authz`. Testy powstają przed kodem i najpierw mają być czerwone (`docs/plan-implementacji/zasady.md`).

## Critical Implementation Details

### Kolejność middleware w `configureApp`

Wymagana kolejność: middleware metryk → nagłówki bezpieczeństwa → CORS → parser JSON. Metryki muszą stać pierwsze, żeby zmierzyć także preflight. Nagłówki i CORS muszą stać przed parserem, żeby 413 i 400 z parsera też je miały. CORS rejestruje się tylko przy niepustej liście originów.

### Opcje `helmet` 9.0.0

Sprawdzone w przeglądzie planu na źródle paczki 9.0.0: `contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }` i `xFrameOptions: { action: "deny" }`; `Referrer-Policy`, HSTS, CORP i `nosniff` mają wymagane wartości domyślnie. `helmet` łączy dyrektywy CSP samym średnikiem, bez spacji. Import domyślny: `import helmet from "helmet"`. Po instalacji implementujący potwierdza to na `node_modules/helmet/index.d.mts`; kontraktem są nagłówki w odpowiedzi.

### Kolumna cudzego tenanta nie może przechodzić „na pusto”

Porównanie „`t2` po zasób `t1`” z „`t2` po zasób, którego nie ma” przejdzie też wtedy, gdy fixtura w ogóle nie utworzyła zasobu `t1`. Dlatego każda fixtura kończy się sprawdzeniem, że właściciel (`t1`) nadal widzi swój zasób w niezmienionym stanie po żądaniach `t2`.

## Phase 1: Deklaratywny dostęp i guard ról

### Overview

Każda trasa dostaje deklarację dostępu, a rolę egzekwuje globalny `RolesGuard`. `assertRole` znika. `POST /v1/chat` zaczyna wymagać `support:agent`. Kolejność odmów zmienia się na 401 → 403 → 429 → 400.

### Changes Required:

#### 1. Deklaracja dostępu

**File**: `src/api/common/auth/access.decorator.ts` (nowy; zastępuje `public.decorator.ts`)

**Intent**: Jedno miejsce na trzy dekoratory dostępu i na funkcję, która odczytuje deklarację trasy. Z tej samej funkcji korzystają oba guardy i test macierzy, więc nie ma dwóch definicji „co trasa deklaruje”.

**Contract**:
- `type RouteAccess = { kind: "public" } | { kind: "identity" } | { kind: "role"; role: Role }`, gdzie `Role` to unia wartości `ROLES` z `src/domain/identity.ts`.
- Dekoratory `Public()`, `AnyIdentity()` i `RequireRole(role: Role)` zapisują `RouteAccess` pod jednym kluczem metadanych; działają na klasie i na metodzie.
- `routeAccess(handler, controller): RouteAccess | undefined`: deklaracja metody wygrywa z deklaracją klasy; `undefined`, gdy nie ma żadnej.
- `IS_PUBLIC` i plik `public.decorator.ts` znikają; importy `Public` w `health.controller.ts`, `metrics.controller.ts`, `tests/unit/api/auth.test.ts` i `tests/unit/api/exception-filter.test.ts` wskazują nowy plik.

#### 2. Guard ról

**File**: `src/api/common/auth/roles.guard.ts` (nowy), `src/api/app.module.ts`, `src/api/common/auth/api-key-identity.guard.ts`

**Intent**: Globalny guard, który po ustaleniu tożsamości sprawdza deklarację trasy. Zamknięty domyślnie: brak deklaracji to błąd okablowania, nie dostęp.

**Contract**:
- `RolesGuard implements CanActivate`: `public` → przepuszcza; `identity` → przepuszcza; `role` → `AppError("FORBIDDEN", "Forbidden")`, gdy `hasRole(request.identity, role)` jest fałszem; brak deklaracji → `AppError("INTERNAL", …)` (500, log `error` z filtra). Brak `request.identity` na trasie niepublicznej to zwykły `Error` okablowania, jak w `rate-limit.guard.ts:22-25`.
- `AppModule.forRoot` rejestruje dwa `APP_GUARD` w kolejności: `ApiKeyIdentityGuard`, potem `RolesGuard`.
- `ApiKeyIdentityGuard` rozpoznaje trasę publiczną przez `routeAccess(...)?.kind === "public"`. Trasa bez deklaracji dalej wymaga klucza i nagłówków tożsamości.

#### 3. Deklaracje na kontrolerach

**File**: `src/api/chat/chat.controller.ts`, `src/api/conversations/conversations.controller.ts`, `src/api/tickets/triage.controller.ts`, `src/api/me/me.controller.ts`

**Intent**: Zapisać przy trasie to, co dziś sprawdza serwis, i domknąć lukę w `/v1/chat`.

**Contract**:

| Trasa | Deklaracja |
|---|---|
| `GET /v1/health`, `GET /v1/ready`, `GET /metrics` | `@Public()` (bez zmian) |
| `GET /v1/me` | `@AnyIdentity()` |
| `POST /v1/chat` | `@RequireRole(ROLES.supportAgent)` (nowy wymóg) |
| `POST /v1/conversations/:conversationId/messages`, `GET /v1/conversations/:conversationId`, `POST /v1/conversations/:conversationId/approvals/:interruptId` | `@RequireRole(ROLES.supportAgent)` |
| `POST /v1/tickets/:ticketId/triage` | `@RequireRole(ROLES.supportAgent)` |
| `POST /v1/tickets/:ticketId/triage/resume` | `@RequireRole(ROLES.supportLead)` |

#### 4. Usunięcie `assertRole`

**File**: `src/api/conversations/conversations.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/tickets/triage.service.ts`, `src/api/common/auth/assert-role.ts` (usunąć), `tests/unit/api/assert-role.test.ts` (usunąć)

**Intent**: Rola jest zapisana raz, przy trasie. Serwisy nie powtarzają kontroli, żeby dwie definicje nie mogły się rozjechać.

**Contract**: znikają cztery wywołania `assertRole` i ich importy. `canDecide` w `approvals.service.ts:176-178` zostaje bez zmian. Komentarze, które opisują stary porządek albo guard jako jedyny, dostają nowy opis: `src/api/app.module.ts:45`, `src/api/common/auth/current-identity.decorator.ts:7`, `approvals.service.ts:124-125,144`, `conversations.service.ts:46-47,55`, `src/api/common/budget/tenant-budget.guard.ts:17-21`, `src/api/common/rate-limit/rate-limit.guard.ts:8-15`, `src/api/common/idempotency/request-hash.ts:26`.

#### 5. Testy fazy

**File**: `tests/unit/api/roles-guard.test.ts` (nowy), `tests/unit/api/chat.test.ts`, `tests/unit/api/tenant-budget.test.ts`, `tests/unit/api/rate-limit.test.ts`, `tests/unit/api/triage.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/api/idempotency.test.ts`

**Intent**: Przypiąć zachowanie guarda na kontrolerach testowych i nową kolejność odmów na prawdziwych trasach.

**Contract**:
- `roles-guard.test.ts` (kontrolery testowe przez `startTestApp({ controllers })`): trasa bez deklaracji → 401 bez tożsamości i 500 `INTERNAL` z tożsamością; `@AnyIdentity()` przepuszcza tożsamość bez ról; `@RequireRole` daje 403 `FORBIDDEN` z innymi rolami i 200 z wymaganą; deklaracja metody wygrywa z deklaracją klasy w obie strony; żądanie bez tożsamości na trasie z rolą daje 401, nie 403 ani 500 (kolejność guardów globalnych).
- `chat.test.ts`: `POST /v1/chat` bez `support:agent` → 403, licznik wywołań modelu bez zmian.
- `tenant-budget.test.ts:182`: przy wyczerpanym budżecie użytkownik bez roli dostaje 403, a użytkownik z rolą i złym body dostaje 429.
- `rate-limit.test.ts`: odmowy 403 nie zużywają limitu (przy `RATE_LIMIT_PER_MINUTE=1` żądanie z rolą po kilku żądaniach bez roli tego samego użytkownika przechodzi).
- `conversations.test.ts`: żądanie bez roli z niepoprawnym `conversationId` dostaje 403, nie 400.
- `idempotency.test.ts`: `IdempotentEchoController` (`:18`) dostaje `@AnyIdentity()`; bez deklaracji odpowiadałby 500. `@Public()` nie pasuje, bo interceptor wymaga tożsamości. Pozostałe dwa kontrolery testowe (`auth.test.ts:130`, `exception-filter.test.ts:17`) mają już `@Public()`.
- `triage.test.ts`: `…/triage/resume` bez `support:lead` z kluczem idempotencji daje 403, a to samo żądanie z tym samym kluczem i rolą `support:lead` przechodzi (klucz nie został zajęty).

### Success Criteria:

#### Automated Verification:

- Testy guarda i dekoratorów przechodzą: `npx vitest run tests/unit/api/roles-guard.test.ts`
- Testy kolejności odmów i roli czatu przechodzą: `npx vitest run tests/unit/api/chat.test.ts tests/unit/api/tenant-budget.test.ts tests/unit/api/rate-limit.test.ts tests/unit/api/triage.test.ts tests/unit/api/conversations.test.ts tests/unit/api/approvals.test.ts`
- W `src/` i `tests/` nie ma `assertRole`, `assert-role`, `IS_PUBLIC` ani `public.decorator`: `grep -rnE "assertRole|assert-role|IS_PUBLIC|public\.decorator" src tests` nic nie zwraca
- Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

**Implementation Note**: Po zielonej bramce commit fazy na gałęzi `http-hardening-and-authz`. Bloki faz mają zwykłe punkty; pola wyboru są tylko w `## Progress`.

---

## Phase 2: Macierz autoryzacji tras

### Overview

Test, który sam wylicza trasy aplikacji i dla każdej sprawdza deklarację, 401, 403 i izolację cudzego tenanta. Ręcznie utrzymywane są tylko dwie rzeczy, a każda ma kontrolę kompletności: tabela dostępu tras i fixtury cudzego tenanta.

### Changes Required:

#### 1. Wykrywanie tras

**File**: `tests/support/routes.ts` (nowy), `tests/support/http-app.ts`

**Intent**: Dać testom listę tras taką, jaką naprawdę serwuje aplikacja, razem z deklaracją dostępu z kodu. Dwa źródła pilnują się nawzajem, żeby trasa zarejestrowana poza kontrolerem nie ominęła macierzy.

**Contract**:
- `type DiscoveredRoute = { method: string; path: string; params: string[]; access: RouteAccess | undefined }`; `path` to ścieżka serwowana, np. `/v1/conversations/:conversationId`.
- `discoverRoutes(app: NestExpressApplication): DiscoveredRoute[]`: metoda i deklaracja z metadanych kontrolerów (`ModulesContainer`, `PATH_METADATA`, `METHOD_METADATA`, `routeAccess`), ścieżka serwowana z warstw routera Express, których handler ma nazwę `<Kontroler>.<metoda>`. Nest nadaje ją handlerom kontrolerów (`node_modules/@nestjs/core/router/router-explorer.js:170-173`); warstwy middleware, np. druga warstwa `GET /metrics` z nestjs-pino, mają inną nazwę i są pomijane. Parowanie idzie po tej nazwie: każda trasa z metadanych musi mieć dokładnie jedną taką warstwę i odwrotnie; rozbieżność rzuca błąd z listą niesparowanych tras.
- `TestApp` dostaje pole `routes: DiscoveredRoute[]`, wyliczane w `startTestApp` po `app.listen`.

#### 2. Reguły macierzy jako funkcje

**File**: `tests/support/authz-matrix.ts` (nowy)

**Intent**: Oddzielić reguły od danych, żeby dało się je sprawdzić na aplikacji z celowo wadliwym kontrolerem. Bez tego nie wiadomo, czy macierz w ogóle umie wykryć lukę.

**Contract**: funkcje, które dla listy tras zwracają listę uchybień z nazwą trasy (`"METHOD /path"`):
- trasy bez deklaracji dostępu;
- trasy, których deklaracja różni się od wiersza w podanej tabeli dostępu, trasy bez wiersza i wiersze bez trasy;
- trasy z parametrem ścieżki bez fixtury cudzego tenanta i fixtury bez trasy;
- parametry ścieżki bez wartości przykładowej.

Do tego normalizacja odpowiedzi do porównań: usuwa `requestId` i zamienia wartości parametrów z URL na znaczniki z nazwą parametru.

#### 3. Test macierzy

**File**: `tests/unit/api/authz-matrix.test.ts` (nowy)

**Intent**: Jedno miejsce, które dowodzi wyniku z roadmapy dla każdej trasy naraz.

**Contract** (aplikacja przez `startTestApp` z `fakeModel()` i ustawionym `METRICS_TOKEN`; komunikat każdej porażki nazywa metodę i ścieżkę):
- **Deklaracja**: każda wykryta trasa ma deklarację dostępu.
- **Tabela dostępu**: test ma tabelę `"METHOD /path" → public | identity | rola`, równą tabeli z Phase 1 (10 wierszy). Deklaracje wykrytych tras muszą się z nią zgadzać w obie strony: trasa bez wiersza, wiersz bez trasy i inna deklaracja niż w wierszu to porażka. Oczekiwany dostęp w pozostałych kolumnach pochodzi z tej tabeli, nie z metadanych, więc zmiana roli w kodzie bez zmiany tabeli daje czerwony test. `GET /metrics` bez tokenu scrapera daje 401.
- **Brak tożsamości**: każda trasa niepubliczna daje 401 `UNAUTHENTICATED` z tym samym body dla czterech wariantów: bez nagłówków, zły klucz, poprawny klucz bez `x-tenant-id`, poprawny klucz bez `x-user-id`.
- **Brak roli**: każda trasa z `role` daje 403 `FORBIDDEN` dla tożsamości bez ról oraz dla tożsamości ze wszystkimi rolami z `ROLES` poza wymaganą. Po całej kolumnie licznik wywołań modelu jest równy zeru.
- **Cudzy tenant**: dla każdej trasy z parametrem fixtura tworzy zasób tenanta `t1` (rozmowa ze stanem, czekające zatwierdzenie, ticket z seeda, czekająca eskalacja). Odpowiedź dla `t2` z identyfikatorami `t1` jest po normalizacji równa odpowiedzi dla `t2` z identyfikatorami, których nikt nie ma (status i body). Potem `t1` nadal widzi swój zasób w niezmienionym stanie: rozmowa ma tę samą historię i to samo czekające zatwierdzenie, a czekająca eskalacja wraca z tym samym `interruptId` bez wywołania modelu. Dla `POST …/messages` model przy żądaniu `t2` dostaje tylko wiadomość `t2`.
- **Reguły na wadliwej aplikacji**: aplikacja z dodatkowymi kontrolerami testowymi (trasa bez deklaracji, trasa bez wiersza w tabeli, trasa z inną rolą niż w tabeli, trasa z parametrem bez fixtury, parametr bez wartości przykładowej) daje po jednym uchybieniu z nazwą właściwej trasy.
- **Ustawienia i fixtury**: aplikacja macierzy ma `RATE_LIMIT_PER_MINUTE=100` (wzór: `tests/unit/api/conversations.test.ts:63-64`), bo domyślne 20 to jeden licznik na 5 tras i minutę zegara. Każda trasa ma własne identyfikatory zasobu: `POST …/messages` od `t2` tworzy wątek `t2` pod tym samym `conversationId`, więc wspólne id zmieniłoby wynik `GET` i decyzji. Czekająca eskalacja powstaje na `T-1003` (`T-1002` jest zamknięty i daje `skipped`). Strumienie w kolumnie cudzego tenanta mają zdarzenia `usage`, `final`, `done` i żadnego `error`, bo `error` niesie `requestId` w tekście strumienia; model dostaje tę samą odpowiedź w kolejce dla każdego z porównywanych żądań.

Fixtury czekającego zatwierdzenia i eskalacji przenoszą układ odpowiedzi modelu z `proposeRefund` (`tests/unit/api/approvals.test.ts:174`) i `escalate` (`tests/unit/api/triage.test.ts:72`). Jeśli wymaga to wspólnego kodu, trafia on do `tests/support/`, a oba istniejące testy zaczynają z niego korzystać.

### Success Criteria:

#### Automated Verification:

- Test macierzy przechodzi i obejmuje 10 tras: `npx vitest run tests/unit/api/authz-matrix.test.ts`
- Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

**Implementation Note**: Po zielonej bramce commit fazy na gałęzi `http-hardening-and-authz`.

---

## Phase 3: Nagłówki bezpieczeństwa i CORS

### Overview

`helmet` i `Cache-Control: no-store` na każdej odpowiedzi oraz CORS sterowany listą originów z env. Testy sprawdzają nagłówki na każdej wykrytej trasie i na odpowiedziach, które nie przechodzą przez kontroler.

### Changes Required:

#### 1. Zależność

**File**: `package.json`, `package-lock.json`

**Intent**: Dodać `helmet` jako zależność produkcyjną, przypiętą dokładnie jak reszta stosu.

**Contract**: `"helmet": "9.0.0"` w `dependencies`, bez `^` i `~`. Instalacja przez `npm install --save-exact helmet@9.0.0`; żadna inna wersja w `package.json` się nie zmienia.

#### 2. Zmienna `CORS_ALLOWED_ORIGINS`

**File**: `src/config/env.ts`, `.env.example`

**Intent**: Jawna lista originów, którym przeglądarka może pozwolić czytać odpowiedzi API. Pusta lista znaczy „API tylko dla serwerów”.

**Contract**:
- `CORS_ALLOWED_ORIGINS`: lista rozdzielana przecinkami, w `Env` jako `string[]`, domyślnie `[]`. Elementy są przycinane, powtórzenia odrzucane.
- Każdy element ma schemat `http:` albo `https:` i jest równy swojemu `new URL(element).origin` (bez ścieżki, końcowego ukośnika, zapytania i danych logowania). `*` i `null` są błędem konfiguracji.
- Komunikat błędu opisuje wymagany format i nie powtarza wartości wejściowej (wzór: `csvEnum`, `src/config/env.ts:29-45`).
- `.env.example` dostaje zmienną z komentarzem i przykładem `https://app.example.com,http://localhost:5173`, pustą.

#### 3. Nagłówki bezpieczeństwa

**File**: `src/api/common/security/security-headers.ts` (nowy)

**Intent**: Jedna funkcja, która daje middleware nagłówków dla API bez HTML, żeby `configureApp` i aplikacja testowa miały to samo.

**Contract**: eksport zwracający middleware Express, po którym każda odpowiedź ma wartości z sekcji Desired End State: CSP `default-src 'none';frame-ancestors 'none'` (bez domyślnych dyrektyw `helmet`), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS `max-age=31536000; includeSubDomains`, `Cross-Origin-Resource-Policy: same-origin`, `X-Content-Type-Options: nosniff` oraz `Cache-Control: no-store` jako wartość domyślna, którą handler może nadpisać. Pozostałe nagłówki domyślne `helmet` zostają włączone.

#### 4. Rejestracja w aplikacji

**File**: `src/api/configure-app.ts`

**Intent**: Włączyć nagłówki i CORS dla każdej odpowiedzi w kolejności z sekcji Critical Implementation Details.

**Contract**:
- Kolejność: `httpMetricsMiddleware` → nagłówki bezpieczeństwa → CORS → `useBodyParser`.
- CORS tylko przy niepustym `core.env.CORS_ALLOWED_ORIGINS`: `origin` równe liście, metody `GET` i `POST`, dozwolone nagłówki żądania `authorization`, `content-type`, `x-tenant-id`, `x-user-id`, `x-user-roles`, `idempotency-key`, `x-request-id`, nagłówki widoczne dla skryptu `x-request-id` i `retry-after`, bez `credentials`, `maxAge` 600 s.
- `app.disable("x-powered-by")` zostaje.

#### 5. Testy fazy

**File**: `tests/unit/api/security-headers.test.ts` (nowy), `tests/unit/api/cors.test.ts` (nowy), `tests/unit/config/env.test.ts`

**Intent**: Dowieść, że nagłówki są na każdej odpowiedzi i że nie psują SSE ani `/metrics`, oraz przypiąć zachowanie CORS dla trzech przypadków: brak listy, origin z listy, origin spoza listy.

**Contract**:
- `security-headers.test.ts`: komplet nagłówków z Desired End State i brak `x-powered-by` na odpowiedzi każdej trasy z `app.routes` (żądanie bez tożsamości: 200 dla publicznych, 401 dla reszty) oraz na: 200 JSON (`GET /v1/me`), 404 nieznanej trasy, 413 za dużego body, 400 niepoprawnego JSON, 429 limitu. Aplikacja tego testu ma `RATE_LIMIT_PER_MINUTE=100`, a przypadek 429 własną aplikację z limitem 1. Strumień SSE ma komplet nagłówków, `content-type: text/event-stream; charset=utf-8` i `cache-control: no-cache, no-transform`, a zdarzenia dochodzą do `done`. `GET /metrics` z tokenem ma komplet nagłówków i `content-type` Prometheusa.
- `cors.test.ts` bez listy: odpowiedź na żądanie z `Origin` nie ma żadnego nagłówka `access-control-*`; preflight `OPTIONS /v1/chat` daje 404.
- `cors.test.ts` z listą `https://app.example,http://localhost:5173`: origin z listy dostaje `access-control-allow-origin` równe swojemu originowi, `vary` z `Origin` i `access-control-expose-headers` z `x-request-id` i `retry-after`, bez `access-control-allow-credentials`; to samo na 401, 429 (aplikacja z limitem 1) i na strumieniu SSE. Preflight z `access-control-request-headers` równym pełnej liście dozwolonych nagłówków daje 204 bez klucza API. Origin spoza listy nie dostaje `access-control-allow-origin`, a jego żądanie daje 401 bez klucza i 200 z kluczem. Preflight zapisuje `http_request` z etykietą trasy `unmatched`.
- `env.test.ts`: brak zmiennej i pusty tekst dają `[]`; lista z odstępami i powtórzeniem daje dwa originy; `*`, `null`, origin ze ścieżką, z końcowym ukośnikiem, ze schematem `ftp:` i tekst bez schematu są błędem, a komunikat nie zawiera wartości wejściowej.

### Success Criteria:

#### Automated Verification:

- Testy nagłówków i CORS przechodzą: `npx vitest run tests/unit/api/security-headers.test.ts tests/unit/api/cors.test.ts`
- Testy schematu env przechodzą: `npx vitest run tests/unit/config/env.test.ts`
- `helmet` jest przypięty dokładnie: `grep -n '"helmet": "9.0.0"' package.json` zwraca jedną linię
- Granice modułów bez zmian: `npx vitest run tests/unit/architecture.test.ts`
- Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

**Implementation Note**: Po zielonej bramce commit fazy na gałęzi `http-hardening-and-authz`.

---

## Phase 4: Dokumentacja i sprawdzenie ręczne

### Overview

Dokumenty opisują nowy model dostępu, kolejność odmów, nagłówki i CORS. Sprawdzenie ręczne potwierdza nagłówki i strumień na uruchomionej aplikacji z prawdziwym modelem.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Czytelnik szablonu ma w jednym miejscu zobaczyć, kto może wołać którą trasę i jak dodać nową.

**Contract**:
- Nowa podsekcja w sekcji 1 (po 1.5): tabela dostępu tras z Phase 1, zasada „nowa trasa = dekorator dostępu i wiersz w tabeli dostępu w `tests/unit/api/authz-matrix.test.ts`, a dla trasy z parametrem także fixtura”, lista nagłówków bezpieczeństwa i opis `CORS_ALLOWED_ORIGINS`.
- `README.md:235` („Kolejność odmowy”): 403 przed 429; 429 dalej przed walidacją body.
- Przykład `curl` na `/v1/chat` (`README.md:254-256`) dostaje `-H "x-user-roles: support:agent"`.
- Drzewo plików w sekcji 1: `access.decorator.ts`, `roles.guard.ts`, `common/security/`.

#### 2. Model zagrożeń i decyzje

**File**: `docs/THREAT-MODEL.md`, `docs/TO-BE-DISCUSSED.md`

**Intent**: Zabezpieczenia w modelu zagrożeń mają wskazywać kod i testy, które istnieją po tej zmianie.

**Contract**: wiersz o pracowniku i kliencie API (`docs/THREAT-MODEL.md:29`) przestaje wskazywać `assertRole` i `assert-role.ts`; wiersze „Nieuprawniony zwrot” i „Wyciek rozmowy innego użytkownika” (`docs/THREAT-MODEL.md:43,47`) wskazują `roles.guard.ts` i test macierzy; nowy wiersz o przeglądarce jako kliencie (nagłówki, CORS z listą originów). Luka „Tożsamość od klienta API” zostaje. W T5 lista „Od tej decyzji zależą” dostaje punkt o wartościach `CORS_ALLOWED_ORIGINS`.

#### 3. Dokumenty planu implementacji

**File**: `docs/plan-implementacji/README.md`, `docs/plan-implementacji/mapa-plikow.md`, `docs/plan-implementacji/ustalenia.md`

**Intent**: Zmiana wersji stosu to zmiana planu (`CLAUDE.md`), a ustalenia sprawdzone na kodzie mają zostać dla kolejnych wycinków.

**Contract**:
- Tech Stack (`docs/plan-implementacji/README.md:9`): `helmet` 9.0.0.
- `mapa-plikow.md:39`: `assert-role` zastąpione przez `access.decorator`, `roles.guard`; dopisane `api/common/security/security-headers.ts`.
- `ustalenia.md`, sekcja „Odstępstwa od specyfikacji”: zadanie 7.2 (`assertRole` w serwisach; `etap-07-api-nestjs.md:93,101,307`, `etap-10-uzupelnienia-po-przegladzie.md:172,192`) zastąpione deklaracją na trasie i `RolesGuard`; zadanie 11.11 (`etap-11-uzupelnienia-ogloszenia.md:1051`, budżet „przed sprawdzeniem roli”) zmienione na 403 przed 429. Pliki etapów zostają bez zmian.
- `ustalenia.md`, nowe wiersze od numeru 119: kolejność guardów globalnych wynika z kolejności `providers`; trasy da się wyliczyć z metadanych Nest i z `router.stack` Express 5 (warstwy kontrolerów po nazwie handlera; `GET /metrics` ma drugą warstwę z nestjs-pino); `enableCors` to `app.use(cors(options))`, więc zależy od kolejności; opcje `helmet` 9 użyte w `security-headers.ts` i zapis CSP bez spacji po średniku.

#### 4. Sprawdzenie ręczne

**File**: `context/changes/http-hardening-and-authz/reviews/manual-checks.md` (nowy)

**Intent**: Potwierdzić na zbudowanej aplikacji to, czego test na `fetch` nie pokazuje wprost: prawdziwy strumień z modelu i odpowiedzi widziane przez `curl`.

**Contract**: plik według wzoru `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`, z poleceniami i odpowiedziami dla kroków z sekcji Manual Testing Steps.

### Success Criteria:

#### Automated Verification:

- Dokumenty nie wskazują usuniętych plików: `grep -rnE "assert-role|public\.decorator" README.md docs/THREAT-MODEL.md docs/plan-implementacji/mapa-plikow.md` nic nie zwraca
- Tech Stack wymienia `helmet`: `grep -n "helmet" docs/plan-implementacji/README.md` zwraca linię z `9.0.0`
- Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- `curl -i` na `GET /v1/health`, `GET /v1/me` bez klucza (401) i nieznaną trasę (404) pokazuje komplet nagłówków bezpieczeństwa
- `POST /v1/chat` bez `x-user-roles` daje 403, a z `support:agent` odpowiedź prawdziwego modelu
- Strumień `POST /v1/conversations/c1/messages` z prawdziwym modelem dochodzi do `done` i ma nagłówki bezpieczeństwa oraz `cache-control: no-cache, no-transform`
- `GET /metrics` z tokenem zwraca metryki z nagłówkami bezpieczeństwa
- Z `CORS_ALLOWED_ORIGINS=http://localhost:5173` preflight z tego originu daje 204 z `access-control-allow-origin`, a z `https://evil.example` odpowiedź bez tego nagłówka; bez zmiennej preflight daje 404
- README, `THREAT-MODEL.md` i `ustalenia.md` zgadzają się z kodem po zmianie

**Implementation Note**: Sprawdzenia ręczne wykonuje Claude na gałęzi zmiany po fazach automatycznych, przed `/10x-impl-review` i PR (`context/foundation/lessons.md`).

---

## Testing Strategy

### Unit Tests:

- Guard ról i dekoratory na kontrolerach testowych: brak deklaracji, każdy rodzaj dostępu, deklaracja metody kontra klasy, kolejność 401 przed 403.
- Kolejność odmów na prawdziwych trasach: 403 przed 429 (budżet, limit), 403 przed 400, 403 bez zajęcia klucza idempotencji.
- Macierz: deklaracja zgodna z tabelą dostępu, 401 w czterech wariantach, 403 w dwóch, cudzy tenant z kontrolą stanu właściciela; reguły macierzy sprawdzone na aplikacji z wadliwymi kontrolerami.
- Nagłówki na każdej wykrytej trasie i na 404, 413, 400, 429, SSE i `/metrics`.
- CORS: brak listy, origin z listy, origin spoza listy, preflight, odpowiedzi błędów, etykieta metryki preflightu.
- Schemat env dla `CORS_ALLOWED_ORIGINS`.

Wszystkie testy działają bez sieci i kluczy (`fakeModel()`, `testEnvSource()`), z `PERSISTENCE=memory`.

### Integration Tests:

- Bez nowych testów. `npm run test:integration` zostaje w bramce, bo zmiana dotyka `configureApp` i modułu aplikacji, z których korzysta test na Postgresie `tests/integration/ready.test.ts`.

### Manual Testing Steps:

1. `nvm use`, `npm run build`, start aplikacji z `PERSISTENCE=memory`, jednym dostawcą modelu, ustawionym `METRICS_TOKEN` i bez `CORS_ALLOWED_ORIGINS`.
2. `curl -i localhost:3000/v1/health`, `curl -i localhost:3000/v1/me`, `curl -i localhost:3000/v1/nope`: sprawdź komplet nagłówków na 200, 401 i 404.
3. `POST /v1/chat` z kluczem i tożsamością bez `x-user-roles` (403), potem z `support:agent` (odpowiedź modelu).
4. `curl -iN` na `POST /v1/conversations/c1/messages` z `support:agent`: strumień do `done`, nagłówki bezpieczeństwa, `cache-control: no-cache, no-transform`.
5. `curl -i localhost:3000/metrics` z tokenem: metryki i nagłówki; etykieta `route` metryk HTTP ma wzorce tras albo `unmatched`, nigdy surowy adres.
6. `curl -i -X OPTIONS localhost:3000/v1/chat -H "origin: http://localhost:5173" -H "access-control-request-method: POST"`: 404.
7. Restart z `CORS_ALLOWED_ORIGINS=http://localhost:5173`: ten sam preflight daje 204 z `access-control-allow-origin`; z `origin: https://evil.example` nagłówka nie ma.
8. Porównaj README, `THREAT-MODEL.md` i `ustalenia.md` z kodem; wyniki zapisz w `reviews/manual-checks.md`.

## Performance Considerations

Guard ról czyta metadane trasy przez `Reflector`, tak jak dziś guard tożsamości: bez operacji wejścia i wyjścia. Żądanie bez roli kończy się przed limiterem i licznikiem budżetu, więc przy `PERSISTENCE=postgres` nie robi zapytania do bazy. `helmet` i `cors` ustawiają nagłówki na odpowiedzi; nie buforują strumienia SSE.

## Migration Notes

- **Zmiana łamiąca**: `POST /v1/chat` wymaga `x-user-roles` z `support:agent`. Klient bez tej roli dostaje 403.
- **Zmiana kolejności odmów**: użytkownik bez roli dostaje 403 zamiast 429 przy wyczerpanym limicie albo budżecie, a żądanie bez roli z niepoprawnym parametrem dostaje 403 zamiast 400. Odmowy 403 nie liczą się do limitu żądań.
- **Nowa zmienna**: `CORS_ALLOWED_ORIGINS`, opcjonalna. Wdrożenie bez niej zachowuje się jak dziś (brak CORS).
- **Nowe nagłówki** na każdej odpowiedzi; `Cache-Control: no-store` na odpowiedziach JSON i `/metrics`.
- Bez migracji bazy. Wycofanie to revert commitów zmiany.

## References

- Roadmapa: `context/foundation/roadmap.md` (S-29, kotwica MS-19)
- Zasady zespołu: `context/foundation/lessons.md`
- Guard tożsamości: `src/api/common/auth/api-key-identity.guard.ts:29-77`
- Guardy tras: `src/api/common/rate-limit/rate-limit.guard.ts`, `src/api/common/budget/tenant-budget.guard.ts`
- Konfiguracja aplikacji: `src/api/configure-app.ts:9-18`
- Aplikacja testowa: `tests/support/http-app.ts:23-71`, `tests/support/auth-headers.ts`
- Poprzednie zmiany na tej granicy: `context/archive/2026-12-05-api-auth/plan.md`, `context/archive/2026-12-08-token-budgets/plan.md`
- Model zagrożeń: `docs/THREAT-MODEL.md`; środowisko docelowe: `docs/TO-BE-DISCUSSED.md` (T5)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Deklaratywny dostęp i guard ról

#### Automated

- [x] 1.1 Testy guarda i dekoratorów przechodzą: `npx vitest run tests/unit/api/roles-guard.test.ts` — ff3c7c9
- [x] 1.2 Testy kolejności odmów i roli czatu przechodzą: `npx vitest run tests/unit/api/chat.test.ts tests/unit/api/tenant-budget.test.ts tests/unit/api/rate-limit.test.ts tests/unit/api/triage.test.ts tests/unit/api/conversations.test.ts tests/unit/api/approvals.test.ts` — ff3c7c9
- [x] 1.3 W `src/` i `tests/` nie ma `assertRole`, `assert-role`, `IS_PUBLIC` ani `public.decorator`: `grep -rnE "assertRole|assert-role|IS_PUBLIC|public\.decorator" src tests` nic nie zwraca — ff3c7c9
- [x] 1.4 Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — ff3c7c9

### Phase 2: Macierz autoryzacji tras

#### Automated

- [x] 2.1 Test macierzy przechodzi i obejmuje 10 tras: `npx vitest run tests/unit/api/authz-matrix.test.ts` — b21eb47
- [x] 2.2 Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — b21eb47

### Phase 3: Nagłówki bezpieczeństwa i CORS

#### Automated

- [x] 3.1 Testy nagłówków i CORS przechodzą: `npx vitest run tests/unit/api/security-headers.test.ts tests/unit/api/cors.test.ts` — adc89dc
- [x] 3.2 Testy schematu env przechodzą: `npx vitest run tests/unit/config/env.test.ts` — adc89dc
- [x] 3.3 `helmet` jest przypięty dokładnie: `grep -n '"helmet": "9.0.0"' package.json` zwraca jedną linię — adc89dc
- [x] 3.4 Granice modułów bez zmian: `npx vitest run tests/unit/architecture.test.ts` — adc89dc
- [x] 3.5 Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — adc89dc

### Phase 4: Dokumentacja i sprawdzenie ręczne

#### Automated

- [x] 4.1 Dokumenty nie wskazują usuniętych plików: `grep -rnE "assert-role|public\.decorator" README.md docs/THREAT-MODEL.md docs/plan-implementacji/mapa-plikow.md` nic nie zwraca — 3f58d2d
- [x] 4.2 Tech Stack wymienia `helmet`: `grep -n "helmet" docs/plan-implementacji/README.md` zwraca linię z `9.0.0` — 3f58d2d
- [x] 4.3 Pełna bramka przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 3f58d2d

#### Manual

- [x] 4.4 `curl -i` na `GET /v1/health`, `GET /v1/me` bez klucza (401) i nieznaną trasę (404) pokazuje komplet nagłówków bezpieczeństwa — `reviews/manual-checks.md`
- [x] 4.5 `POST /v1/chat` bez `x-user-roles` daje 403, a z `support:agent` odpowiedź prawdziwego modelu — `reviews/manual-checks.md`
- [x] 4.6 Strumień `POST /v1/conversations/c1/messages` z prawdziwym modelem dochodzi do `done` i ma nagłówki bezpieczeństwa oraz `cache-control: no-cache, no-transform` — `reviews/manual-checks.md`
- [x] 4.7 `GET /metrics` z tokenem zwraca metryki z nagłówkami bezpieczeństwa — `reviews/manual-checks.md`
- [x] 4.8 Z `CORS_ALLOWED_ORIGINS=http://localhost:5173` preflight z tego originu daje 204 z `access-control-allow-origin`, a z `https://evil.example` odpowiedź bez tego nagłówka; bez zmiennej preflight daje 404 — `reviews/manual-checks.md`
- [x] 4.9 README, `THREAT-MODEL.md` i `ustalenia.md` zgadzają się z kodem po zmianie — `reviews/manual-checks.md`
