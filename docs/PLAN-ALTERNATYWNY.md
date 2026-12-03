# Plan alternatywny: najpierw NestJS, potem agenci krok po kroku

Data: 2026-12-03.

Ten plan jest krótszą drogą obok `docs/PLAN-IMPLEMENTACJI.md`. Główny plan zostaje bez zmian. Szczegóły (interfejsy, ustalenia, pułapki) bierzemy z zadań głównego planu podanych przy każdym kroku.

## Zasady

- **Bez testów** (decyzja z 2026-12-03). Nie piszemy nowych testów i nie uruchamiamy istniejących jako bramki. Każdy krok sprawdzamy ręcznie: `npm run typecheck && npm run lint`, start aplikacji i `curl`.
- **Najpierw działająca aplikacja**, potem kolejne możliwości agenta. Każdy etap kończy się aplikacją, którą da się uruchomić.
- **Wymienny dostawca modelu.** Żaden kod poza `src/models/` nie zna dostawcy. Szczegóły w etapie 2.
- **Granice modułów** obowiązują jak w `CLAUDE.md`: Nest tylko w `src/api/`, a kod LangChain w `src/agents/`, `src/tools/`, `src/graphs/` i `src/retrieval/`. Serwis Nest woła ten kod, sam go nie zawiera.
- **Wersje** jak w Tech Stack głównego planu. API LangChain v1 według tabeli „używaj / nie używaj” w `CLAUDE.md`.
- Jeden etap to jeden commit albo kilka małych commitów w formacie Conventional Commits.

## Etap 1. Prosta aplikacja NestJS

- Pakiety `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` 12.6.0, `nestjs-pino` 5.3.2 i `reflect-metadata`.
- Zmiany w `tsconfig.json`, `biome.json` i skryptach (`build` przez `tsc`, `dev` przez `tsc --watch` + `node --watch-path`): zadanie 7.1 i ustalenia 9–12.
- `src/api/main.ts`, `app.module.ts`, `health/health.controller.ts` z `GET /v1/health`.
- Konfiguracja z istniejącego `loadEnv` (zadanie 0.2), błędy przez `AppExceptionFilter` z istniejącym `AppError` (zadanie 0.3).
- Sprawdzenie: `npm run build && npm start`, `curl localhost:3000/v1/health` → `{"status":"ok"}`.

## Etap 2. Wymienny dostawca modelu

Model wybiera konfiguracja, nie kod. OpenAI to jeden z dostawców, nie założenie.

- **Dostawcy:** `openai`, `anthropic` i `openrouter`. Listę trzyma rejestr `src/models/providers.ts`. Kolejny dostawca (np. Google, Ollama) to jeden wpis w rejestrze plus pakiet.
- **Model czatu:** `MODEL=<dostawca>:<model>`, np. `openai:gpt-4.1-mini`, `anthropic:claude-sonnet-5-5`, `openrouter:anthropic/claude-sonnet-4.5`. `createChatModel` opakowuje `initChatModel` z `langchain` (zadanie 1.1) dla `openai` i `anthropic`. `initChatModel` nie zna OpenRoutera, więc `openrouter` idzie przez `ChatOpenRouter` z `@langchain/openrouter`. Ten sam format mają `SUMMARY_MODEL`, `FALLBACK_MODEL` i `JUDGE_MODEL`. Puste `SUMMARY_MODEL` i `JUDGE_MODEL` przyjmują wartość `MODEL`.
- **Embeddingi:** `EMBEDDING_MODEL=<dostawca>:<model>`. LangChain JS nie ma odpowiednika `initChatModel` dla embeddingów, więc `createEmbeddings` w `src/models/` wybiera klasę po prefiksie i zwraca `EmbeddingsInterface` z `@langchain/core`. `openai` i `openrouter` idą przez `OpenAIEmbeddings`, a OpenRouter dostaje `configuration.baseURL` swojego API zgodnego z OpenAI. Anthropic nie ma embeddingów.
- **Pakiety dostawców** (`@langchain/openai`, `@langchain/anthropic`, `@langchain/openrouter`) instalujemy tylko te, których używamy, z wersją przypiętą dokładnie. Importuje je tylko `src/models/`. Pilnuje tego jedna nowa reguła w istniejącym `ARCHITECTURE_RULES` (dopisana reguła, nie nowy test).
- **Klucze API:** każdy dostawca czyta własną zmienną (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`). `loadEnv` wymaga klucza tylko dla dostawców użytych w `MODEL*` i `EMBEDDING_MODEL`, a nie zawsze `OPENAI_API_KEY` jak dziś. `MODEL` nie ma wartości domyślnej, żeby nie zakładać dostawcy.
- **Kod niezależny od dostawcy:**
  - structured output przez `toolStrategy` (ustalenie 6), nie przez tryb natywny dostawcy;
  - tokeny tylko z `usage_metadata`, który ma każdy dostawca; brak `cache_read` to 0;
  - prompty bez funkcji jednego dostawcy.
- **Wymagania wobec modelu:** obsługa wywołań narzędzi. Model bez niej nie nadaje się na agenta z etapu 4. Do pracy lokalnej bez kosztów: Ollama z modelem, który obsługuje narzędzia.
- **Zmiana dostawcy embeddingów** zmienia wymiar wektora i wymaga ponownej indeksacji (etap 7, nowa wersja indeksu z zadania 11.4).
- Sprawdzenie: aplikacja odpowiada u jednego wybranego dostawcy, a w kodzie poza `src/models/` nie ma nazwy dostawcy. Drugiego dostawcy nie sprawdzamy (decyzja z 2026-12-03); wymienność zapewnia sam format `MODEL`.

## Etap 3. Pierwsza odpowiedź modelu

- `ChatService` i `POST /v1/chat` z body `{ message }`. Model z `createChatModel(env.MODEL, …)`. Odpowiedź w JSON, bez strumienia i bez historii.
- Sprawdzenie: `curl -X POST -d '{"message":"Cześć"}'` → odpowiedź modelu.

## Etap 4. Agent z narzędziem

- `createAgent` z `langchain` i narzędzie `get_ticket` przez `tool()` ze schematem Zod. Tickety w pamięci, kilka rekordów na sztywno (zadania 2.1, 2.2 i 5.2 w uproszczeniu).
- Endpoint z etapu 3 woła agenta zamiast samego modelu.
- Sprawdzenie: „Jaki jest status T-1001?” → odpowiedź z danymi ticketu.

## Etap 5. Strumień SSE

- `POST /v1/conversations/:id/messages` ze strumieniem: tokeny, wywołania narzędzi, `final`, `done` (zadanie 7.4, ustalenie 19).
- Przerwanie biegu przy zamknięciu karty: `res.on("close")` i `signal` (ustalenie 13).
- Sprawdzenie: `curl -N` pokazuje zdarzenia na bieżąco.

## Etap 6. Pamięć rozmowy

- `MemorySaver` i `thread_id` z identyfikatora rozmowy (zadanie 2.3).
- Potem Postgres: `npm run db:up`, migracje i `PostgresSaver` (zadanie 4.1).
- Sprawdzenie: druga wiadomość w tej samej rozmowie pamięta pierwszą, także po restarcie aplikacji.

## Etap 7. RAG z bazy wiedzy

- Ingestion plików Markdown do pgvector (zadania 3.2 i 4.2). Wymiar kolumny wektora z `EMBEDDING_DIMENSIONS`, zgodny z modelem embeddingów.
- Narzędzie `search_knowledge_base` z cytowaniami (zadania 3.1 i 5.2).
- Sprawdzenie: pytanie o treść z bazy wiedzy → odpowiedź z identyfikatorem źródła.

## Etap 8. Zwrot z zatwierdzeniem przez człowieka

- Narzędzie `request_refund` i `humanInTheLoopMiddleware` (zadania 5.1–5.3, ADR 0004 z głównego planu).
- `GET /v1/conversations/:id` pokazuje czekające zatwierdzenie, a `POST .../approvals` wznawia bieg (zadanie 7.5).
- Sprawdzenie: prośba o zwrot powyżej limitu → zdarzenie `approval_required`, po `approve` → zwrot wykonany.

## Etap 9. Graf triage

- Graf `StateSchema` z węzłami `load_ticket`, `classify`, `draft_reply` i `escalate` oraz przerwaniem przy eskalacji (zadanie 6.1).
- `TriageService` i `POST /v1/tickets/:id/triage` (zadanie 7.6).
- Sprawdzenie: ticket o zwrot → eskalacja, zwykłe pytanie → szkic odpowiedzi.

## Etap 10. Obserwowalność i bezpieczeństwo

- LangSmith z `anonymizer` i redakcją (zadanie 1.2).
- Uwierzytelnianie kluczem API i tożsamość (zadanie 7.2), limit żądań (zadanie 10.4), idempotencja (zadanie 7.3).
- Middleware agenta: PII, limity wywołań, ponawianie i model zapasowy w kolejności z zadania 5.3 (ustalenia 1–2). Model zapasowy jest opcjonalny.
- Sprawdzenie: trace w LangSmith bez surowych danych, żądanie bez klucza → `401`.

## Etap 11. Odporność na awarie dostawcy

- Circuit breaker modelu (zadanie 11.10) i opcjonalny model zapasowy.
- Budżety tokenów na bieg i na dzień tenanta (zadanie 11.11), liczone z `usage_metadata`.
- Sprawdzenie: zły klucz → po progu awarii model nie jest wołany, a klient od razu dostaje `UPSTREAM_UNAVAILABLE` (albo odpowiada model zapasowy, jeśli jest).

## Etap 12. Ewaluacje

- Dataset w LangSmith i runner `npm run evals` (zadania 8.1 i 8.2): cytowania, trajektoria narzędzi, zatwierdzenia, ugruntowanie.
- Sprawdzenie: raport z wynikami evali w eksperymentach LangSmith.

## Etap 13. Wersje promptów i indeksu

- Rejestr promptów z wersją w metadanych biegów (zadanie 11.5).
- Wersja indeksu i `GET /v1/ready` (zadanie 11.4). Nowy model embeddingów to nowa wersja indeksu.
- Sprawdzenie: zmiana `EMBEDDING_MODEL` bez ponownej indeksacji → `/v1/ready` zwraca 503.

## Etap 14. Lepszy retrieval

- Podział Markdown po nagłówkach (zadanie 11.7).
- Wyszukiwanie hybrydowe z flagą rolloutu (zadanie 11.6).
- Rerank z fallbackiem za flagą (zadanie 11.9). Reranker też za portem, bez wiązania z jednym dostawcą.
- Sprawdzenie: pytanie z nazwą własną albo kodem błędu znajduje fragment, którego samo wyszukiwanie wektorowe nie znajdowało.

## Etap 15. Bezpieczeństwo treści

- Dokumenty jako dane, canary i ochrona przed wyciekiem promptu (zadanie 11.8).
- Zwrot bez zatwierdzenia tylko na polecenie pracownika (zadanie 11.15, decyzja T3).
- Sprawdzenie: dokument z ukrytym poleceniem nie wywołuje zwrotu.

## Etap 16. Wielu agentów i MCP

- Subagent badawczy jako narzędzie (zadanie 11.13, ADR 0007).
- Serwer MCP z wyszukiwaniem w bazie wiedzy (zadanie 11.14).
- Klient MCP z listą dozwolonych narzędzi i limitem czasu (zadanie 11.15).
- Sprawdzenie: narzędzie z zewnętrznego serwera MCP działa w rozmowie, a zwrot po jego wyniku czeka na zatwierdzenie.

## Etap 17. Metryki, dashboard i feedback

- `/metrics` w Prometheusie z etykietą dostawcy i modelu (zadanie 11.3).
- Zdarzenie `usage` w strumieniu (zadanie 11.12).
- Feedback użytkownika i porównanie wariantów (zadanie 11.16).
- Dashboard w Grafanie, alerty i runbook (zadanie 11.20).
- Sprawdzenie: dashboard pokazuje opóźnienie i koszt modelu.

## Etap 18. Dane i wdrożenie

- Retencja danych i usuwanie rozmów (zadanie 11.17).
- Obraz Dockera (zadanie 10.9) i CI/CD z publikacją obrazu (zadanie 11.21).
- LangGraph Studio (zadanie 9.1) i dokumentacja z `AGENTS.md` (zadania 9.2 i 11.22).
- Sprawdzenie: kontener startuje z samymi zmiennymi środowiskowymi, a zmiana dostawcy nie wymaga przebudowy obrazu.

## Dalej

Pozostałe zadania głównego planu (11.18, 11.19 i 11.23–11.27) bierzemy, gdy będą potrzebne. Testów w tym planie nie ma.
