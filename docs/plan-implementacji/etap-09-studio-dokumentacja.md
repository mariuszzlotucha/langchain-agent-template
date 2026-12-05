# Etap 9. Studio i dokumentacja

## Zadanie 9.1: LangGraph Studio

**Files:**
- Create: `src/studio.ts`
- Modify: `langgraph.json`, `package.json` (`"langgraph:dev": "langgraphjs dev --no-browser"`), `src/composition.ts`

**Interfaces:**
- Consumes: `createCore` z `platformManagedPersistence: true` (5.4).
- Produces:
  - `export const supportAgent` — `ReactAgent` bez checkpointera i store, bo zapewnia je platforma
  - `export const ticketTriage` — graf triage bez checkpointera
  - `langgraph.json`: `{ "node_version": "22", "dependencies": ["."], "graphs": { "support_agent": "./src/studio.ts:supportAgent", "ticket_triage": "./src/studio.ts:ticketTriage" }, "env": ".env" }`

- [ ] **Step 1:** Zaimplementuj `studio.ts` (top-level `await createCore(loadEnv(process.env), { platformManagedPersistence: true })`). Test architektury pilnuje, żeby nie było importu Nest.
- [ ] **Step 2: Weryfikacja ręczna.** `npm run langgraph:dev`, potem `curl -s -X POST localhost:2024/assistants/search -H 'content-type: application/json' -d '{}'`. Oczekiwane: dwa asystenty, `support_agent` i `ticket_triage`. Jeśli CLI wymaga klucza LangSmith, zapisz to w README.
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
