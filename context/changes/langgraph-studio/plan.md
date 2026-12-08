# Grafy agenta i triage w LangGraph Studio — plan implementacji

## Overview

Zespół uruchamia `npm run langgraph:dev`, otwiera LangGraph Studio i przechodzi krok po kroku bieg agenta rozmowy (`support_agent`) oraz grafu triage (`ticket_triage`). Wejściem jest `src/studio.ts`, które składa rdzeń przez `createCore` bez Nest. Zadanie 9.1 (`docs/plan-implementacji/etap-09-studio-dokumentacja.md:3`), wycinek S-27 roadmapy (MS-18).

## Current State Analysis

- `langgraph.json` istnieje, ale `graphs` jest puste. Skrypt `langgraph:dev` to `langgraphjs dev` (`package.json:31`), bez `--no-browser`. `@langchain/langgraph-cli` 1.9.0 jest w `devDependencies`. `.langgraph_api/` jest już w `.gitignore:4`.
- `src/studio.ts` nie istnieje. `platformManagedPersistence` występuje tylko w dokumentach planu (`etap-05-agent.md:305`, `etap-06-graf-triage.md:37`), w kodzie go nie ma.
- `createCore` (`src/composition.ts:331`) zawsze tworzy checkpointer i store: `MemorySaver` i `InMemoryStore` albo `PostgresSaver` i `PostgresStore` z własną pulą (`src/composition.ts:262-329`). `CorePersistence.checkpointer` i `store` nie przyjmują `null` (`src/composition.ts:106-110`). Poza `src/composition.ts` czytają je tylko testy; API używa wyłącznie `persistence.pool` (`src/api/health/health.controller.ts:31`).
- Rdzeń ma dwa agenty z jednej fabryki (ustalenie 70): `supportAgent` bez checkpointera i bez zwrotów (`POST /v1/chat`) oraz `conversationAgent` z checkpointerem i `request_refund` za `humanInTheLoopMiddleware` (`src/composition.ts:413-427`). Zadanie 9.1 powstało przed tym podziałem i zna jednego agenta.
- `createTicketTriageGraph` wymaga `checkpointer` (`src/graphs/ticket-triage/graph.ts:24,59`). Graf nie ma `contextSchema`; wejście to `tenantId` i `ticketId` (`src/graphs/ticket-triage/state.ts:36`).
- Agent ma `contextSchema: ToolContextSchema` (`src/agents/support/support.agent.ts:77`), który wymaga `tenantId`, `userIdHash` i `requestId` (`src/tools/tool-context.ts:6-19`). Narzędzia parsują kontekst same (`src/tools/get-ticket.tool.ts:14`, `src/tools/request-refund.tool.ts:83`).
- W API każdy bieg dostaje `callbacks` z `core.tracing.callbacks` (tracer z anonimizatorem), `recursionLimit` z `env.RECURSION_LIMIT` (domyślnie 80), `runName`, `tags` i `metadata` z wersjami (`src/agents/support/run-config.ts:39`, `src/graphs/ticket-triage/run-config.ts:28`). Bez tracera rdzenia `LANGSMITH_TRACING=true` sprawia, że LangChain dokłada tracer domyślny, bez anonimizacji (`src/agents/support/run-config.ts:10-13`).
- README mówi, że `langgraph.json` ma pustą listę `graphs` (`README.md:33`, `README.md:191`). Zasada 12 README: kontekst bez `roles`, np. ze Studio, nie ma uprawnień (`README.md:356`).

## Desired End State

- `createCore(env, { platformManagedPersistence: true })` buduje rdzeń bez checkpointera i bez store. `conversationAgent` (z `request_refund`) i `triageGraph` nie mają własnego checkpointera. Pula Postgresa, porty, tickety i indeks wektorowy działają jak dotąd, według `env.PERSISTENCE`.
- `src/studio.ts` eksportuje `supportAgent` (agent rozmowy) i `ticketTriage`. `langgraph.json` ma `graphs: { "support_agent": "./src/studio.ts:supportAgent", "ticket_triage": "./src/studio.ts:ticketTriage" }`.
- Bieg `support_agent` ze Studio bez kontekstu działa: dostaje kontekst deweloperski z `tenantId = SEED_TENANT_ID`, stałym `userIdHash`, świeżym `requestId` i `roles: []`. Kontekst podany w biegu wygrywa klucz po kluczu, a klucze spoza `ToolContextSchema` są odrzucane. Zwrot bez roli `support:agent` kończy się `REFUND_REJECTED reason=FORBIDDEN`.
- Każdy bieg obu grafów ze Studio idzie przez tracer rdzenia (z anonimizatorem), gdy `LANGSMITH_TRACING=true`, i nie ma żadnego innego `LangChainTracer`. Ma też `recursionLimit = env.RECURSION_LIMIT`, `runName`, tagi i metadane wersji.
- `npm run langgraph:dev` startuje serwer na `localhost:2024` bez otwierania przeglądarki; `POST /assistants/search` zwraca dwa asystenty.
- README opisuje uruchomienie Studio, kontekst domyślny, role, tracing i to, że Studio omija zabezpieczenia API.

Weryfikacja: `npm run typecheck && npm run lint && npm test && npm run test:integration`. Ręcznie: serwer dev, `curl` do `/assistants/search`, bieg każdego grafu, sprawdzenie maskowania śladów.

### Key Discoveries:

- Loader serwera przyjmuje skompilowany graf (obiekt z polem `builder`) i `ReactAgent`, którego rozpakowuje do `agent.graph` (`node_modules/@langchain/langgraph-cli/node_modules/@langchain/langgraph-api/dist/graph/load.utils.mjs:20-47`). Serwer woła więc wewnętrzny graf, z pominięciem `ReactAgent.invoke/stream`. Próba: wewnętrzny graf daje ten sam wynik (`messages`, liczniki middleware, `structuredResponse`) co wywołanie przez agenta.
- Serwer przy każdym biegu po cichu podmienia `checkpointer` i `store` grafu na własne (`.../graph/load.mjs:53-59`). Graf z własnym checkpointerem też by działał, ale import modułu tworzyłby `PostgresSaver` i pulę `PostgresStore` bez potrzeby.
- Serwer zawsze podaje `context` (co najmniej `{}`) i woła `graph.streamEvents` w wersji `v2` albo `v3` (`.../stream.mjs:152-172`, `.../stream.mjs:434-449`). `ensureLangGraphConfig` nadpisuje `context` wartością z biegu, a `callbacks`, `tags`, `metadata` i `configurable` łączy (`node_modules/@langchain/langgraph/dist/pregel/utils/config.js:158-174`). Próba: `graph.withConfig({ context })` nie pomaga, bieg z `context: {}` kończy się `ZodError` na `tenantId`.
- Próba: nadpisanie metody `stream` na instancji grafu obejmuje `invoke`, `streamEvents` `v2` i `v3` (każda ścieżka przechodzi przez `stream` raz). Obiekt z `withConfig` zachowuje `builder`.
- Serwer nie podaje `recursionLimit`, gdy bieg go nie ustawia, więc obowiązuje limit przypięty przez `withConfig` albo domyślne 25 (`.../stream.mjs:155-157`).
- Tracer domyślny LangChain dochodzi tylko wtedy, gdy wśród handlerów nie ma żadnego o nazwie `langchain_tracer` (`node_modules/@langchain/core/dist/callbacks/manager.js:535`). Serwer dokłada własny `LangChainTracer` (z klientem domyślnym, bez anonimizatora) tylko przy `configurable.langsmith_project` (`.../stream.mjs:118-136`).
- `humanInTheLoopMiddleware` nakłada `runtime.context` na własne opcje (`node_modules/langchain/dist/agents/middleware/hitl.js:564-567`), a walidacja kontekstu w grafie zwraca go niesparsowanego (`node_modules/@langchain/langgraph/dist/graph/state.js:761-765`). Próba: kontekst biegu `{ roles: ["support:agent"], interruptOn: { request_refund: false } }` wykonał zwrot 150 zł bez przerwania, z `approvedBy: "human"` w audycie. API tego nie dopuszcza, bo `toolContextFor` parsuje kontekst (`src/tools/tool-context.ts:24-34`).
- Agent zatwierdza zwroty w trybie `per_call` (`src/middleware/stack.ts:69`): wartość wznowienia to `{ type: "approve" }` albo `{ "<interruptId>": { type: "approve" } }`, nie `{ decisions: [...] }` (próba: `ZodError`, przerwanie czeka dalej). `refundNeedsApproval` jest prawdą, gdy kwota przekracza limit albo gdy wiadomość pracownika nie zawiera kwoty w zł i numeru ticketu (`src/agents/support/refund-approval.ts:39-69`); role sprawdza dopiero narzędzie (`src/tools/request-refund.tool.ts:83-84`).
- Studio nie pokaże schematu kontekstu: dla grafów na `StateSchema` serwer zwraca `context_schema` puste (`.../graph/parser/index.mjs:90-94`).
- `langgraphjs dev` nie wymaga klucza LangSmith. Ładuje `.env` bez nadpisywania zmiennych powłoki, wymusza `NODE_ENV=development` i ustawia `PORT` (`node_modules/@langchain/langgraph-cli/dist/cli/dev.mjs:80-92`, `.../langgraph-api/dist/cli/spawn.mjs:42-46`). Pliki `.ts` ładuje przez `tsx`; top-level `await` i importy `.js` wskazujące na `.ts` działają.
- `tests/unit/composition.test.ts:48` rozpoznaje agenta rozmowy po `args[0].checkpointer !== undefined`. Z nową opcją oba agenty nie mają checkpointera.
- Reguła architektury już zabrania `@nestjs/*` poza `src/api` (`tests/support/import-graph.ts`), więc obejmie `src/studio.ts` i `src/studio/` bez zmian.

## What We're NOT Doing

- Bezstanowy agent `/v1/chat` jako osobny graf w Studio. Studio pokazuje tylko agenta rozmowy i triage.
- Domyślna rola `support:agent` w kontekście Studio. Zwrot w Studio wymaga ręcznego podania `roles` w kontekście biegu albo asystenta.
- Test automatyczny, który startuje prawdziwy serwer `langgraphjs dev`. Serwer sprawdzamy ręcznie.
- Schemat kontekstu widoczny w Studio (serwer go nie wyprowadza dla `StateSchema`).
- Wymuszanie `PERSISTENCE=memory` w Studio. Dane domenowe idą według `.env`, bo wyszukiwanie w bazie wiedzy potrzebuje zaindeksowanego pgvector.
- Uwierzytelnianie, limit żądań, lease wątku, idempotencja i TTL zatwierdzeń w Studio. To zabezpieczenia API; Studio jest narzędziem deweloperskim na `localhost`.
- Wdrożenie na LangGraph Platform (`langgraphjs build`, `up`, `deploy`), obraz Dockera (S-26) i pełna przebudowa README (S-28).
- Wyłączanie analityki CLI w skrypcie. README podaje zmienną `LANGGRAPH_CLI_NO_ANALYTICS=1`.
- Zmiana zachowania API: `createCore` bez nowej opcji działa jak dotąd.

## Implementation Approach

Dwie fazy. Pierwsza dodaje do rdzenia opcję `platformManagedPersistence` i sprawdza ją testami kompozycji, bez Studio. Druga dodaje moduł `src/studio/studio-graphs.ts`, który przygotowuje oba grafy do wywołań przez serwer dev (kontekst domyślny, tracer rdzenia, limit rekurencji, etykiety biegu), cienkie wejście `src/studio.ts`, wpisy w `langgraph.json` i dokumentację. Logika jest w funkcji `createStudioGraphs(core)`, żeby test mógł ją wywołać na rdzeniu z `fakeModel()`; `src/studio.ts` tylko czyta env i eksportuje wynik.

## Critical Implementation Details

**Kontekst domyślny wymaga nadpisania `stream`, nie `withConfig`.** `withConfig({ context })` przegrywa z `context: {}` z serwera. Kontekst trzeba scalić w opcjach wywołania, zanim trafią do `Pregel`. Nadpisanie metody `stream` na instancji (po `withConfig`, bo `withConfig` zwraca nową instancję) obejmuje `invoke` oraz `streamEvents` `v2` i `v3`. Nie nadpisuj `_validateContext`: gdy bieg nie ma `context`, ta metoda dostaje `configurable`. Po nadpisaniu `stream` nie wołaj już `withConfig` na tym grafie: `withConfig` tworzy nową instancję bez nadpisania (`node_modules/@langchain/langgraph/dist/pregel/index.js:314-322`). Serwer dev tego nie robi.

**Scalony kontekst musi przejść `ToolContextSchema.parse`.** LangGraph nie usuwa nieznanych kluczy kontekstu, a `humanInTheLoopMiddleware` czyta z niego własne opcje. Bez parsowania kontekst biegu z `interruptOn` wyłącza zatwierdzenie zwrotu.

**Serwer woła wewnętrzny graf.** Testy Studio wywołują `graph.streamEvents` na eksportowanym grafie z `context: {}` i z `MemorySaver` przypisanym do `graph.checkpointer`, tak jak robi to serwer. Wywołanie przez `ReactAgent.invoke` nie sprawdza tej ścieżki.

## Faza 1: Rdzeń bez własnej persystencji

### Overview

`createCore` dostaje opcję `platformManagedPersistence`. Z nią rdzeń nie tworzy checkpointera ani store, a agent rozmowy i graf triage nie mają własnego checkpointera. Bez niej nic się nie zmienia.

### Changes Required:

#### 1. Opcja i typy rdzenia

**File**: `src/composition.ts`

**Intent**: Studio dostaje checkpointer i store od platformy, więc rdzeń nie powinien otwierać własnych. Opcja wyłącza tylko te dwa zasoby; pula, porty, tickety, indeks i retriever zostają według `env.PERSISTENCE`.

**Contract**:
- `CoreOverrides.platformManagedPersistence?: boolean`.
- `CorePersistence.checkpointer: BaseCheckpointSaver | null` i `store: BaseStore | null`; oba `null` tylko z opcją.
- Z opcją `createPersistence` nie woła `createPostgresStore`, `start()`, `createPostgresCheckpointer` ani nie tworzy `MemorySaver` i `InMemoryStore`. `owned.store` jest `null`, więc `close()` kończy tylko pulę.
- `conversationAgent` powstaje z `refund`, bez `checkpointer`. `triageGraph` powstaje bez `checkpointer`.
- Opcja razem z `overrides.checkpointer` albo `overrides.store` to błąd konfiguracji: `createCore` rzuca `Error`, zanim otworzy pulę.
- Komentarze JSDoc `Core`, `CorePersistence` i `CoreOverrides` opisują nową opcję.

#### 2. Graf triage z opcjonalnym checkpointerem

**File**: `src/graphs/ticket-triage/graph.ts`

**Intent**: Graf musi dać się skompilować bez checkpointera, gdy zapewnia go platforma.

**Contract**: `TicketTriageGraphDeps.checkpointer?: BaseCheckpointSaver | undefined`. `compile` dostaje `checkpointer` tylko wtedy, gdy jest podany. Typ `TriageGraph` bez zmian.

#### 3. Komentarz przy zwrotach agenta

**File**: `src/agents/support/support.agent.ts`

**Intent**: Komentarz `SupportAgentDeps.refund` mówi dziś „tylko z checkpointerem”. Po zmianie checkpointer może dać platforma.

**Contract**: sam komentarz JSDoc pola `refund`; kod bez zmian.

#### 4. Testy

**File**: `tests/unit/composition.test.ts`

**Intent**: Sprawdzić opcję w obu trybach persystencji i brak regresji bez niej.

**Contract**:
- Atrapa `createSupportAgent` rozpoznaje agenta rozmowy po `args[0].refund !== undefined` zamiast po checkpointerze.
- `PERSISTENCE=memory` z opcją: `persistence.checkpointer` i `store` są `null`; `conversationAgent.graph.checkpointer` i `triageGraph.checkpointer` nie są ustawione; agent rozmowy ma narzędzie `request_refund`; `supportAgent` go nie ma.
- `PERSISTENCE=postgres` z opcją (atrapy puli i store): w `events` nie ma `store.start`; `persistence.pool` nie jest `null`; `close()` daje `pool.end` bez `store.stop`.
- Opcja z nadpisaniem `checkpointer` albo `store`: `createCore` odrzuca, `events` puste.
- Istniejące przypadki bez opcji przechodzą bez zmian asercji.

### Success Criteria:

#### Automated Verification:

- Testy jednostkowe przechodzą, w tym nowe przypadki `platformManagedPersistence`: `npm test`
- Typy przechodzą: `npm run typecheck`
- Lint przechodzi: `npm run lint`
- Testy integracyjne przechodzą bez zmian: `npm run test:integration`

---

## Faza 2: Wejście Studio i dokumentacja

### Overview

Powstaje `src/studio/studio-graphs.ts` z funkcją `createStudioGraphs(core)` i wejście `src/studio.ts`. `langgraph.json` dostaje dwa grafy, skrypt `langgraph:dev` flagę `--no-browser`. Dokumentacja opisuje Studio i nowe ustalenia.

### Changes Required:

#### 1. Grafy przygotowane dla serwera dev

**File**: `src/studio/studio-graphs.ts` (nowy)

**Intent**: Biegi w Studio uruchamia platforma, więc nie przechodzą przez `buildSupportRunConfig` ani `buildTriageRunConfig`. Ten moduł daje im to samo, co API: tracer z anonimizatorem, limit rekurencji i etykiety biegu, a agentowi kontekst, bez którego bieg pada.

**Contract**:
- `studioDefaultContext(env): ToolContext` zwraca `tenantId = env.SEED_TENANT_ID`, `userIdHash = hmacId("studio", env.REDACTION_HMAC_SECRET)`, `requestId` nowy przy każdym wywołaniu (zgodny z `REQUEST_ID_PATTERN`, z prefiksem `studio_`) i `roles: []`.
- `createStudioGraphs(core: Core): { supportAgent; ticketTriage }`. `supportAgent` to `core.conversationAgent.graph`, `ticketTriage` to `core.triageGraph`, oba przygotowane jak niżej. Zwracane wartości są skompilowanymi grafami z polem `builder`.
- Oba grafy, stałe wartości przez `withConfig`: `recursionLimit = core.env.RECURSION_LIMIT`, `callbacks = core.tracing.callbacks`, `runName` (`support-agent`, `ticket-triage`), tagi `agent:support` albo `graph:triage`, `source:studio` i `prompt:<wersje>`, metadane `model`, `promptVersion`, `indexVersion` z `supportRunVersions(env)` i `triageRunVersions(env)`. Wartość z biegu wygrywa tam, gdzie LangGraph ją nadpisuje (`recursionLimit`).
- Oba grafy, przy każdym biegu: z tablicy `callbacks` biegu znika każdy handler o nazwie `langchain_tracer`, którego nie ma w `core.tracing.callbacks`. Pozostałe handlery zostają. Serwer dev podaje tablicę; inny kształt przechodzi bez zmian.
- Tylko agent, przy każdym biegu: `context = ToolContextSchema.parse({ ...studioDefaultContext(env), ...context biegu })`. Parsowanie usuwa klucze spoza schematu, więc kontekst biegu nie zmienia opcji middleware (np. `interruptOn`). Kontekst niezgodny ze schematem kończy bieg błędem walidacji. Metadane biegu dostają `requestId`, `tenantId` i `userIdHash` ze scalonego kontekstu, a tagi `tenant:<tenantId>`.
- Mechanizm: `withConfig`, potem nadpisanie `stream` na zwróconej instancji (patrz „Critical Implementation Details”):

```ts
const bound = graph.withConfig(staticConfig);
const stream = bound.stream.bind(bound);
bound.stream = (input, options) => stream(input, perRun(options));
```

- Fragment pokazuje kolejność, nie typy: `perRun(options: Options): Options` daje TS2322 (typ zwracany `stream` zależy od `streamMode`), a Biome zabrania `any`. Sprawdzone warianty bez `any`: `perRun<T extends RunOptions | undefined>(options: T): T` z rzutowaniem wyniku na `T` albo pomocnik, który przypisuje funkcję rzutowaną na `G["stream"]`.
- Etykiety mają te same wartości co `buildSupportRunConfig` i `buildTriageRunConfig`; pilnuje tego test (zmiana 4).

- Moduł nie importuje `@nestjs/*` ani niczego z `src/api/`.

#### 2. Wejście dla `langgraph.json`

**File**: `src/studio.ts` (nowy)

**Intent**: Jedyny plik, który wskazuje `langgraph.json`. Składa rdzeń z env procesu i eksportuje oba grafy.

**Contract**: top-level `await createCore(loadEnv(process.env), { platformManagedPersistence: true })`, potem `createStudioGraphs(core)`. Eksporty nazwane `supportAgent` i `ticketTriage`. Bez innej logiki.

#### 3. Konfiguracja CLI

**File**: `langgraph.json`, `package.json`

**Intent**: Serwer dev ma widzieć oba grafy i nie otwierać przeglądarki przy starcie.

**Contract**:
- `langgraph.json`: `"graphs": { "support_agent": "./src/studio.ts:supportAgent", "ticket_triage": "./src/studio.ts:ticketTriage" }`; pozostałe klucze bez zmian.
- `package.json`: `"langgraph:dev": "langgraphjs dev --no-browser"`. Wersje pakietów bez zmian.

#### 4. Testy grafów Studio

**File**: `tests/unit/studio/studio-graphs.test.ts` (nowy)

**Intent**: Sprawdzić kontrakt modułu na ścieżce, której używa serwer: wewnętrzny graf, `context: {}`, checkpointer przypisany z zewnątrz. Rdzeń z `testEnv()`, `fakeModel()` i `platformManagedPersistence: true`.

**Contract** (każdy punkt to osobny przypadek):
- `studioDefaultContext`: przechodzi `ToolContextSchema`, `roles` puste, `tenantId = SEED_TENANT_ID`, `userIdHash = hmacId("studio", secret)`, dwa wywołania dają różne `requestId`.
- Agent, `streamEvents` `v2` z `context: {}`: bieg kończy się bez błędu, a `get_ticket` zwraca ticket `T-1001` tenanta z `SEED_TENANT_ID`.
- To samo dla `streamEvents` `v3` (wynik trzeba najpierw `await`).
- Zwrot z kontekstem domyślnym: wiadomość „Zwróć 50 zł za T-1001” i wywołanie `request_refund` z `amountMinor: 5000` (kwota i ticket w wiadomości, poniżej limitu, więc bez przerwania): narzędzie zwraca `REFUND_REJECTED reason=FORBIDDEN`. Ten sam bieg z `context: { roles: ["support:agent"] }`: `REFUND_EXECUTED`, a ticket nadal pochodzi z tenanta domyślnego (scalanie klucz po kluczu). Rdzeń zostaje przy domyślnych `tickets`: nadpisane repozytorium bez audytu daje `TOOL_ERROR`.
- Kontekst biegu `{ roles: ["support:agent"], interruptOn: { request_refund: false } }` i zwrot ponad limit: bieg staje na przerwaniu, narzędzie się nie wykonuje. Wznowienie `Command({ resume: { type: "approve" } })` wykonuje zwrot.
- Etykiety: `runName`, tagi (bez `source:studio`) i metadane biegu agenta są równe wynikowi `buildSupportRunConfig` dla tego samego kontekstu i wersji. `runName`, tag `graph:triage`, tag `prompt:<wersje>` i metadane wersji triage są równe odpowiednim polom `buildTriageRunConfig`.
- Tracing: rdzeń z nadpisanym `tracing`, którego `callbacks` to handler nagrywający. Bieg bez `callbacks` trafia do tego handlera. Bieg z `callbacks: [obcy]`, gdzie obcy handler ma `name = "langchain_tracer"`: obcy nie dostaje żadnego zdarzenia. Zwykły handler w `callbacks` biegu dostaje zdarzenia. Dla agenta i dla triage.
- Oba grafy: `config.recursionLimit === env.RECURSION_LIMIT`, pole `builder` istnieje, tagi zawierają `source:studio` i `prompt:<wersje>`.
- Triage, `streamEvents` z wejściem `{ tenantId, ticketId }` i modelem z `tests/fakes/schema-routed-model.ts`: bieg dochodzi do `outcome`; bieg z eskalacją staje na przerwaniu i po wznowieniu `Command({ resume })` kończy się `escalated`.

#### 5. Test wejścia i `langgraph.json`

**File**: `tests/unit/studio/studio-entry.test.ts` (nowy)

**Intent**: Złapać rozjazd między `langgraph.json` a eksportami `src/studio.ts` i błąd importu modułu.

**Contract**: test ustawia env przez `vi.stubEnv` z `testEnvSource()` (z `LANGSMITH_TRACING=false`), importuje `src/studio.ts` dynamicznie i sprząta `vi.unstubAllEnvs()`. Asercje: `graphs` w `langgraph.json` ma dokładnie klucze `support_agent` i `ticket_triage`; każda wartość ma postać `./src/studio.ts:<eksport>`, plik istnieje, a eksport jest grafem z polem `builder` i bez własnego checkpointera.

#### 6. README

**File**: `README.md`

**Intent**: README nie może dalej mówić, że `graphs` jest puste, i musi mówić, jak bezpiecznie używać Studio. Pełna przebudowa README to S-28.

**Contract**:
- Wiersz drzewa przy `langgraph.json` (`README.md:33`) i zdanie o `langgraph:dev` (`README.md:191`): grafy `support_agent` i `ticket_triage` z `src/studio.ts`.
- Nowa krótka sekcja „LangGraph Studio”: przy `PERSISTENCE=postgres` baza przygotowana jak dla API (`npm run db:up`, `npm run db:setup`, `npm run db:seed`, `npm run ingest`), `npm run langgraph:dev`, adres `https://smith.langchain.com/studio?baseUrl=http://localhost:2024`, wynik sprawdzenia, czy Studio w przeglądarce wymaga logowania do LangSmith; kontekst domyślny i jak podać `roles`; wejście grafu triage i kształt wartości wznowienia eskalacji; dane domenowe idą do bazy z `.env`; Studio omija uwierzytelnianie, limit żądań, lease, idempotencję i TTL zatwierdzeń, więc tylko `localhost` i nigdy baza produkcyjna; ślady idą przez anonimizator rdzenia; stan serwera w `.langgraph_api/`; `LANGGRAPH_CLI_NO_ANALYTICS=1` wyłącza analitykę CLI.
- Zasada 12 (`README.md:356`): Studio daje kontekst domyślny bez ról.

#### 7. Dokumenty planu implementacji i model zagrożeń

**File**: `docs/plan-implementacji/ustalenia.md`, `docs/plan-implementacji/etap-09-studio-dokumentacja.md`, `docs/plan-implementacji/mapa-plikow.md`, `docs/THREAT-MODEL.md`

**Intent**: Zapisać ustalenia sprawdzone na źródłach i próbach, doprowadzić opis zadania 9.1 do stanu po zmianie i wpisać Studio do modelu zagrożeń.

**Contract**:
- `ustalenia.md`: nowe wiersze od numeru 103, każdy ze źródłem z „Key Discoveries”: rozpakowanie `ReactAgent` do wewnętrznego grafu; cicha podmiana checkpointera i store; `context: {}` z serwera i nadpisanie `stream`; brak `recursionLimit` z serwera; tracer serwera przy `configurable.langsmith_project`; brak schematu kontekstu w Studio; kontekst biegu nakładany na opcje `humanInTheLoopMiddleware` i wartość wznowienia w trybie `per_call`; `NODE_ENV=development` i `PORT` wymuszane przez CLI, brak wymogu klucza LangSmith.
- `etap-09-studio-dokumentacja.md`, zadanie 9.1: `supportAgent` to agent rozmowy, plik `src/studio/studio-graphs.ts`, kontekst domyślny, tracer rdzenia.
- `mapa-plikow.md`: wiersz `studio/studio-graphs.ts` pod `studio.ts`.
- `THREAT-MODEL.md`, sekcja „Ryzyka szczątkowe”: serwer Studio na `localhost:2024` nie ma uwierzytelniania; rolę deklaruje kontekst biegu, zwrot zatwierdza ta sama osoba, TTL zatwierdzeń i audyt decyzji z API nie działają. Ograniczenie: tylko maszyna dewelopera, nigdy baza produkcyjna; rola i limity przepływu zwrotów nadal obowiązują, a kontekst biegu jest parsowany.

### Success Criteria:

#### Automated Verification:

- Testy jednostkowe przechodzą, w tym `tests/unit/studio/`: `npm test`
- Typy przechodzą: `npm run typecheck`
- Lint przechodzi: `npm run lint`
- Testy integracyjne przechodzą: `npm run test:integration`
- Test architektury nie zgłasza importu `@nestjs/*` w `src/studio.ts` ani `src/studio/`: `npm test -- tests/unit/architecture.test.ts`

#### Manual Verification:

- `npm run langgraph:dev` startuje bez otwierania przeglądarki, a `curl -s -X POST localhost:2024/assistants/search -H 'content-type: application/json' -d '{}'` zwraca dwa asystenty z `graph_id` `support_agent` i `ticket_triage`.
- Bieg `support_agent` przez API serwera, z prawdziwym modelem i bez kontekstu, odpowiada na pytanie o ticket `T-1001`; odpowiedź nie zawiera `ZodError`.
- Zwrot w `support_agent`: prośba „Zwróć 50 zł za T-1001” bez ról kończy się `REFUND_REJECTED reason=FORBIDDEN`; z `context: { "roles": ["support:agent"] }` i kwotą ponad limit automatyczny bieg staje na przerwaniu, a po wznowieniu `{ "type": "approve" }` zwrot się wykonuje.
- Bieg `ticket_triage` z `{ "tenantId": "t1", "ticketId": "T-1001" }` kończy się polem `outcome`; bieg z eskalacją staje na przerwaniu i po wznowieniu kończy się `escalated`.
- Z `LANGSMITH_TRACING=true` bieg z adresem e-mail w wiadomości wysyła do LangSmith treść z `[EMAIL]`, bez surowego adresu, także gdy bieg ma `configurable.langsmith_project`.
- Studio w przeglądarce pokazuje oba grafy, a bieg zatrzymany przed węzłem da się kontynuować krok po kroku; README mówi, czy potrzebne jest logowanie do LangSmith.
- README, `ustalenia.md`, zadanie 9.1, mapa plików i model zagrożeń zgadzają się z kodem.
- Bieg `ticket_triage` z `interrupt_before` przez API serwera zatrzymuje się przed wskazanym węzłem, stan wątku pokazuje ten węzeł jako następny, a bieg z `input: null` idzie dalej.

---

## Testing Strategy

### Unit Tests:

- `tests/unit/composition.test.ts`: opcja `platformManagedPersistence` w trybie `memory` i `postgres`, konflikt z nadpisaniem checkpointera i store, brak regresji bez opcji.
- `tests/unit/studio/studio-graphs.test.ts`: kontekst domyślny i scalanie, ścieżki `streamEvents` `v2` i `v3` na wewnętrznym grafie, role i zwrot, tracer rdzenia i usunięcie obcego tracera, limit rekurencji, etykiety, bieg triage z przerwaniem.
- `tests/unit/studio/studio-entry.test.ts`: zgodność `langgraph.json` z eksportami `src/studio.ts`.
- Wszystkie bez sieci i kluczy: `fakeModel()`, `testEnv()`, `testEnvSource()`.

### Integration Tests:

- Bez nowych. Istniejące testy z Postgresem (`tests/integration/core-persistence.test.ts` i pozostałe) muszą przejść: pilnują, że `createCore` bez opcji działa jak dotąd.

### Manual Testing Steps:

1. `nvm use`; przy `PERSISTENCE=postgres` baza przygotowana jak dla API (`npm run db:up`, `npm run db:setup`, `npm run db:seed`, `npm run ingest`); `npm run langgraph:dev`. Serwer zgłasza gotowość na `localhost:2024`, przeglądarka się nie otwiera.
2. `curl -s -X POST localhost:2024/assistants/search -H 'content-type: application/json' -d '{}'`: dwa asystenty.
3. `POST /threads`, potem `POST /threads/<id>/runs/wait` z `{"assistant_id":"support_agent","input":{"messages":[{"role":"user","content":"Jaki jest status T-1001?"}]}}`: odpowiedź o tickecie tenanta `SEED_TENANT_ID`.
4. Nowy wątek, wiadomość „Zwróć 50 zł za T-1001” bez kontekstu: `REFUND_REJECTED reason=FORBIDDEN`. Jeśli model poda inną kwotę albo wiadomość nie ma kwoty i ticketu, bieg najpierw staje na przerwaniu, a FORBIDDEN przychodzi po zatwierdzeniu. Nowy wątek z `"context":{"roles":["support:agent"]}` i kwotą ponad `REFUND_AUTO_APPROVE_LIMIT_MINOR`: stan wątku ma przerwanie; wznowienie `{"command":{"resume":{"type":"approve"}}}` wykonuje zwrot. Ten sam bieg z dodatkowym `"interruptOn":{"request_refund":false}` w kontekście też staje na przerwaniu.
5. `ticket_triage`: bieg z `{"tenantId":"t1","ticketId":"T-1001"}`; przy przerwaniu wznowienie wartością z `interruptId`, `assignee` i `decidedBy`.
6. Krok po kroku przez API: `POST /threads/<id>/runs/wait` dla `ticket_triage` z `"interrupt_before":["classify"]`; `GET /threads/<id>/state` ma `next: ["classify"]`; kolejny bieg z `"input":null` przechodzi dalej.
7. Tracing: serwer z `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY` i `LANGSMITH_ENDPOINT` ustawionymi w powłoce na lokalny odbiornik HTTP, który zapisuje treść żądań (zmienne powłoki wygrywają z `.env`). Odbiornik odpowiada na `GET /info` i `POST /runs/multipart`; nie ogłasza kompresji, więc treść przychodzi jako zwykły `multipart/form-data`. Prawdziwy projekt LangSmith dostaje treść skompresowaną, tam wynik sprawdza się w interfejsie. Bieg z `jan.kowalski@example.com` w wiadomości, potem drugi z `"config":{"configurable":{"langsmith_project":"x"}}`. W zapisanych treściach jest `[EMAIL]`, nie ma surowego adresu.
8. Studio w przeglądarce: `https://smith.langchain.com/studio?baseUrl=http://localhost:2024`, oba grafy, bieg z przerwaniem przed węzłem. Jeśli wymaga logowania, którego nie mam, proszę użytkownika o ten jeden krok.
9. Wyniki z poleceniami i odpowiedziami trafiają do `context/changes/langgraph-studio/reviews/manual-checks.md`.

## Performance Considerations

Proces Studio trzyma jedną pulę Postgresa rdzenia (przy `PERSISTENCE=postgres`), bez puli `PostgresStore`. `tsx watch` restartuje proces przy zmianie źródeł, więc `createCore` uruchamia się ponownie; pula starego procesu znika razem z nim. Opakowanie `stream` dodaje jedno scalenie obiektu na bieg.

## Migration Notes

Brak migracji danych. `createCore` bez nowej opcji działa jak dotąd, więc API, skrypty i evale nie wymagają zmian. Serwer dev zapisuje asystentów i wątki w `.langgraph_api/` (poza repozytorium dzięki `.gitignore`); identyfikatory grafów `support_agent` i `ticket_triage` są stałe.

## References

- Zadanie 9.1: `docs/plan-implementacji/etap-09-studio-dokumentacja.md:3`
- Wycinek roadmapy S-27: `context/foundation/roadmap.md:138`
- ADR 0002 (kompozycja rdzenia poza Nest): `docs/adr/0002-kompozycja-rdzenia-poza-nest.md`
- Konfiguracja biegów w API (wzór etykiet): `src/agents/support/run-config.ts:39`, `src/graphs/ticket-triage/run-config.ts:28`
- Testy kompozycji z atrapami Postgresa (wzór): `tests/unit/composition.test.ts:30-80`
- Wzór zapisu sprawdzeń ręcznych: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Rdzeń bez własnej persystencji

#### Automated

- [x] 1.1 Testy jednostkowe przechodzą, w tym nowe przypadki `platformManagedPersistence`: `npm test` — 2fd6edf
- [x] 1.2 Typy przechodzą: `npm run typecheck` — 2fd6edf
- [x] 1.3 Lint przechodzi: `npm run lint` — 2fd6edf
- [x] 1.4 Testy integracyjne przechodzą bez zmian: `npm run test:integration` — 2fd6edf

### Phase 2: Wejście Studio i dokumentacja

#### Automated

- [x] 2.1 Testy jednostkowe przechodzą, w tym `tests/unit/studio/`: `npm test` — 6b4e139
- [x] 2.2 Typy przechodzą: `npm run typecheck` — 6b4e139
- [x] 2.3 Lint przechodzi: `npm run lint` — 6b4e139
- [x] 2.4 Testy integracyjne przechodzą: `npm run test:integration` — 6b4e139
- [x] 2.5 Test architektury nie zgłasza importu `@nestjs/*` w `src/studio.ts` ani `src/studio/`: `npm test -- tests/unit/architecture.test.ts` — 6b4e139

#### Manual

- [x] 2.6 `npm run langgraph:dev` startuje bez otwierania przeglądarki, a `/assistants/search` zwraca dwa asystenty z `graph_id` `support_agent` i `ticket_triage` — wyniki: `reviews/manual-checks.md`
- [x] 2.7 Bieg `support_agent` przez API serwera, z prawdziwym modelem i bez kontekstu, odpowiada na pytanie o ticket `T-1001` — wyniki: `reviews/manual-checks.md`
- [x] 2.8 Zwrot w `support_agent`: prośba „Zwróć 50 zł za T-1001” bez ról kończy się `REFUND_REJECTED reason=FORBIDDEN`; z rolą i kwotą ponad limit przerwanie, a po wznowieniu `{ "type": "approve" }` wykonany zwrot — wyniki: `reviews/manual-checks.md`
- [x] 2.9 Bieg `ticket_triage` kończy się polem `outcome`; eskalacja staje na przerwaniu i po wznowieniu kończy się `escalated` — wyniki: `reviews/manual-checks.md`
- [x] 2.10 Z `LANGSMITH_TRACING=true` ślad biegu ma `[EMAIL]` zamiast surowego adresu, także z `configurable.langsmith_project` — wyniki: `reviews/manual-checks.md`
- [ ] 2.11 Studio w przeglądarce pokazuje oba grafy i pozwala przejść bieg krok po kroku; README mówi, czy potrzebne jest logowanie do LangSmith
- [x] 2.12 README, `ustalenia.md`, zadanie 9.1, mapa plików i model zagrożeń zgadzają się z kodem — wyniki: `reviews/manual-checks.md`
- [x] 2.13 Bieg `ticket_triage` z `interrupt_before` przez API serwera zatrzymuje się przed węzłem, stan wątku pokazuje go jako następny, a bieg z `input: null` idzie dalej — wyniki: `reviews/manual-checks.md`
