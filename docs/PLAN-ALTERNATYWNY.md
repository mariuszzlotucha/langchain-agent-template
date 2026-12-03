# Plan alternatywny: najpierw NestJS, potem agenci krok po kroku

Data: 2026-12-03.

Ten plan jest krótszą drogą obok `docs/PLAN-IMPLEMENTACJI.md`. Główny plan zostaje bez zmian. Szczegóły (interfejsy, ustalenia, pułapki) bierzemy z zadań głównego planu podanych przy każdym kroku.

## Zasady

- **Bez nowych testów.** Każdy krok sprawdzamy ręcznie: `npm run typecheck && npm run lint`, start aplikacji i `curl`. Istniejące testy (`architecture.test.ts`, `env`, `AppError`) zostają i mają przechodzić.
- **Najpierw działająca aplikacja**, potem kolejne możliwości agenta. Każdy etap kończy się aplikacją, którą da się uruchomić.
- **Granice modułów** obowiązują jak w `CLAUDE.md`: Nest tylko w `src/api/`, a kod LangChain w `src/agents/`, `src/tools/`, `src/graphs/` i `src/retrieval/`. Serwis Nest woła ten kod, sam go nie zawiera.
- **Wersje** jak w Tech Stack głównego planu. API LangChain v1 według tabeli „używaj / nie używaj” w `CLAUDE.md`.
- Jeden etap to jeden commit albo kilka małych commitów w formacie Conventional Commits.

## Etap 1. Prosta aplikacja NestJS

- Pakiety `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` 12.6.0, `nestjs-pino` 5.3.2 i `reflect-metadata`.
- Zmiany w `tsconfig.json`, `biome.json` i skryptach (`build` przez `tsc`, `dev` przez `tsc --watch` + `node --watch-path`): zadanie 7.1 i ustalenia 9–12.
- `src/api/main.ts`, `app.module.ts`, `health/health.controller.ts` z `GET /v1/health`.
- Konfiguracja z istniejącego `loadEnv` (zadanie 0.2), błędy przez `AppExceptionFilter` z istniejącym `AppError` (zadanie 0.3).
- Sprawdzenie: `npm run build && npm start`, `curl localhost:3000/v1/health` → `{"status":"ok"}`.

## Etap 2. Pierwsza odpowiedź modelu

- Fabryka modelu `createChatModel` (zadanie 1.1).
- `ChatService` i `POST /v1/chat` z body `{ message }`. Odpowiedź w JSON, bez strumienia i bez historii.
- Sprawdzenie: `curl -X POST -d '{"message":"Cześć"}'` → odpowiedź modelu.

## Etap 3. Agent z narzędziem

- `createAgent` z `langchain` i narzędzie `get_ticket` przez `tool()` ze schematem Zod. Tickety w pamięci, kilka rekordów na sztywno (zadania 2.1, 2.2 i 5.2 w uproszczeniu).
- Endpoint z etapu 2 woła agenta zamiast samego modelu.
- Sprawdzenie: „Jaki jest status T-1001?” → odpowiedź z danymi ticketu.

## Etap 4. Strumień SSE

- `POST /v1/conversations/:id/messages` ze strumieniem: tokeny, wywołania narzędzi, `final`, `done` (zadanie 7.4, ustalenie 19).
- Przerwanie biegu przy zamknięciu karty: `res.on("close")` i `signal` (ustalenie 13).
- Sprawdzenie: `curl -N` pokazuje zdarzenia na bieżąco.

## Etap 5. Pamięć rozmowy

- `MemorySaver` i `thread_id` z identyfikatora rozmowy (zadanie 2.3).
- Potem Postgres: `npm run db:up`, migracje i `PostgresSaver` (zadanie 4.1).
- Sprawdzenie: druga wiadomość w tej samej rozmowie pamięta pierwszą, także po restarcie aplikacji.

## Etap 6. RAG z bazy wiedzy

- Ingestion plików Markdown do pgvector (zadania 3.2 i 4.2).
- Narzędzie `search_knowledge_base` z cytowaniami (zadania 3.1 i 5.2).
- Sprawdzenie: pytanie o treść z bazy wiedzy → odpowiedź z identyfikatorem źródła.

## Etap 7. Zwrot z zatwierdzeniem przez człowieka

- Narzędzie `request_refund` i `humanInTheLoopMiddleware` (zadania 5.1–5.3, ADR 0004 z głównego planu).
- `GET /v1/conversations/:id` pokazuje czekające zatwierdzenie, a `POST .../approvals` wznawia bieg (zadanie 7.5).
- Sprawdzenie: prośba o zwrot powyżej limitu → zdarzenie `approval_required`, po `approve` → zwrot wykonany.

## Etap 8. Graf triage

- Graf `StateSchema` z węzłami `load_ticket`, `classify`, `draft_reply` i `escalate` oraz przerwaniem przy eskalacji (zadanie 6.1).
- `TriageService` i `POST /v1/tickets/:id/triage` (zadanie 7.6).
- Sprawdzenie: ticket o zwrot → eskalacja, zwykłe pytanie → szkic odpowiedzi.

## Etap 9. Obserwowalność i bezpieczeństwo

- LangSmith z `anonymizer` i redakcją (zadanie 1.2).
- Uwierzytelnianie kluczem API i tożsamość (zadanie 7.2), limit żądań (zadanie 10.4), idempotencja (zadanie 7.3).
- Middleware agenta: PII, limity wywołań, ponawianie i model zapasowy w kolejności z zadania 5.3 (ustalenia 1–2).
- Sprawdzenie: trace w LangSmith bez surowych danych, żądanie bez klucza → `401`.

## Dalej

Kolejne możliwości bierzemy z głównego planu, gdy będą potrzebne: evale (etap 8), metryki i dashboard (11.3, 11.20), wyszukiwanie hybrydowe i rerank (11.6, 11.9), MCP (11.14, 11.15), budżety tokenów (11.11), retencja (11.17). Testy można dopisać na każdym etapie, gdy kod się ustabilizuje.
