# Etap 9. Studio i dokumentacja

## Zadanie 9.1: LangGraph Studio

**Files:**
- Create: `src/studio.ts`, `src/studio/studio-graphs.ts`, `src/studio/close-on-signal.ts`, `tests/unit/studio/studio-graphs.test.ts`, `tests/unit/studio/studio-entry.test.ts`, `tests/unit/studio/close-on-signal.test.ts`
- Modify: `langgraph.json`, `package.json` (`"langgraph:dev": "langgraphjs dev --no-browser"`), `src/composition.ts`, `src/graphs/ticket-triage/graph.ts`

**Interfaces:**
- Consumes: `createCore` z `platformManagedPersistence: true` (5.4). Rdzeń nie tworzy wtedy checkpointera ani store, bo zapewnia je platforma (ustalenie 104).
- Produces:
  - `createStudioGraphs(core)` w `src/studio/studio-graphs.ts`: oba grafy przygotowane do biegów, które uruchamia serwer dev. Takie biegi nie przechodzą przez `buildSupportRunConfig` ani `buildTriageRunConfig`.
  - `export const supportAgent`: wewnętrzny graf agenta rozmowy (`core.conversationAgent.graph`, z `request_refund` za `humanInTheLoopMiddleware`), bez własnego checkpointera. Nie `ReactAgent`: serwer i tak rozpakowuje go do `agent.graph` (ustalenie 103). Bezstanowy agent `/v1/chat` nie jest grafem Studio.
  - `export const ticketTriage`: graf triage bez własnego checkpointera.
  - `langgraph.json`: `{ "node_version": "22", "dependencies": ["."], "graphs": { "support_agent": "./src/studio.ts:supportAgent", "ticket_triage": "./src/studio.ts:ticketTriage" }, "env": ".env" }`
- Oba grafy:
  - Stałe wartości przez `withConfig`: `recursionLimit` z `env.RECURSION_LIMIT` (ustalenie 106), `callbacks` z `core.tracing.callbacks`, czyli tracer rdzenia z anonimizatorem, oraz `runName`, tagi (`agent:support` albo `graph:triage`, `source:studio`, `prompt:<wersje>`) i metadane wersji jak w API.
  - Przy każdym biegu z `callbacks` znika każdy `langchain_tracer`, który nie jest tracerem rdzenia (ustalenie 107). Dotyczy tablicy i obiektu `CallbackManager`.
  - Przy każdym biegu z `metadata` i `configurable` znikają klucze `METADATA_ID_KEYS`, bo idą do LangSmith bez maskowania (ustalenie 111).
  - `closeCoreOnSignal(core)` w `src/studio/close-on-signal.ts` zamyka rdzeń na `SIGTERM` i `SIGINT`, żeby przy przeładowaniu nie ginęły niewysłane ślady (ustalenie 112).
- Tylko agent:
  - Kontekst domyślny `studioDefaultContext(env)`: `tenantId` z `SEED_TENANT_ID`, `userIdHash` z `hmacId("studio", …)`, nowy `requestId` z prefiksem `studio_` i `roles: []`.
  - Kontekst biegu wygrywa klucz po kluczu. Całość przechodzi `ToolContextSchema.parse`, więc klucze spoza schematu (np. `interruptOn`) odpadają (ustalenie 109).
  - Kontekst jest scalany w nadpisanej metodzie `stream`, bo `withConfig({ context })` przegrywa z `context: {}` z serwera (ustalenie 105).
  - Zwrot wymaga `roles: ["support:agent"]` w kontekście biegu albo asystenta.

- [ ] **Step 1:** Napisz testy `tests/unit/studio/` (najpierw FAIL), potem `studio-graphs.ts` i `studio.ts` (top-level `await createCore(loadEnv(process.env), { platformManagedPersistence: true })`, potem `createStudioGraphs(core)`). Testy wołają `streamEvents` `v2` i `v3` na eksportowanym grafie z `context: {}` i z `MemorySaver` przypisanym do `graph.checkpointer`, tak jak serwer. Test architektury pilnuje, żeby nie było importu Nest.
- [ ] **Step 2: Weryfikacja ręczna.** `npm run langgraph:dev`, potem `curl -s -X POST localhost:2024/assistants/search -H 'content-type: application/json' -d '{}'`. Oczekiwane: dwa asystenty, `support_agent` i `ticket_triage`. Serwer nie wymaga klucza LangSmith (ustalenie 110). Sprawdź w przeglądarce, czy Studio wymaga logowania do LangSmith, i zapisz wynik w README (sekcja 1.5).
- [ ] **Step 3: Commit** — `feat(studio): expose agent and triage graph to LangGraph Studio`

## Zadanie 9.2: Dokumentacja

**Files:** Modify: `README.md`

Zmiany:
- **„Stan”:** szablon działa. Lista komend: `db:up`, `db:setup`, `ingest`, `dev`, `test`, `test:integration`, `evals`, `langgraph:dev`, `time-travel`.
- **Sekcja 1 (drzewo):** stan docelowy z „Mapy plików” tego planu, w tym `src/api/`, `src/composition.ts`, `src/studio.ts`, `tests/api/`, `tests/support/` i `evals/fixtures/`.
- **Sekcja 1.1:** kolejność uruchomienia:
  1. `cp .env.example .env` i uzupełnienie `API_KEY`, `REDACTION_HMAC_SECRET`, `OPENAI_API_KEY`;
  2. `npm ci`;
  3. `npm run db:up && npm run db:setup`;
  4. `npm run ingest -- --dir tests/fixtures/kb --tenant demo`;
  5. `npm run dev`.
- **Sekcja 2:**
  - zasada 6: nowy format `thread_id`;
  - zasada 10: konwencja Nest w `src/api/`;
  - nowa zasada 12: identyfikatory tylko z `ID_SEGMENT`;
  - nowa zasada 13: zatwierdzenia HITL w trybie `per_call`, jedna decyzja na żądanie.
- **Sekcja 3:** wiersz HITL wskazuje `per_call` (ADR 0004).
- **Sekcja 4:** dopisz brak `@nestjs/cli`, `@nestjs/config`, SWC i RecordManagera, z odnośnikami do ADR.
- **Odnośniki** do `docs/plan-implementacji/` i ADR 0002–0004.

- [ ] **Step 1:** Wprowadź zmiany.
- [ ] **Step 2:** `npm run lint` (Biome pomija `*.md`) i ręczne sprawdzenie, że wszystkie ścieżki w README istnieją: `git ls-files` dla każdej ścieżki z drzewa.
- [ ] **Step 3: Commit** — `docs: update README for the implemented template`
