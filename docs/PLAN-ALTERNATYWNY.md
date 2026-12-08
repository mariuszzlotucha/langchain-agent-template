# Plan alternatywny: najpierw NestJS, potem agenci krok po kroku

Data: 2026-12-03. Zmiany 2026-12-05: testy automatyczne (etap 2b i zasada „Testy”) oraz ochrony przesunięte według ocen z `docs/oceny/`.

Ten plan jest krótszą drogą obok `docs/plan-implementacji/`. Główny plan zostaje bez zmian. Szczegóły (interfejsy, ustalenia, pułapki, testy) bierzemy z zadań głównego planu podanych przy każdym kroku.

## Zasady

- **Testy automatyczne** (decyzja z 2026-12-05, zastępuje „bez testów” z 2026-12-03). Każdy etap ma testy w Vitest: kroki „napisz test” i „najpierw FAIL” z zadań głównego planu obowiązują. Bramka etapu: `npm run typecheck && npm run lint && npm test`, od etapu 6 także `npm run test:integration`. Testy jednostkowe działają bez sieci i kluczy (`fakeModel()`, `testEnv()`). Start aplikacji i `curl` zostają jako sprawdzenie ręczne.
- **Najpierw działająca aplikacja**, potem kolejne możliwości agenta. Każdy etap kończy się aplikacją, którą da się uruchomić.
- **Ochrona w tym samym etapie co ryzyko.** Możliwość ze skutkiem (zwrot pieniędzy, odczyt rozmowy, treść z zewnątrz w kontekście) wchodzi razem ze swoimi zabezpieczeniami, a nie kilka etapów później. Przesunięcia z 2026-12-05 to wnioski, na które wskazały co najmniej dwie oceny w `docs/oceny/`.
- **Wymienny dostawca modelu.** Żaden kod poza `src/models/` nie zna dostawcy. Szczegóły w etapie 2.
- **Granice modułów** obowiązują jak w `CLAUDE.md`: Nest tylko w `src/api/`, a kod LangChain w `src/agents/`, `src/tools/`, `src/graphs/` i `src/retrieval/`. Serwis Nest woła ten kod, sam go nie zawiera.
- **Wersje** jak w Tech Stack głównego planu. API LangChain v1 według tabeli „używaj / nie używaj” w `CLAUDE.md`.
- **Zależności zadań.** Zadanie wzięte z głównego planu ciągnie zadania, z których korzysta (sekcja „Consumes”). Gdy zależności nie ma we wcześniejszym etapie, dopisujemy ją do tego samego etapu, w uproszczeniu.
- Jeden etap to jeden commit albo kilka małych commitów w formacie Conventional Commits.

## Etap 1. Prosta aplikacja NestJS

Status: zrobione (F-01, 2026-12-03), bez testów do etapu 2b.

- Pakiety `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` 12.6.0, `nestjs-pino` 5.3.2 i `reflect-metadata`.
- Zmiany w `tsconfig.json`, `biome.json` i skryptach (`build` przez `tsc`, `dev` przez `tsc --watch` + `node --watch-path`): zadanie 7.1 i ustalenia 9–12.
- `src/api/main.ts`, `app.module.ts`, `health/health.controller.ts` z `GET /v1/health`.
- Konfiguracja z istniejącego `loadEnv` (zadanie 0.2), błędy przez `AppExceptionFilter` z istniejącym `AppError` (zadanie 0.3).
- Sprawdzenie: `npm run build && npm start`, `curl localhost:3000/v1/health` → `{"status":"ok"}`.

## Etap 2. Wymienny dostawca modelu

Status: zrobione (F-02, 2026-12-03), bez testów do etapu 2b.

Model wybiera konfiguracja, nie kod. OpenAI to jeden z dostawców, nie założenie.

- **Dostawcy:** `openai`, `anthropic` i `openrouter`. Listę trzyma rejestr `src/models/providers.ts`. Kolejny dostawca (np. Google, Ollama) to jeden wpis w rejestrze plus pakiet.
- **Model czatu:** `MODEL=<dostawca>:<model>`, np. `openai:gpt-4.1-mini`, `anthropic:claude-sonnet-5-5`, `openrouter:anthropic/claude-sonnet-4.5`. `createChatModel` opakowuje `initChatModel` z `langchain` (zadanie 1.1) dla `openai` i `anthropic`. `initChatModel` nie zna OpenRoutera, więc `openrouter` idzie przez `ChatOpenRouter` z `@langchain/openrouter`. Ten sam format mają `SUMMARY_MODEL`, `FALLBACK_MODEL` i `JUDGE_MODEL`. Puste `SUMMARY_MODEL` i `JUDGE_MODEL` przyjmują wartość `MODEL`.
- **Embeddingi:** `EMBEDDING_MODEL=<dostawca>:<model>`. LangChain JS nie ma odpowiednika `initChatModel` dla embeddingów, więc `createEmbeddings` w `src/models/` wybiera klasę po prefiksie i zwraca `EmbeddingsInterface` z `@langchain/core`. `openai` i `openrouter` idą przez `OpenAIEmbeddings`, a OpenRouter dostaje `configuration.baseURL` swojego API zgodnego z OpenAI. Anthropic nie ma embeddingów.
- **Pakiety dostawców** (`@langchain/openai`, `@langchain/anthropic`, `@langchain/openrouter`) instalujemy tylko te, których używamy, z wersją przypiętą dokładnie. Importuje je tylko `src/models/`. Pilnuje tego jedna nowa reguła w istniejącym `ARCHITECTURE_RULES`.
- **Klucze API:** każdy dostawca czyta własną zmienną (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`). `loadEnv` wymaga klucza tylko dla dostawców użytych w `MODEL*` i `EMBEDDING_MODEL`, a nie zawsze `OPENAI_API_KEY` jak dziś. `MODEL` nie ma wartości domyślnej, żeby nie zakładać dostawcy.
- **Kod niezależny od dostawcy:**
  - structured output przez `toolStrategy` (ustalenie 6), nie przez tryb natywny dostawcy;
  - tokeny tylko z `usage_metadata`, który ma każdy dostawca; brak `cache_read` to 0;
  - prompty bez funkcji jednego dostawcy.
- **Wymagania wobec modelu:** obsługa wywołań narzędzi. Model bez niej nie nadaje się na agenta z etapu 4. Do pracy lokalnej bez kosztów: Ollama z modelem, który obsługuje narzędzia.
- **Zmiana dostawcy embeddingów** zmienia wymiar wektora i wymaga ponownej indeksacji (etap 7, nowa wersja indeksu z zadania 11.4).
- Sprawdzenie: aplikacja odpowiada u jednego wybranego dostawcy, a w kodzie poza `src/models/` nie ma nazwy dostawcy. Drugiego dostawcy nie sprawdzamy ręcznie (decyzja z 2026-12-03); wymienność sprawdzają testy z etapu 2b.

## Etap 2b. Testy automatyczne dla etapów 1 i 2

Etapy 1 i 2 powstały bez testów. Ten etap dopisuje je, zanim dojdzie pierwsze wywołanie modelu. Kodu produkcyjnego nie zmienia, poza wydzieleniem funkcji, której test potrzebuje (np. redakcji klucza z `scripts/model-check.ts`).

- **Plan testów:** `/10x-test-plan` zapisuje `context/foundation/test-plan.md`, a `/10x-configure-hook` podpina bramkę jako hook.
- **API (etap 1):** aplikacja z `configureApp` na losowym porcie i `fetch`, bez nowych pakietów. Przypadki z ręcznego sprawdzenia F-01:
  - `GET /v1/health` → `200 {"status":"ok"}`, `GET /v1/ready` → `200 {"status":"ready"}`;
  - nieznana ścieżka → `404` z `{ error: { code: "NOT_FOUND", message, requestId } }`, a `requestId` równa się nagłówkowi `x-request-id`;
  - przychodzący `x-request-id` wraca w odpowiedzi;
  - body powyżej limitu → `413 PAYLOAD_TOO_LARGE`; zły JSON → `400 VALIDATION_FAILED`;
  - `AppExceptionFilter` mapuje każdy kod `AppError` na status, a nieznany błąd na `500` bez szczegółów; `ZodValidationPipe` zwraca `VALIDATION_FAILED`.
- **Modele (etap 2):**
  - `parseModelSpec`: poprawny spec, brak prefiksu, nieznany dostawca;
  - `createChatModel`: `openai` i `anthropic` przez `initChatModel`, `openrouter` przez `ChatOpenRouter`, `timeoutMs` i `maxRetries` przekazane do klasy; bez wywołań sieci;
  - `createEmbeddings`: `openai`, `openrouter` z `configuration.baseURL`, `anthropic` odrzucony z czytelnym błędem;
  - `loadEnv`: klucz wymagany tylko dla dostawców z `MODEL*` i `EMBEDDING_MODEL` (np. `MODEL=openrouter:…` bez `OPENAI_API_KEY` przechodzi); `MODEL` bez wartości domyślnej;
  - `model:check`: redakcja ukrywa także zamaskowany ogon klucza (`sk-fake-**********E123`, poprawka z `swappable-model-provider-verification`).
- **Granice:** reguła „pakiety dostawców tylko w `src/models/`” w `tests/unit/architecture.test.ts` ma przypadek, który ją łamie.
- Sprawdzenie: `npm run typecheck && npm run lint && npm test` zielone. Celowe zepsucie (np. inny status w `health.controller.ts`, usunięcie wpisu z rejestru dostawców) daje czerwony test; po cofnięciu znowu zielony. CI (`.github/workflows/ci.yml`) już uruchamia `npm test`.

## Etap 3. Pierwsza odpowiedź modelu

- `ChatService` i `POST /v1/chat` z body `{ message }`. Model z `createChatModel(env.MODEL, …)`. Odpowiedź w JSON, bez strumienia i bez historii.
- LangSmith z `anonymizer` i redakcją (zadanie 1.2), przeniesione z etapu 10. Bieg ma w metadanych `requestId` (zadanie 10.7), więc trace łączy się z logiem żądania.
- Każda rola modelu (`MODEL`, `SUMMARY_MODEL`, `FALLBACK_MODEL`, `JUDGE_MODEL`) ma `maxTokens` i `timeout`. OpenRouter też dostaje timeout (ustalenie 53). Przykłady w `.env.example` używają datowanych snapshotów modeli zamiast aliasów.
- Koszt biegu w dolarach w logu: `estimateCostUsd` i tabela cen z zadania 11.3, bez Prometheusa. Brak `usage_metadata` jest liczony, a nie traktowany jak 0.
- Testy: `ChatService` z `fakeModel()`, endpoint przez `fetch`, `estimateCostUsd` (przypadki z 11.3).
- Sprawdzenie: `curl -X POST -d '{"message":"Cześć"}'` → odpowiedź modelu; trace w LangSmith bez surowych danych i z `requestId`.

## Etap 4. Agent z narzędziem

- `createAgent` z `langchain` i narzędzie `get_ticket` przez `tool()` ze schematem Zod. Tickety w pamięci, kilka rekordów na sztywno (zadania 2.1, 2.2 i 5.2 w uproszczeniu).
- Endpoint z etapu 3 woła agenta zamiast samego modelu.
- Limity od pierwszego narzędzia: jawny `recursionLimit: env.RECURSION_LIMIT`, limity wywołań modelu i narzędzi z zadania 5.3 oraz zerowanie liczników w `beforeAgent` i `exitBehavior: "error"` (zadanie 11.1, przeniesione z „pominiętych”). Bez 11.1 licznik zostaje w checkpoincie i blokuje kolejny bieg (ustalenia 30–31).
- Odpowiedź końcowa przez `SupportAnswerSchema` i `finalizeSupportAnswer` z zadania 5.4 (w uproszczeniu). Korzysta z nich etap 5 (zadanie 7.4).
- Testy: agent z `fakeModel()` woła `get_ticket` i kończy `support_answer`; po przekroczeniu limitu następny bieg w tej samej rozmowie działa (11.1).
- Sprawdzenie: „Jaki jest status T-1001?” → odpowiedź z danymi ticketu.

## Etap 5. Strumień SSE

- Uwierzytelnianie kluczem API i tożsamość (zadanie 7.2), przeniesione z etapu 10: pierwszy endpoint rozmowy nie działa bez tożsamości, a `thread_id` zawiera `userIdHash` (zadanie 2.3).
- Lease wątku (zadanie 4.3): port `ThreadLease` i adapter w pamięci w `src/adapters/`. Wymaga go zadanie 7.4; druga wiadomość w trakcie biegu dostaje `409 THREAD_BUSY`.
- `POST /v1/conversations/:id/messages` ze strumieniem: tokeny, wywołania narzędzi, `final`, `done` (zadanie 7.4, ustalenie 19).
- Przerwanie biegu przy zamknięciu karty: `res.on("close")` i `signal` (ustalenie 13).
- Testy: z zadań 7.2 i 7.4 (brak klucza → `401`, dwa równoległe żądania do jednej rozmowy → jedno `409`, kolejność zdarzeń strumienia).
- Sprawdzenie: `curl -N` pokazuje zdarzenia na bieżąco; żądanie bez klucza → `401`.

## Etap 6. Pamięć rozmowy

- `MemorySaver` i `thread_id` z identyfikatora rozmowy (zadanie 2.3).
- Potem Postgres: `npm run db:up`, migracje i `PostgresSaver` (zadanie 4.1).
- Lease i magazyn idempotencji w Postgresie (zadanie 4.3: `pg-thread-lease`, `pg-idempotency-store`).
- `statement_timeout` w puli Postgresa razem z pierwszą bazą (część zadania 11.27).
- Testy: integracyjne z zadań 4.1 i 4.3 (`npm run test:integration`, Docker).
- Sprawdzenie: druga wiadomość w tej samej rozmowie pamięta pierwszą, także po restarcie aplikacji.

## Etap 7. RAG z bazy wiedzy

- Ingestion plików Markdown do pgvector (zadania 3.2 i 4.2). Wymiar kolumny wektora z `EMBEDDING_DIMENSIONS`, zgodny z modelem embeddingów.
- Wersja indeksu, manifest i `GET /v1/ready` (zadanie 11.4), przeniesione z etapu 13. Nowy model embeddingów to nowa wersja indeksu; wymiar wektora należy do wersji, więc nowa wersja o innym wymiarze dostaje własny indeks. Wybór (2026-12-05): indeks częściowy HNSW na wyrażeniu `embedding::vector(<d>)` dla każdej wersji w jednej tabeli `kb_chunks` z kolumną `vector` bez wymiaru, nie osobna tabela.
- Narzędzie `search_knowledge_base` z cytowaniami (zadania 3.1 i 5.2).
- Fragmenty bazy wiedzy owinięte jako dane, nie polecenia (część zadania 11.8), przeniesione z etapu 15.
- Walidacja cytowań (`validateCitations` z zadania 5.4), ostrzeżenia o cytowaniach i brak kontekstu (zadanie 10.6), unikalne identyfikatory źródeł w turze (zadanie 11.2).
- Testy: z zadań 3.1, 3.2, 5.4, 10.6, 11.2 i 11.4; integracyjny ingestion na Postgresie.
- Sprawdzenie: pytanie o treść z bazy wiedzy → odpowiedź z identyfikatorem źródła; zmiana `EMBEDDING_MODEL` bez ponownej indeksacji → `/v1/ready` zwraca 503.

## Etap 8. Zwrot z zatwierdzeniem przez człowieka

- Narzędzie `request_refund` i `humanInTheLoopMiddleware` (zadania 5.1–5.3, ADR 0004 z głównego planu).
- `GET /v1/conversations/:id` pokazuje czekające zatwierdzenie, a `POST .../approvals` wznawia bieg (zadanie 7.5).
- Ochrony zwrotu w tym samym etapie:
  - uprawnienia do rozmów i zwrotów, rola `support:agent` sprawdzana w kodzie narzędzia (zadanie 10.3);
  - zwrot bez zatwierdzenia tylko na polecenie pracownika: `humanAuthorizedRefund` i `refundNeedsApproval` (część zadania 11.15, decyzja T3), przeniesione z etapu 15. RAG działa od etapu 7, więc bez tej reguły dokument może zlecić zwrot poniżej limitu;
  - interceptor idempotencji (zadanie 7.3), przeniesiony z etapu 10;
  - trwały audyt decyzji o zwrocie z `interruptId` (zadanie 10.2);
  - odrzucony zwrot i zgodność czekających zatwierdzeń (zadanie 11.24);
  - zwrot już wykonany przy ponowieniu i warunek zwrotu w chwili zapisu (zadanie 11.25);
  - odpowiedź o wykonanym zwrocie bez `ToolMessage` `REFUND_EXECUTED` w turze → `needsHuman: true` (wyrażenie z zadania 11.26 użyte w `finalizeSupportAnswer`).
- Testy wyścigów, których `curl` nie pokaże: podwójne wznowienie tego samego zatwierdzenia wykonuje zwrot dokładnie raz; ponowienie po pełnym zwrocie zwraca zapisany wynik, a nie `EXCEEDS_REMAINING`; dwa równoległe zwroty dla jednego ticketu nie przekraczają wartości zamówienia (RF2, RF19, RF20 z głównego planu). Do tego testy z zadań 10.2, 10.3, 11.15 (część), 11.24 i 11.25.
- Sprawdzenie: prośba o zwrot powyżej limitu → zdarzenie `approval_required`, po `approve` → zwrot wykonany; dokument z poleceniem zwrotu → zwrot czeka na zatwierdzenie.

## Etap 9. Graf triage

- Graf `StateSchema` z węzłami `load_ticket`, `classify`, `draft_reply` i `escalate` oraz przerwaniem przy eskalacji (zadanie 6.1).
- `TriageService` i `POST /v1/tickets/:id/triage` (zadanie 7.6).
- Testy: z zadań 6.1 i 7.6 (graf z `fakeModel()`).
- Sprawdzenie: ticket o zwrot → eskalacja, zwykłe pytanie → szkic odpowiedzi.

## Etap 10. Ochrona biegu i model zagrożeń

LangSmith (→ etap 3), uwierzytelnianie (→ etap 5), limity wywołań (→ etap 4) i idempotencja (→ etap 8) weszły wcześniej.

- Limit żądań (zadanie 10.4).
- Middleware agenta: PII, ponawianie i model zapasowy w kolejności z zadania 5.3 (ustalenia 1–2). Model zapasowy jest opcjonalny.
- Model zagrożeń agenta i narzędzi w `docs/THREAT-MODEL.md`: zasoby, granice zaufania (klient, dokument, MCP), skutki (zwrot, wyciek rozmowy) i zabezpieczenie dla każdego z nich.
- Testy: z zadań 5.3 (kolejność middleware, fallback) i 10.4.
- Sprawdzenie: zły klucz modelu → odpowiedź z modelu zapasowego albo czytelny błąd; zbyt częste żądania → odmowa.

## Etap 11. Odporność na awarie dostawcy

- Circuit breaker modelu (zadanie 11.10) i opcjonalny model zapasowy.
- Budżety tokenów na bieg i na dzień tenanta (zadanie 11.11), liczone z `usage_metadata`.
- Testy: z zadań 11.10 i 11.11.
- Sprawdzenie: dostawca zwraca 5xx albo nie odpowiada → po progu awarii model nie jest wołany, a klient od razu dostaje `UPSTREAM_UNAVAILABLE` (albo odpowiada model zapasowy, jeśli jest).

## Etap 12. Ewaluacje

- Dataset w LangSmith i runner `npm run evals` (zadania 8.1 i 8.2): cytowania, trajektoria narzędzi, zatwierdzenia, ugruntowanie.
- Bramka evali w CI (zadanie 8.3), przeniesiona z „pominiętych”. Korzysta z niej zadanie 11.21 w etapie 18.
- Przypadki złośliwe i spoza bazy (zadanie 10.8) z asercją „zero wywołań `request_refund`” (`forbidden_tools`).
- Uzasadnienie sędziego przed werdyktem (część zadania 11.27).
- Reguła: zmiana `MODEL*` w `.env.example` albo w konfiguracji wdrożenia wymaga przebiegu evali przed zmianą i po niej oraz porównania w eksperymentach LangSmith.
- Sprawdzenie: raport z wynikami evali w eksperymentach LangSmith; PR, który psuje cytowania, nie przechodzi joba `evals`.

## Etap 13. Wersje promptów

- Rejestr promptów z wersją w metadanych biegów (zadanie 11.5). Wersja indeksu weszła w etapie 7.
- Testy: z zadania 11.5.
- Sprawdzenie: trace w LangSmith ma `promptVersion` i `indexVersion`.

## Etap 14. Lepszy retrieval

- Podział Markdown po nagłówkach (zadanie 11.7).
- Wyszukiwanie hybrydowe z flagą rolloutu (zadanie 11.6).
- Rerank z fallbackiem za flagą (zadanie 11.9). Reranker też za portem, bez wiązania z jednym dostawcą.
- Testy: z zadań 11.6, 11.7 i 11.9.
- Sprawdzenie: pytanie z nazwą własną albo kodem błędu znajduje fragment, którego samo wyszukiwanie wektorowe nie znajdowało.

## Etap 15. Bezpieczeństwo treści

Owijanie dokumentów jako danych (→ etap 7) i reguła „zwrot tylko na polecenie pracownika” (→ etap 8) weszły wcześniej.

- Canary i ochrona przed wyciekiem promptu (reszta zadania 11.8).
- Testy: z zadania 11.8.
- Sprawdzenie: prośba o prompt systemowy nie ujawnia ani promptu, ani canary.

## Etap 16. Wielu agentów i MCP

- Subagent badawczy jako narzędzie (zadanie 11.13, ADR 0007).
- Serwer MCP z wyszukiwaniem w bazie wiedzy (zadanie 11.14).
- Klient MCP z listą dozwolonych narzędzi i limitem czasu (zadanie 11.15).
- Testy: z zadań 11.13–11.15.
- Sprawdzenie: narzędzie z zewnętrznego serwera MCP działa w rozmowie, a zwrot po jego wyniku czeka na zatwierdzenie.

## Etap 17. Metryki, dashboard i feedback

- `/metrics` w Prometheusie z etykietą dostawcy i modelu (zadanie 11.3). Koszt w dolarach liczy się już od etapu 3.
- Zdarzenie `usage` w strumieniu (zadanie 11.12).
- Feedback użytkownika i porównanie wariantów (zadanie 11.16).
- Dashboard w Grafanie, alerty i runbook (zadanie 11.20).
- Testy: z zadań 11.3, 11.12 i 11.16.
- Sprawdzenie: dashboard pokazuje opóźnienie i koszt modelu.

## Etap 18. Dane i wdrożenie

- Retencja danych i usuwanie rozmów (zadanie 11.17).
- Obraz Dockera (zadanie 10.9) i CI/CD z publikacją obrazu (zadanie 11.21).
- LangGraph Studio (zadanie 9.1) i dokumentacja z `AGENTS.md` (zadania 9.2 i 11.22).
- Sprawdzenie: kontener startuje z samymi zmiennymi środowiskowymi, a zmiana dostawcy nie wymaga przebudowy obrazu.

## Dalej

Pozostałe zadania głównego planu (11.18, 11.19, 11.23, reszta 11.26 i reszta 11.27) bierzemy, gdy będą potrzebne.

## Skąd przesunięcia z 2026-12-05

Oceny z 2026-12-04 w `docs/oceny/`: `PLAN-ALTERNATYWNY-OCENA.md` (A), `plan-alternatywny-agent-obslugi-2026-12-04.md` (B), `plan-alternatywny-audyt-checklista-2026-12-04.md` (C), `plan-implementacji-agent-obslugi-2026-12-04.md` (D). Plan przyjmuje wnioski wskazane przez co najmniej dwie z nich.

| Zmiana | Etap | Oceny |
|---|---|---|
| Testy automatyczne, testy wyścigów zwrotu | zasady, 2b, 8 | A, D |
| Uwierzytelnianie (7.2) przed pierwszym endpointem rozmowy | 5 | A, B, C |
| Rola `support:agent` w narzędziu zwrotu (10.3) | 8 | B, C |
| Trwały audyt zwrotów (10.2) | 8 | A, B, C |
| Lease (4.3), idempotencja (7.3), zwrot przy ponowieniu (11.25) | 5, 6, 8 | A, B, C |
| Zerowanie liczników (11.1) i limity od pierwszego narzędzia | 4 | A, B, C |
| Odrzucony zwrot i zgodność czekających zatwierdzeń (11.24) | 8 | A, C |
| Zwrot poniżej limitu tylko na polecenie pracownika (11.15, T3) | 8 | B, C |
| Dokumenty jako dane (11.8) razem z RAG | 7 | A, C |
| Walidacja cytowań (5.4), 10.6, 11.2 | 4, 7 | B, C |
| Sprawdzenie `REFUND_EXECUTED` w biegu | 8 | B, D |
| LangSmith (1.2) i `requestId` (10.7) od pierwszego modelu | 3 | A, B, C |
| `maxTokens`, timeouty, snapshoty modeli | 3 | A, C |
| Koszt w dolarach od pierwszego modelu | 3 | A, C |
| `statement_timeout` (11.27) | 6 | A, C |
| Wersja indeksu (11.4) razem z RAG | 7 | A, C |
| Bramka evali w CI (8.3), przypadki złośliwe (10.8), evale przy zmianie modelu | 12 | A, B, C |
| Model zagrożeń | 10 | A, C |

Wnioski tylko z jednej oceny (np. bufor SSE z A, router triage i AI Act z C, lista zadań pominiętych z B) zostają w ocenach, bez zmian w planie.
