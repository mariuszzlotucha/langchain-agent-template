# langchain-agent-template

Szkielet repozytorium dla agentów w TypeScript na LangChain v1, LangGraph i LangSmith.

Stan: zrobione są F-01, F-02 i wycinki S-00 do S-09 z `context/foundation/roadmap.md` (API NestJS, rozmowa SSE z pamięcią w Postgresie, RAG, zwrot z zatwierdzeniem, graf triage). Zostaje S-10 (ponawianie, model zapasowy, PII). Evali jeszcze nie ma.

Stos (wersje przypięte w `package.json`): `langchain` 1.6.10, `@langchain/core` 1.5.2, `@langchain/langgraph` 1.7.7, `langsmith` 0.12.0, NestJS 12.6.3, Zod 4.6.7, TypeScript 7.0.2 strict, ESM, Node 22.22 lub nowszy.

Struktura wynika z analiz w folderze `docs/`:

- `docs/plan-implementacji/`: specyfikacja i plan zadań. Odrzucone pozycje są w `docs/REJECTED.md`, a pytania do decyzji w `docs/TO-BE-DISCUSSED.md`.
- `docs/THREAT-MODEL.md`: model zagrożeń agenta. Zasoby, granice zaufania, zagrożenia z zabezpieczeniami (plik albo test), mapa OWASP LLM Top 10 i luki jako punkty T, zadania planu albo pozycje odrzucone.
- `docs/PORÓWNANIE-TRZECH-REPO.md`: `langchainjs-app`, `production-ai-agent` i `support-operations-agent`.
- `docs/LANGGRAPH-I-LANGSMITH.md`: użycie LangGraph i LangSmith w tych trzech repozytoriach.
- `docs/adr/`: decyzje architektoniczne. `0001`: NestJS w `src/api/` w jednym pakiecie. `0002`: kompozycja rdzenia poza Nest. `0003`: deduplikacja bez record managera. `0004`: zatwierdzanie zwrotów przez HITL w trybie `per_call`.
- `docs/archive/`: wcześniejsze analizy, których wnioski są już w planie, w `REJECTED.md` albo w `TO-BE-DISCUSSED.md` (lista w `docs/archive/README.md`).

---

## 1. Struktura

Drzewo pokazuje pliki, które istnieją. `evals/` ma na razie tylko puste foldery z `.gitkeep`.

```
langchain-agent-template/
├─ package.json              # wersje przypięte (bez "latest"), "type": "module", engines node>=22.22
├─ package-lock.json         # lockfile w repo (npm ci w CI)
├─ .nvmrc                    # 22
├─ tsconfig.json             # strict, NodeNext, noUncheckedIndexedAccess; typecheck całego repo
├─ tsconfig.build.json       # build tylko z src/ do dist/
├─ biome.json                # lint i format
├─ vitest.config.ts
├─ langgraph.json            # grafy `support_agent` i `ticket_triage` z src/studio.ts dla `langgraphjs dev` i LangGraph Studio
├─ docker-compose.yml        # postgres + pgvector
├─ .env.example              # LANGSMITH_TRACING=false, puste klucze, MODEL=provider:model
├─ .gitignore                # .env, dist, coverage
├─ .github/workflows/ci.yml  # changes → check: audit, typecheck, lint, test, build, review:check (sekcja 5)
├─ .github/workflows/review.yml         # wymagany check ai-review (recenzent z commita bazowego)
├─ .github/workflows/claude-review.yml  # doradczy przegląd Claude'a na etykietę claude-review
├─ .github/actions/ai-reviewer/         # akcja composite: npm ci i CLI recenzenta
├─ .github/dependabot.yml   # lockfile korzenia i pakietów recenzenta, akcje
├─ docs/adr/                 # krótkie decyzje architektoniczne
│
├─ src/
│  ├─ composition.ts         # createCore(env, overrides): rdzeń bez frameworka, wszystko tworzone raz (ADR 0002)
│  ├─ studio.ts              # wejście langgraph.json: rdzeń bez Nest, eksporty supportAgent i ticketTriage
│  ├─ studio/
│  │  ├─ studio-graphs.ts    # createStudioGraphs(core): kontekst domyślny, tracer rdzenia, etykiety biegu
│  │  └─ close-on-signal.ts  # closeCoreOnSignal(core): zamyka rdzeń, gdy CLI zatrzymuje proces
│  │
│  ├─ api/                   # NestJS tylko tutaj (ADR 0001)
│  │  ├─ main.ts             # bootstrap: NestFactory, enableShutdownHooks
│  │  ├─ app.module.ts       # AppModule.forRoot(overrides): testy podają fakeModel() przez CoreOverrides
│  │  ├─ core.module.ts      # rdzeń pod tokenem CORE; przy zamknięciu przerywa biegi i zamyka rdzeń
│  │  ├─ configure-app.ts    # prefiks /v1, nagłówki bezpieczeństwa, CORS, limit body, filtr błędów; wspólne dla main.ts i testów
│  │  ├─ tokens.ts           # token DI CORE
│  │  ├─ health/             # GET /v1/health i /v1/ready, bez klucza API
│  │  ├─ me/                 # GET /v1/me: tożsamość z klucza API, bez surowego userId
│  │  ├─ chat/               # POST /v1/chat: agent bez checkpointera
│  │  ├─ conversations/      # SSE rozmowy, GET rozmowy, decyzje o zatwierdzeniu (approvals.service.ts)
│  │  ├─ tickets/            # triage ticketu i wznowienie eskalacji
│  │  └─ common/             # Idempotency-Key, SSE, ZodValidationPipe, filtr AppError, ActiveRuns
│  │     ├─ auth/
│  │     │  ├─ api-key-identity.guard.ts  # guard globalny: klucz API i nagłówki tożsamości (401)
│  │     │  ├─ access.decorator.ts        # @Public(), @AnyIdentity(), @RequireRole(rola), routeAccess (sekcja 1.6)
│  │     │  └─ roles.guard.ts             # guard globalny: rola z deklaracji trasy (403)
│  │     └─ security/        # security-headers.ts: helmet i Cache-Control: no-store na każdej odpowiedzi
│  │
│  ├─ config/
│  │  ├─ env.ts              # Zod + superRefine: dostawca modelu, klucze, PERSISTENCE, limity, budżet czasu modelu
│  │  ├─ model-retry.ts      # MODEL_RETRY i najgorszy czas wywołania modelu z ponowieniami
│  │  ├─ refund-policy.ts    # limity zwrotów z env
│  │  └─ startup-summary.ts  # log konfiguracji bez sekretów
│  │
│  ├─ models/                # jedyne miejsce z pakietami dostawców
│  │  ├─ providers.ts        # lista dostawców: openai, anthropic, openrouter
│  │  ├─ roles.ts            # role modeli z env: main, summary, fallback, judge
│  │  ├─ create-chat-model.ts   # initChatModel("provider:model", { timeout, maxRetries })
│  │  ├─ create-embeddings.ts   # embeddingi z EMBEDDING_MODEL
│  │  └─ timed-chat-openrouter.ts  # ChatOpenRouter z timeoutem
│  │
│  ├─ agents/
│  │  └─ support/            # jeden agent = jeden folder
│  │     ├─ support.agent.ts    # createAgent({ model, tools, middleware, responseFormat, checkpointer })
│  │     ├─ support.prompt.ts
│  │     ├─ support.schema.ts   # SupportAnswerSchema dla toolStrategy
│  │     ├─ support.tools.ts    # narzędzia agenta; request_refund tylko z checkpointerem
│  │     ├─ ask.ts           # jedna tura bez strumienia (/v1/chat)
│  │     ├─ stream.ts        # tura jako strumień: streamMode updates / messages / custom
│  │     ├─ run-config.ts    # recursionLimit, thread_id, runName, tags, metadata, signal
│  │     ├─ finalize.ts      # odpowiedź końcowa i ostrzeżenia (cytowania, limity, UNBACKED_REFUND_CLAIM, PENDING_REFUND_CLAIM, PROMPT_LEAK)
│  │     ├─ approvals.ts     # czekające zatwierdzenia z przerwań HITL per_call
│  │     ├─ approval-policy.ts      # APPROVAL_POLICY: kto podejmuje którą decyzję
│  │     ├─ approval-description.ts # opis zwrotu dla zatwierdzającego
│  │     ├─ refund-approval.ts      # refundNeedsApproval: kiedy zwrot czeka na człowieka
│  │     └─ transcript.ts    # rozmowa dla klienta bez wywołań narzędzi
│  │
│  ├─ middleware/
│  │  ├─ stack.ts            # createSupportMiddlewareStack: limity, HITL, fallback, retry, sanitizer (zasada 5)
│  │  ├─ model-attempt-reset.ts     # nieudana próba modelu daje zdarzenie SSE retry
│  │  ├─ pii-redaction.ts           # PiiRedaction: PII z wiadomości i wyników narzędzi przed modelem
│  │  ├─ dangling-tool-calls.ts     # zamyka wywołania narzędzi przerwane przed wynikiem
│  │  ├─ run-limit-reset.ts         # zeruje liczniki limitów przed każdym biegiem
│  │  ├─ tool-error-sanitizer.ts    # błąd narzędzia trafia do modelu jako stały tekst
│  │  └─ structured-answer-retry.ts # ponowienie błędnej odpowiedzi toolStrategy
│  │
│  ├─ tools/
│  │  ├─ get-ticket.tool.ts             # tool() + Zod, fabryka z deps, bez zmiennych globalnych
│  │  ├─ search-knowledge-base.tool.ts  # fragmenty bazy wiedzy jako dane, źródła w artifact
│  │  ├─ request-refund.tool.ts         # zwrot przez refund.workflow.ts, refundIdFor
│  │  ├─ tool-context.ts     # kontekst biegu z rolami (toolContextFor)
│  │  ├─ tool-names.ts       # nazwy narzędzi widziane przez model
│  │  ├─ format-documents.ts # dokumenty dla modelu z escapowaniem
│  │  └─ source-ids.ts       # numeracja źródeł S1, S2, … w wątku
│  │
│  ├─ graphs/
│  │  └─ ticket-triage/      # jeden graf = jeden folder
│  │     ├─ state.ts         # StateSchema + ReducedValue z Zod
│  │     ├─ nodes/           # load-ticket, classify, draft-reply, escalate; fabryki z deps
│  │     ├─ routing.ts       # escalate albo draft_reply według reguły z env
│  │     ├─ schemas.ts       # structured output klasyfikacji i szkicu, wartość wznowienia
│  │     ├─ prompts.ts
│  │     ├─ run-config.ts    # konfiguracja biegu triage
│  │     └─ graph.ts         # createTicketTriageGraph: budowa grafu + compile
│  │
│  ├─ workflows/
│  │  └─ refund.workflow.ts  # Functional API (entrypoint / task): zwrot z audytem
│  ├─ domain/                # czysta logika: identity, refund, ticket, triage; bez LangChain, Nest i pg
│  ├─ ports/                 # interfejsy: TicketRepository, Retriever, VectorIndex, IndexVersions, AuditLog, ThreadLease, IdempotencyStore, Clock
│  ├─ adapters/              # implementacje portów: in-memory-*.ts i pg-*.ts, seed-tickets.ts
│  │
│  ├─ retrieval/
│  │  ├─ retriever.ts        # createRetriever: transformacja → embeddingi → wyszukiwanie → fuzja → bramka
│  │  ├─ query-transforms.ts # multi-query
│  │  ├─ fusion.ts           # RRF
│  │  ├─ quality-gate.ts     # próg score; przy słabym kontekście odpowiedź "nie wiem"
│  │  ├─ citations.ts        # walidacja cytowań
│  │  ├─ index-version.ts    # nazwa wersji indeksu
│  │  └─ index-readiness.ts  # manifest wersji a ustawienia instancji (/v1/ready)
│  ├─ ingestion/
│  │  ├─ load-markdown.ts    # pliki Markdown bazy wiedzy
│  │  ├─ split.ts            # chunker (CHUNKER_ID w manifeście)
│  │  └─ ingest.ts           # indeksowanie z deduplikacją po hashu, bez record managera (ADR 0003)
│  │
│  ├─ memory/
│  │  ├─ postgres.ts         # pula pg, PostgresSaver, PostgresStore, setupDatabase; MemorySaver tylko z PERSISTENCE=memory i w testach
│  │  ├─ migrations.ts       # migracje aplikacji pod advisory lock
│  │  ├─ pg-transaction.ts   # withTransaction
│  │  └─ thread-id.ts        # conv:<tenantId>:<userIdHash>:<conversationId>, triage:<tenantId>:<ticketId> + walidacja
│  │
│  ├─ observability/
│  │  ├─ langsmith.ts        # klient i callbacki, anonymizer
│  │  ├─ redact.ts           # redactText (PII i sekrety), hmacId: HMAC-SHA256
│  │  ├─ logger.ts           # pino: jedna konfiguracja dla rdzenia, Nest i skryptów
│  │  ├─ request-id.ts
│  │  ├─ model-prices.ts     # ceny modeli w USD
│  │  ├─ model-usage.ts      # tokeny i koszt odpowiedzi modelu
│  │  └─ run-usage.ts        # suma tokenów i kosztu jednej tury
│  │
│  └─ errors/
│     └─ app-error.ts        # AppError + mapowanie na kody HTTP
│
├─ tests/                    # Vitest
│  ├─ unit/                  # bez sieci i kluczy; foldery jak w src/, plus architecture.test.ts (granice modułów)
│  ├─ graph/                 # fakeModel() + MemorySaver: agent i graf triage, interrupt → resume
│  ├─ integration/           # Postgres w testcontainers (npm run test:integration)
│  ├─ support/               # testEnv(), aplikacja HTTP do testów, kontrakty portów, import-graph.ts
│  ├─ fakes/                 # fałszywe adaptery i modele
│  └─ fixtures/              # baza wiedzy Markdown, zapisane przerwania HITL
│
├─ evals/                    # jeszcze puste: tylko .gitkeep
│  ├─ datasets/
│  └─ evaluators/
│
├─ scripts/                  # uruchamiane przez tsx
│  ├─ db-setup.ts            # migracje, tabele checkpointera i store
│  ├─ db-seed.ts             # tickety przykładowe tenanta SEED_TENANT_ID
│  ├─ ingest.ts              # baza wiedzy Markdown → pgvector
│  ├─ index-versions.ts      # list, record, delete wersji indeksu
│  ├─ model-check.ts         # jedno wywołanie MODEL i EMBEDDING_MODEL
│  └─ redact-keys.ts         # ukrywa klucze w komunikatach dostawcy (model-check.ts)
│
└─ tools/
   └─ code-reviewer/         # recenzent PR (CI): osobny pakiet na AI SDK 7, własny lockfile
      ├─ review.ts           # CLI: git diff | npm run --silent review
      ├─ agent.ts            # dwie fazy: dowody (readFile, searchCode), potem ReviewResult
      ├─ tests/              # npm run review:check
      └─ evals/              # promptfoo, ręcznie: npm run evals:review
```

### 1.1. Uruchomienie

```
cp .env.example .env
npm ci
npm run db:up
npm run typecheck && npm run lint && npm test
```

Skrypt `evals` zadziała dopiero, gdy powstanie `evals/run-evals.ts`. `langgraph:dev` startuje serwer dev z grafami `support_agent` i `ticket_triage` z `src/studio.ts` (sekcja 1.5). Pliki `.env` są ładowane przez `--env-file`, bez pakietu `dotenv`.

Z `PERSISTENCE=postgres` (wartość domyślna) tickety i ich zwroty są w tabelach `tickets` i `ticket_refunds`. Po `npm run db:setup` wstaw tickety przykładowe tenanta `SEED_TENANT_ID` (domyślnie `t1`):

```
npm run db:setup
npm run db:seed
```

`db:seed` wypisuje `{ "inserted": n }`, czyli liczbę nowych ticketów. Drugie uruchomienie niczego nie dubluje. Z `PERSISTENCE=memory` te same tickety są w pamięci (`src/adapters/seed-tickets.ts`).

Zmienne zwrotów (kwoty w groszach, 1 zł = 100):

- `REFUND_AUTO_APPROVE_LIMIT_MINOR`, domyślnie `10000`: zwrot do tej kwoty wykonuje się bez zatwierdzenia, ale tylko wtedy, gdy pracownik sam podał kwotę i ticket (sekcja 1.4).
- `REFUND_MAX_AMOUNT_MINOR`, domyślnie `100000`: większego zwrotu nie zapisze nikt, także po zatwierdzeniu (`EXCEEDS_MAX_AMOUNT`).
- `APPROVAL_TTL_HOURS`, domyślnie `168` (7 dni), od 1 do 8760: po tylu godzinach czekające zatwierdzenie wygasa, a decyzja odrzuca wywołanie (sekcja 1.4).

Aplikacja nie wystartuje, gdy limit automatycznego zwrotu jest większy niż maksimum albo gdy któraś z tych wartości przekracza `2147483647` (kolumny `integer` w Postgresie).

Zmienne budżetów tokenów:

- `RUN_TOKEN_BUDGET`, domyślnie `60000`, od 1000 do 1000000: budżet jednej tury agenta obsługi. Liczy tokeny wejścia i wyjścia odpowiedzi modelu agenta (głównego i zapasowego) od ostatniej wiadomości pracownika. Tokeny multi-query i innych modeli wołanych w narzędziach nie wchodzą do tej sumy. Graf triage nie ma tego budżetu. Wartości poniżej kilku tysięcy są tylko do testów: jedno wywołanie modelu agenta to ok. 700–1000 tokenów wejścia bez kontekstu z bazy wiedzy, a gdy już pierwsze wywołanie tury dojdzie do budżetu, pracownik dostaje tekst o zbyt długiej rozmowie także w nowej rozmowie i w `POST /v1/chat`.
- `TENANT_DAILY_TOKEN_BUDGET`, domyślnie `0` (wyłączony), liczba całkowita od 0: budżet tenanta na jeden dzień UTC. Liczy tokeny wejścia i wyjścia wszystkich wywołań modelu w biegach uruchamianych przez API, także multi-query i modelu zapasowego.

**Budżet biegu** (`RunTokenBudget`, `src/middleware/run-token-budget.ts`). Gdy suma tury dojdzie do `RUN_TOKEN_BUDGET`, agent nie woła już modelu. Tura kończy się zwykłą odpowiedzią (`200`, w rozmowie zdarzenie `final`) ze stałym tekstem „Ta sprawa wymaga więcej pracy, niż pozwala limit jednej odpowiedzi. Przekażę ją konsultantowi.”, `needsHuman: true` i ostrzeżeniami `NO_STRUCTURED_RESPONSE` i `RUN_TOKEN_BUDGET`. Tekst nie przychodzi w zdarzeniach `token`: jest tylko w `final` i w `GET` rozmowy. Następna tura liczy tokeny od nowa. Gdy budżet skończył się przed decyzją o zwrocie, zatwierdzony zwrot się wykona, model nie zostanie już zawołany, a odpowiedź to „Zwrot został wykonany. Dalszą część sprawy przekażę konsultantowi.” z tymi samymi ostrzeżeniami. Każde zadziałanie zostawia log `warn` `run token budget exceeded` z `requestId`, `tenantId`, `usedTokens`, `maxTokens`, `modelCalls` i `reason`.

**Budżet dzienny tenanta** (`TenantBudgetGuard`, `src/api/common/budget/tenant-budget.guard.ts`). Każde wywołanie modelu w `POST /v1/chat`, w rozmowie, w decyzji o zatwierdzeniu i w triage dopisuje tokeny do licznika tenanta i dnia UTC, także gdy budżet jest wyłączony. Z `PERSISTENCE=postgres` licznik to tabela `usage_daily` (migracja `007_usage_daily`, stosuje ją `npm run db:setup`), wspólna dla instancji. Bez tej tabeli każdy zapis kończy się logiem `warn` `usage ledger write failed`, a przy włączonym budżecie żądania zaczynające nową pracę dostają `500`, więc przy wdrożeniu najpierw `npm run db:setup`, potem nowa wersja aplikacji. Z `PERSISTENCE=memory` licznik jest w pamięci jednego procesu: nie jest wspólny dla instancji i ginie po restarcie. Evale i Studio nie zapisują do licznika.

Gdy `TENANT_DAILY_TOKEN_BUDGET` jest większy od 0, a tenant ma w bieżącym dniu UTC co najmniej tyle tokenów, żądania zaczynające nową pracę dostają `429 BUDGET_EXCEEDED` z nagłówkiem `Retry-After` (sekundy do najbliższej północy UTC): `POST /v1/chat`, `POST /v1/conversations/:conversationId/messages` (jako JSON, bez otwarcia SSE) i `POST /v1/tickets/:ticketId/triage`. Model nie jest wtedy wołany. Decyzje (`POST /v1/conversations/:conversationId/approvals/:interruptId` i `POST /v1/tickets/:ticketId/triage/resume`) przechodzą, żeby dało się dokończyć zaczętą sprawę. Limit jest miękki: sprawdzany na wejściu żądania, więc bieg w toku i żądania równoległe mogą go przekroczyć. Odmowa zostawia log `warn` `tenant daily token budget exceeded` z `requestId`, `tenantId`, `usedTokens` i `maxTokens`.

Zadziałania obu budżetów liczy licznik `budget_exceeded_total` w `GET /metrics`, z etykietą `scope`: `run` albo `tenant_day`. Tenanta nie ma w etykiecie, jest w logu. Dzisiejsze zużycie tenanta w Postgresie (dzień liczony w UTC, bo `current_date` zależy od strefy sesji bazy):

```
SELECT tokens FROM usage_daily WHERE tenant_id = 't1' AND day = (now() AT TIME ZONE 'utc')::date;
```

Ograniczenia budżetów:

- **Długa rozmowa.** Każde wywołanie modelu wysyła całą historię rozmowy, a stos jej nie przycina ani nie podsumowuje. Gdy sama historia dojdzie do `RUN_TOKEN_BUDGET`, już pierwsze wywołanie tury zużywa budżet. Tura, która potrzebuje drugiego wywołania modelu (np. po wyniku narzędzia), kończy się wtedy tekstem „Ta rozmowa jest za długa, żeby ją kontynuować. Zacznij nową rozmowę albo przekaż sprawę konsultantowi.”, a każda taka próba kosztuje jedno pełne wywołanie modelu. Tura, której wystarcza jedno wywołanie modelu, nadal dostaje odpowiedź. Taka rozmowa nie wraca do działania: trzeba zacząć nową.
- **Co nie wchodzi do sum.** Nieudane próby modelu (ponowienia, główny model przed zapasowym, przerwany strumień) nie trafiają ani do budżetu biegu, ani do `usage_daily`, choć dostawca może je naliczyć. Odpowiedź bez `usage_metadata` liczy się jako 0 w obu sumach; jedynym sygnałem jest licznik `llm_usage_missing_total`. Pole tokenów, które nie jest liczbą nieujemną (brak pola, `NaN`, nieskończoność, liczba ujemna), liczy się w budżecie biegu jako 0, a wywołanie z takim polem nie trafia do `usage_daily`.
- **Kolejność odmowy.** Rolę sprawdza guard globalny przed limitem żądań i budżetem (sekcja 1.6), więc `403 FORBIDDEN` przychodzi przed `429`: przy przekroczonym budżecie użytkownik bez wymaganej roli dostaje `403`, a nie `429`. `429 BUDGET_EXCEEDED` przychodzi dalej przed walidacją body: użytkownik z rolą i złym body dostaje `429`, a nie `400`. Żądanie odrzucone przez budżet liczy się do limitu żądań (`RATE_LIMIT_PER_MINUTE`), bo limit żądań działa przed budżetem. Odmowa `403` nie liczy się do limitu żądań i nie dochodzi do sprawdzenia budżetu.
- **Czekająca eskalacja triage.** `POST /v1/tickets/:ticketId/triage` dla zgłoszenia z czekającą eskalacją nie woła modelu, tylko oddaje ponownie `awaiting_input` z `interruptId`. Ta trasa też dostaje `429` po przekroczeniu budżetu dziennego, a innej trasy ze stanem triage nie ma. Klient musi więc zachować `interruptId` z pierwszej odpowiedzi: bez niego nie wywoła `…/triage/resume` do północy UTC. Rozmowy nie mają tego ograniczenia, bo `GET /v1/conversations/:conversationId` nie sprawdza budżetu.
- **Pola `usage` po zatrzymaniu budżetem biegu.** `lastInputTokens` i `contextUsedPercent` opisują ostatnie wywołanie modelu w turze. W turze zatrzymanej budżetem końcowe wywołanie agenta się nie odbywa, więc ostatnim wywołaniem może być multi-query w narzędziu, a oba pola są wtedy dużo niższe niż kontekst agenta.

### 1.2. Wersje indeksu

Baza wiedzy w Postgresie ma wersje indeksu. Każda wersja ma manifest (model embeddingów, wymiar wektora, chunker) i własny indeks HNSW. Aplikacja czyta wersję z `INDEX_VERSION`. `GET /v1/ready` zwraca `503 INDEX_NOT_READY`, gdy tej wersji nie ma w manifeście albo gdy manifest ma inne ustawienia niż `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` i chunker. Powód jest tylko w logu (`warn`, `index not ready`).

Przełączenie na nową wersję, np. z `v1` na `v2`:

1. Zaindeksuj nową wersję, gdy stara nadal obsługuje ruch. Ustawienia embeddingów nowej wersji podaj w env tego polecenia:

   ```
   npm run ingest -- --dir <katalog> --tenant <tenantId> --index-version v2
   ```

2. Sprawdź nową wersję. Docelowo robią to evale z etapu 12. Do tego czasu uruchom instancję z `INDEX_VERSION=v2` i zadaj pytanie kontrolne, na które odpowiedź jest w bazie wiedzy:

   ```
   curl -s localhost:3000/v1/chat \
     -H "authorization: Bearer $API_KEY" -H "x-tenant-id: <tenantId>" -H "x-user-id: <userId>" \
     -H "x-user-roles: support:agent" -H "content-type: application/json" \
     -d '{"message":"Ile mam dni na zwrot towaru?"}'
   ```

   Odpowiedź powinna mieć `citations` ze źródłem z bazy wiedzy i pusty `warnings`.
3. Zmień `INDEX_VERSION` na `v2` (i ustawienia embeddingów, jeśli się zmieniły) i zrestartuj aplikację. `curl localhost:3000/v1/ready` powinien zwrócić `200`.
4. Wycofanie: przywróć poprzednią wartość `INDEX_VERSION` i ustawienia, potem zrestartuj aplikację. Działa, dopóki stara wersja istnieje.
5. Gdy nowa wersja działa, usuń starą: `npm run index-versions -- delete --version v1`. Polecenie odmawia usunięcia wersji z `INDEX_VERSION`.

`npm run index-versions -- list` pokazuje wersje z liczbą fragmentów.

Indeksowanie (`npm run ingest`) uruchamiaj jedno naraz dla danego tenanta i wersji indeksu. Katalog z `--dir` to pełny stan bazy wiedzy tenanta: źródła, których w nim nie ma, zostają usunięte z indeksu tej wersji.

Obciążenie bazy: każde wyszukiwanie w bazie wiedzy zajmuje połączenie z puli na krótką transakcję, a wyszukiwanie z kilkoma zapytaniami robi do 3 takich wyszukiwań równolegle w jednym wywołaniu narzędzia. To około 3 połączenia na jedną trwającą rozmowę, więc dobierz rozmiar puli (`max` w `src/memory/postgres.ts`, teraz 10) do liczby równoległych rozmów. Indeksowanie robi kilka zapytań i jedno wywołanie embeddingów na plik. To wystarcza dla bazy wiedzy wielkości tego szablonu, ale nie dla tysięcy plików.

Baza z danymi sprzed migracji `002_index_versions` (S-04): migracja nadaje istniejącym fragmentom wersję `v1`, ale nie zapisuje manifestu, więc `/v1/ready` zwraca `503`. Jeśli fragmenty powstały z obecnymi ustawieniami env, zapisz manifest: `npm run index-versions -- record --version v1`. W przeciwnym razie zaindeksuj bazę wiedzy ponownie.

### 1.3. Triage ticketu

`POST /v1/tickets/:ticketId/triage` (rola `support:agent`) klasyfikuje ticket i albo zwraca szkic odpowiedzi z bazy wiedzy z `sources`, albo zatrzymuje się na eskalacji i czeka na osobę z rolą `support:lead`:

```
curl -s -X POST localhost:3000/v1/tickets/T-1001/triage \
  -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: agent-1" \
  -H "x-user-roles: support:agent"
```

Wynik to `{ "status": "completed", "outcome": "auto_replied", "category", "priority", "draftReply", "sources" }` albo `{ "status": "awaiting_input", "interruptId": "<32 znaki hex>", "request": { "type": "escalation", "ticketId", "category", "priority", "reason" } }`. Kategorie i priorytety, które kończą się eskalacją, ustawiają `TRIAGE_ESCALATE_CATEGORIES` i `TRIAGE_ESCALATE_PRIORITIES`. Ponowny triage czekającego ticketu zwraca to samo `interruptId` bez wywołania modelu. Ticket `closed` albo `resolved` daje `outcome: "skipped"`, nieznany ticket `outcome: "not_found"`. Drugie żądanie na ten sam ticket w trakcie biegu dostaje `409 THREAD_BUSY`.

Wznowienie wymaga roli `support:lead` i nagłówka `idempotency-key` (8–128 znaków `[A-Za-z0-9_-]`). Powtórzenie z tym samym kluczem zwraca tę samą odpowiedź, a nowy klucz po zakończonej eskalacji albo inne `interruptId` dają `409 NO_PENDING_APPROVAL`:

```
curl -s -X POST localhost:3000/v1/tickets/T-1001/triage/resume \
  -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: lead-1" \
  -H "x-user-roles: support:lead" -H "idempotency-key: resume-T-1001-0001" \
  -H "content-type: application/json" \
  -d '{"interruptId":"<interruptId z odpowiedzi triage>","assignee":"lead_1"}'
```

Wynik: `{ "status": "completed", "outcome": "escalated", "assignee": "lead_1", "category", "priority" }`. Decyzja trafia do audytu jako `triage.escalated` z hashem identyfikatora leada. Z `PERSISTENCE=postgres` audyt jest w tabeli `audit_events` (`PgAuditLog`), a wpis `triage.escalated` powstaje raz na `interruptId`.

### 1.4. Zwrot z zatwierdzeniem

Strumień rozmowy wysyła zdarzenia `token` (surowy tekst modelu), `retry`, `progress`, `tool_call`, `tool_result`, `approval_required`, `final`, `error` i `done`. `retry` (dane `{}`) znaczy, że próba modelu się nie udała i odpowie kolejna próba albo model zapasowy: klient usuwa tekst złożony dotąd z `token`. Klient, który nie zna `retry`, może pokazać sklejony tekst dwóch prób, ale `final` niesie poprawną odpowiedź.

Agent rozmowy (`POST /v1/conversations/:conversationId/messages`, SSE) ma narzędzie `request_refund`. `POST /v1/chat` go nie ma, bo ten agent nie ma checkpointera i nie może czekać na decyzję. Wszystkie trasy rozmowy wymagają roli `support:agent`.

Zwrot czeka na decyzję człowieka, gdy przekracza `REFUND_AUTO_APPROVE_LIMIT_MINOR` albo gdy pracownik nie podał tej kwoty w ostatniej wiadomości i tego ticketu w żadnej swojej wiadomości (`refundNeedsApproval`). Wtedy strumień wysyła `approval_required` z `{ interruptId, toolName, allowedDecisions }`, a potem `done` bez `final`. Zwrot nie jest jeszcze zapisany.

```
curl -sN -X POST localhost:3000/v1/conversations/c1/messages \
  -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: agent-1" \
  -H "x-user-roles: support:agent" -H "content-type: application/json" \
  -d '{"message":"Zwróć 250 zł dla T-1001, podwójne obciążenie"}'
```

Argumenty, opis i obecny stan ticketu podaje `GET` rozmowy. Zdarzenie SSE ich nie niesie, bo zawierają tekst od modelu:

```
curl -s localhost:3000/v1/conversations/c1 \
  -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: agent-1" \
  -H "x-user-roles: support:agent"
```

Wynik to `{ "conversationId", "messages", "pendingApprovals": [{ "interruptId", "toolCallId", "toolName", "args", "description", "allowedDecisions", "ticketNow": { "status", "remainingMinor" }, "expiresAt", "expired" }] }`. `description` opisuje ticket w chwili propozycji, a `ticketNow` w chwili odczytu. `expiresAt` to termin decyzji w ISO 8601: chwila propozycji (`createdAt` checkpointu) plus `APPROVAL_TTL_HOURS`. Bez czasu checkpointu `expiresAt` to `null`, a zatwierdzenie nie wygasa. `expired: true` znaczy, że decyzja wysłana teraz dostanie `409 APPROVAL_EXPIRED`. `args.reason` jest zredagowany (`redactText`), także w odpowiedzi `awaiting_approval`. Termin ważności (`expiresAt`, `expired`) podaje tylko ten `GET`: odpowiedź `awaiting_approval` i zdarzenia SSE go nie mają. Rozmowa bez zapisanego stanu daje `404 NOT_FOUND`.

Decyzja wymaga nagłówka `idempotency-key`:

```
curl -s -X POST localhost:3000/v1/conversations/c1/approvals/<interruptId> \
  -H "authorization: Bearer $API_KEY" -H "x-tenant-id: t1" -H "x-user-id: agent-1" \
  -H "x-user-roles: support:agent,refund:approve" -H "idempotency-key: approve-c1-0001" \
  -H "content-type: application/json" -d '{"type":"approve"}'
```

| Decyzja | Body | Role |
|---|---|---|
| zatwierdzenie | `{"type":"approve"}` | `support:agent` i `refund:approve` |
| edycja | `{"type":"edit","args":{"amountMinor":15000}}` | `support:agent` i `refund:approve` |
| odrzucenie | `{"type":"reject","message":"..."}`, `message` opcjonalne | `support:agent` |

- Wynik: `{ "status": "completed", "final" }` albo `{ "status": "awaiting_approval", "approvals" }`, gdy bieg czeka na kolejną decyzję.
- Decyzję podejmuje właściciel rozmowy, bo `thread_id` zawiera tenant i hash użytkownika. Kto może podjąć którą decyzję, mówi `APPROVAL_POLICY` (`src/agents/support/approval-policy.ts`). Bez `refund:approve` zatwierdzenie i edycja dają `403 FORBIDDEN`, a zwrot czeka dalej.
- Edycja zmienia tylko `amountMinor` i `reason`. `args` przyjmuje tylko `ticketId`, `amountMinor` (dodatnia liczba całkowita) i `reason` (1–300 znaków). Inny klucz albo zła wartość dają `400 VALIDATION_FAILED` bez wpisu w audycie. Zmiana `ticketId` albo argumenty, których nie przyjmie schemat narzędzia (np. `reason` krótszy niż 5 znaków), dają `422 INVALID_DECISION`. Zwrot czeka dalej.
- Odrzucenie bez `message` wysyła modelowi `defaultRejectMessage`: wywołania nie wykonano, nic nie czeka na decyzję, nie ponawiaj go w tej turze i powiedz pracownikowi, że operacji nie wykonano, a sprawa wymaga ręcznej weryfikacji. Własne `message` pracownika trafia do modelu bez zmian. Prompt agenta każe po każdym odrzuconym `request_refund` (także po wygaśnięciu) powiedzieć, że zwrotu nie wykonano, i nigdy nie twierdzić, że prośbę wysłano, że czeka albo że ktoś musi ją jeszcze zatwierdzić. Druga próba zwrotu w tym samym biegu jest zablokowana (jedno `request_refund` na bieg), a odpowiedź dostaje `TOOL_CALL_LIMIT` i `needsHuman: true`. Tura zakończona innym błędem narzędzia dostaje ten sam tekst z ostrzeżeniem `TOOL_ERROR`.
- Powtórzenie z tym samym kluczem zwraca tę samą odpowiedź bez wywołania modelu. Powtórzenie liczy się jednak do limitu żądań (`RATE_LIMIT_PER_MINUTE`), bo limit działa przed sprawdzeniem klucza: po przekroczeniu dostaje `429 RATE_LIMITED` z `Retry-After` zamiast zapisanej odpowiedzi, więc ponów po tym czasie z tym samym kluczem. Nowy klucz po decyzji albo nieznane `interruptId` dają `409 NO_PENDING_APPROVAL`. Z dwóch równoległych decyzji jedna dostaje `409 THREAD_BUSY` albo `409 NO_PENDING_APPROVAL`. Zwrot wykonuje się raz.
- Nowa wiadomość w rozmowie z czekającym zatwierdzeniem daje `409 APPROVAL_PENDING` jako JSON, bez otwarcia SSE i bez wywołania modelu. Dotyczy to także wygasłego zatwierdzenia: rozmowę odblokowuje decyzja.
- Zatwierdzenie wygasa po `APPROVAL_TTL_HOURS` od propozycji. Termin mija ściśle po `expiresAt`, więc decyzja dokładnie w tej chwili jeszcze się liczy. Każda decyzja (`approve`, `edit` albo `reject`) dla wygasłego zatwierdzenia wznawia bieg z odrzuceniem `EXPIRED_REJECT_MESSAGE` (`src/agents/support/approval-ttl.ts`) i daje `409 APPROVAL_EXPIRED`. Ta wiadomość mówi modelowi, że zatwierdzenie wygasło przed decyzją, zwrotu nie wykonano i nic nie czeka na zatwierdzenie. Odpowiedź modelu po wygaśnięciu zostaje w historii rozmowy (`GET`) bez kontroli `PENDING_REFUND_CLAIM`, bo `409` nie niesie odpowiedzi końcowej. Zwrotu nie ma, a przerwanie już nie czeka. Wygaśnięcie sprawdza `decide` przed polityką zatwierdzeń (`APPROVAL_POLICY`) i sprawdzeniem edycji, a politykę pyta wtedy o `reject`, więc osoba bez `refund:approve` też dostaje `409 APPROVAL_EXPIRED`, a nie `403`. Gdy to wznowienie skończy się błędem (np. `RUN_TIMEOUT`), odpowiedź niesie ten błąd.

Zwrot zapisuje `recordRefund` (`src/ports/ticket-repository.ts`). Sprawdza on reguły w chwili zapisu: status ticketu, pozostałą kwotę i `REFUND_MAX_AMOUNT_MINOR`. W Postgresie robi to w jednej transakcji z `SELECT … FOR UPDATE`, w której zapisuje też wpis `refund.executed` w `audit_events`: zwrot i jego wpis powstają razem albo wcale. Identyfikator zwrotu to `rf_` i 32 znaki SHA-256 z `<thread_id>:<identyfikator wywołania>` (`refundIdFor`), więc ponowienie tego samego wywołania zwraca zapisany wynik zamiast drugiego zwrotu, a powtórzony przez dostawcę identyfikator wywołania w innej rozmowie daje inny zwrot. Ten sam identyfikator z inną kwotą daje `REFUND_REJECTED reason=REFUND_ID_CONFLICT`. Model dostaje `REFUND_EXECUTED remaining=<n>` albo `REFUND_REJECTED reason=<powód>`. Odpowiedź, która mówi o wykonanym zwrocie bez `REFUND_EXECUTED` w turze, dostaje `UNBACKED_REFUND_CLAIM` i `needsHuman: true`. Odpowiedź po odrzuconym w tej turze `request_refund` (odrzucenie przez pracownika albo `REFUND_REJECTED`), która mówi, że prośbę wysłano, że czeka albo że ktoś musi ją zatwierdzić (`PENDING_REFUND_CLAIM_REGEX` w `src/agents/support/finalize.ts`), dostaje `PENDING_REFUND_CLAIM` i `needsHuman: true`. Tekst odpowiedzi zostaje bez zmian.

Audyt: `approval.decided` dla każdej decyzji, która doszła do wznowienia, i dla edycji pola spoza `editableArgs`. `outcome` to:

- `"applied"`: wznowienie się udało. Także z `errorCode`, gdy wznowienie `request_refund` skończyło się błędem, a ticket ma już zwrot tego wywołania (`refundIdFor`).
- `"invalid"`: edycję odrzuciła polityka albo schemat narzędzia. Wpis ma tylko nazwy odrzuconych argumentów w `rejectedArgs`, bez ich wartości.
- `"failed"` z `errorCode`: wznowienie skończyło się innym błędem (np. `RUN_TIMEOUT`), a zwrotu tego wywołania nie ma.
- `"expired"`: zatwierdzenie wygasło, a wpis ma `decision` z żądania. Faktyczną decyzją było wtedy odrzucenie, więc przy filtrowaniu po `decision` patrz też na `outcome`. `errorCode` tylko wtedy, gdy wznowienie z odrzuceniem skończyło się błędem.

Do tego `refund.executed` nowego zwrotu zapisany razem ze zwrotem, `refund.executed` z `replay: true` przy ponowieniu i `refund.rejected` z workflow (`src/workflows/refund.workflow.ts`). Nieudany wpis ponowienia nie zmienia wyniku (zwrot już jest), trafia do logu na poziomie `error`. Powód zwrotu jest w audycie zredagowany (`redactText`). Zatwierdzenie nie traci ważności, gdy ticket zmienił się od propozycji (T24). Uzasadnienie: `docs/adr/0004-hitl-per-call.md`.

### 1.5. LangGraph Studio

Studio pokazuje dwa grafy z `src/studio.ts`: `support_agent` (agent rozmowy z `request_refund`) i `ticket_triage`. Wejście składa rdzeń przez `createCore` z `platformManagedPersistence: true`, bez Nest. Checkpointer i store daje serwer dev. Jego stan (asystenci, wątki, checkpointy) jest w `.langgraph_api/`, poza repozytorium.

Z `PERSISTENCE=postgres` przygotuj bazę tak jak dla API, potem uruchom serwer. Tenant w `--tenant` to `SEED_TENANT_ID` (domyślnie `t1`), bo z niego korzysta kontekst domyślny:

```
npm run db:up
npm run db:setup
npm run db:seed
npm run ingest -- --dir tests/fixtures/kb --tenant t1
npm run langgraph:dev
```

- Serwer startuje na `http://localhost:2024` i nie otwiera przeglądarki. Studio: `https://smith.langchain.com/studio?baseUrl=http://localhost:2024`.
- Serwer `langgraphjs dev` i jego API działają bez klucza i bez konta LangSmith. Interfejs Studio ładuje się z `smith.langchain.com` i łączy się z serwerem lokalnym z przeglądarki. Wymaga zalogowania do LangSmith: bez sesji strona zostaje pusta i nie wysyła żadnego żądania do serwera lokalnego.
- CLI ładuje `.env` (zmienne powłoki wygrywają) i wymusza `NODE_ENV=development`. `LANGGRAPH_CLI_NO_ANALYTICS=1 npm run langgraph:dev` wyłącza analitykę CLI.
- Z `PERSISTENCE=memory` baza nie jest potrzebna: tickety są w pamięci, a baza wiedzy jest pusta.

**Kontekst agenta.** Bieg `support_agent` bez kontekstu dostaje kontekst domyślny: tenant z `SEED_TENANT_ID`, stały `userIdHash`, nowy `requestId` i brak ról. Bez ról zwrot kończy się `REFUND_REJECTED reason=FORBIDDEN`. Role podaj w kontekście biegu albo asystenta:

```
{ "roles": ["support:agent"] }
```

Studio nie pokazuje schematu kontekstu, więc wpisz ten JSON ręcznie. Kontekst biegu wygrywa z domyślnym klucz po kluczu. Liczą się tylko `tenantId`, `userIdHash`, `requestId` i `roles`. Inne klucze są pomijane, a błędna wartość kończy bieg błędem walidacji. Zwrot, który czeka na zatwierdzenie (sekcja 1.4), wznów wartością `{ "type": "approve" }`.

**Triage.** Wejście grafu `ticket_triage` to `{ "tenantId": "t1", "ticketId": "T-1001" }`. Eskalacja staje na przerwaniu. Wznów ją wartością:

```
{ "interruptId": "<id przerwania, 32 znaki hex>", "assignee": "lead_1", "decidedBy": "studio" }
```

`decidedBy` trafia do audytu jako autor decyzji.

**Dane i bezpieczeństwo.**

- Tickety, zwroty, audyt i baza wiedzy idą do bazy z `.env` (`PERSISTENCE`, `DATABASE_URL`). Zwrot wykonany w Studio to prawdziwy zapis w tej bazie.
- Studio omija zabezpieczenia API: uwierzytelnianie, limit żądań, lease wątku, idempotencję i TTL zatwierdzeń. Role deklaruje sam bieg, a zwrot zatwierdza ta sama osoba, która go zleciła. Uruchamiaj serwer tylko na `localhost` i nigdy z bazą produkcyjną. Nie używaj flag `--host` (innej wartości niż `localhost`) ani `--tunnel`: wystawiają serwer bez uwierzytelniania do sieci albo do internetu.
- Z `LANGSMITH_TRACING=true` ślady biegów idą przez tracer rdzenia z anonimizatorem, tak jak w API. Tracer, który serwer dokłada przy `configurable.langsmith_project`, jest usuwany, bo nie ma anonimizatora. Metadane `requestId`, `tenantId`, `userIdHash`, `model`, `promptVersion` i `indexVersion` idą do LangSmith bez maskowania, więc bieg nie może ich ustawić ani w `metadata`, ani w `configurable`: pochodzą z konfiguracji i z kontekstu agenta. Biegi ze Studio mają tag `source:studio`.

### 1.6. Dostęp do tras, nagłówki bezpieczeństwa i CORS

**Dostęp.** Każda trasa deklaruje dostęp jednym z trzech dekoratorów z `src/api/common/auth/access.decorator.ts`: `@Public()`, `@AnyIdentity()` albo `@RequireRole(rola)`. Deklaracja na metodzie wygrywa z deklaracją na klasie. Druga deklaracja na tej samej metodzie albo klasie rzuca błąd przy ładowaniu modułu. Egzekwują ją dwa guardy globalne, w tej kolejności: `ApiKeyIdentityGuard` (klucz API i nagłówki tożsamości, `401`) i `RolesGuard` (`src/api/common/auth/roles.guard.ts`, rola z `x-user-roles`, `403`).

| Trasa | Deklaracja | Kto może wołać |
|---|---|---|
| `GET /v1/health` | `@Public()` | każdy, bez klucza API |
| `GET /v1/ready` | `@Public()` | każdy, bez klucza API |
| `GET /metrics` | `@Public()` | scraper z własnym tokenem `METRICS_TOKEN` w `authorization: Bearer …`. Klucz API jej nie otwiera (`401`), a bez `METRICS_TOKEN` trasa daje `404` |
| `GET /v1/me` | `@AnyIdentity()` | klucz API i nagłówki tożsamości, bez roli |
| `POST /v1/chat` | `@RequireRole(ROLES.supportAgent)` | `support:agent` |
| `POST /v1/conversations/:conversationId/messages` | `@RequireRole(ROLES.supportAgent)` | `support:agent` |
| `GET /v1/conversations/:conversationId` | `@RequireRole(ROLES.supportAgent)` | `support:agent` |
| `POST /v1/conversations/:conversationId/approvals/:interruptId` | `@RequireRole(ROLES.supportAgent)` | `support:agent`; zatwierdzenie i edycja dodatkowo `refund:approve` (`APPROVAL_POLICY`, sekcja 1.4) |
| `POST /v1/tickets/:ticketId/triage` | `@RequireRole(ROLES.supportAgent)` | `support:agent` |
| `POST /v1/tickets/:ticketId/triage/resume` | `@RequireRole(ROLES.supportLead)` | `support:lead` |

- **Kolejność odmów:** `401` (tożsamość) → `403` (rola) → `429` (limit żądań, budżet tenanta) → `400` (walidacja). Guardy globalne działają przed guardami trasy (`RateLimitGuard`, `TenantBudgetGuard`), interceptorem `Idempotency-Key` i walidacją parametrów i body. Odmowa `403` nie zużywa więc limitu żądań, nie dochodzi do sprawdzenia budżetu i nie zajmuje klucza idempotencji: to samo żądanie z tym samym kluczem i właściwą rolą przechodzi.
- **Trasa bez deklaracji jest zamknięta.** Bez tożsamości daje `401`, a z tożsamością `500 INTERNAL` (log `error`), nigdy `200`. Aplikacja nie sprawdza deklaracji przy starcie: brak łapie test macierzy.
- **`POST /v1/chat` wymaga roli `support:agent`.** Przed zmianą `http-hardening-and-authz` (S-29) wystarczała tożsamość. Klient, który nie wysyła `x-user-roles: support:agent`, dostaje `403`.
- **Cudzy tenant.** Klucz API jest jeden, a klient z kluczem podaje dowolny `x-tenant-id`, więc żądanie o zasób innego tenanta nie dostaje `403`. Dostaje tę samą odpowiedź co żądanie o identyfikatory, których nikt nie ma (status i body), a właściciel dalej widzi swój zasób bez zmian.

**Macierz autoryzacji** (`tests/unit/api/authz-matrix.test.ts`, reguły w `tests/support/authz-matrix.ts`). Test sam wylicza trasy uruchomionej aplikacji (`discoverRoutes` w `tests/support/routes.ts`) i dla każdej sprawdza: deklarację dostępu, zgodność z tabelą dostępu w obie strony, `401` bez tożsamości w czterech wariantach, `403` bez roli (tożsamość bez ról i ze wszystkimi rolami poza wymaganą) i izolację cudzego tenanta. Komunikat porażki podaje metodę i ścieżkę trasy.

Nowa trasa to:

1. dekorator dostępu na metodzie albo na klasie kontrolera;
2. wiersz w tabeli dostępu (`ACCESS`) w `tests/unit/api/authz-matrix.test.ts`;
3. dla trasy z parametrem ścieżki także fixtura cudzego tenanta (`FIXTURES`) i wartość przykładowa każdego nowego parametru (`SAMPLE_PARAMS`) w tym samym pliku.

Bez któregoś z tych kroków test macierzy nie przechodzi. To samo dotyczy zmiany roli w dekoratorze bez zmiany tabeli. Ograniczenie: test wykrywa tylko trasy kontrolerów Nest. Trasa dodana do Express poza kontrolerem (np. `app.use` albo `app.get` na instancji Express) nie trafia do macierzy.

**Nagłówki bezpieczeństwa.** `securityHeaders()` (`src/api/common/security/security-headers.ts`, `helmet` 9.0.0) ustawia je na każdej odpowiedzi, także na `401`, `404`, `413` i `400` z parsera body, `429`, strumieniu SSE i `GET /metrics`:

| Nagłówek | Wartość |
|---|---|
| `Content-Security-Policy` | `default-src 'none';frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `no-referrer` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Cache-Control` | `no-store`, o ile handler nie ustawi własnej wartości. Strumień SSE ustawia `no-cache, no-transform` |

Pozostałe nagłówki domyślne `helmet` też są włączone: `Cross-Origin-Opener-Policy: same-origin`, `Origin-Agent-Cluster: ?1`, `X-DNS-Prefetch-Control: off`, `X-Download-Options: noopen`, `X-Permitted-Cross-Domain-Policies: none` i `X-XSS-Protection: 0`. Nagłówka `X-Powered-By` nie ma. Kolejność middleware w `configureApp` (`src/api/configure-app.ts`): metryki HTTP → nagłówki bezpieczeństwa → CORS (tylko przy niepustej liście originów) → parser JSON. Nagłówki stoją przed parserem, żeby miały je też jego odpowiedzi `413` i `400`.

**CORS** (`CORS_ALLOWED_ORIGINS`). Lista originów, którym przeglądarka może pozwolić czytać odpowiedzi API. Domyślnie pusta: API jest wtedy tylko dla serwerów.

- **Format.** Originy po przecinku, np. `https://app.example.com,http://localhost:5173`. Elementy są przycinane, a powtórzenia odrzucane. Każdy element musi być równy swojemu `new URL(element).origin` i mieć schemat `http` albo `https`: schemat, host małymi literami i opcjonalny port, bez jawnego portu domyślnego (`:443` dla `https`, `:80` dla `http`), ścieżki, końcowego ukośnika, zapytania i danych logowania. `*`, `null`, wzorzec z `*` w hoście (np. `https://*.example.com`) i pusty element (np. końcowy przecinek) to błąd konfiguracji: aplikacja nie wystartuje. Komunikat błędu opisuje format i nie powtarza wartości.
- **Bez listy.** Żadna odpowiedź nie ma nagłówków `access-control-*`, a preflight (`OPTIONS`) dostaje `404`.
- **Origin z listy.** Odpowiedź ma `access-control-allow-origin` równe temu originowi, `vary` z `Origin` i `access-control-expose-headers` z `x-request-id` i `retry-after`, także na `401`, `413`, `429` i na strumieniu SSE. Nie ma `access-control-allow-credentials`: klucz API idzie w nagłówku, nie w ciasteczku. Preflight dostaje `204` bez klucza API, z metodami `GET` i `POST`, nagłówkami żądania `authorization`, `content-type`, `x-tenant-id`, `x-user-id`, `x-user-roles`, `idempotency-key` i `x-request-id` oraz `access-control-max-age: 600`.
- **Origin spoza listy.** Odpowiedź nie ma `access-control-allow-origin`. Serwer nie odmawia takiemu żądaniu: działa zwykła kontrola tożsamości i ról (`401` bez klucza, `200` z kluczem), a odczyt odpowiedzi blokuje przeglądarka. Preflight też dostaje `204`, ale bez `access-control-allow-origin` (tak działa pakiet `cors` 2.8.6), a nie `404`.
- **Metryki.** Preflight kończy się w middleware CORS, przed routingiem, więc zapisuje metrykę `http_request` z etykietą trasy `unmatched`.

CORS włącza `app.enableCors(options)`, czyli pakiet `cors` 2.8.6 z `@nestjs/platform-express`, bez nowej zależności. Wartości listy dla środowiska docelowego to część T5 (`docs/TO-BE-DISCUSSED.md`).

---

## 2. Zasady

1. **Kierunek zależności.** `api` zależy od rdzenia przez `createCore`. `agents`, `graphs` i `workflows` zależą od `domain` i `ports`. `adapters` implementują `ports`. `tests/unit/architecture.test.ts` pilnuje czterech granic: `@nestjs/*` tylko w `src/api/`, `src/domain/` bez `langchain`, `@langchain/*`, `@nestjs/*`, `langsmith` i `pg`, pakiety dostawców modeli tylko w `src/models/`, a kod produkcyjny nie importuje z `tests/`.
2. **Fabryki zamiast singletonów.** Agent, graf, węzeł i narzędzie to funkcje `createX(deps)`. Wszystko składa jedno miejsce: `createCore(env, overrides)` w `src/composition.ts` (ADR 0002). Testy podmieniają zależności bez mockowania modułów.
3. **Stan grafu.** Używaj `StateSchema` ze schematem Zod, a pole z reducerem opisz przez `ReducedValue` (np. `notes` w `src/graphs/ticket-triage/state.ts`). Nie używaj `Annotation`, `Annotation.Root` ani `MessagesAnnotation`: test architektury odrzuca je w `src/graphs/`.
4. **Bez własnego retry.** Ustaw `timeout` na modelu. Ponawianie i fallback są w stosie (`src/middleware/stack.ts`): `modelFallbackMiddleware` (gdy ustawiono `FALLBACK_MODEL`), `modelRetryMiddleware` (3 próby, `onFailure: "error"`) i `toolRetryMiddleware` (tylko `search_knowledge_base` i `get_ticket`, bez `AppError` i błędnych argumentów). Model agenta i model zapasowy mają w SDK `maxRetries: 0`. `loadEnv` odrzuca czasy, przy których 3 próby głównego modelu, 3 próby zapasowego i przerwy nie mieszczą się w `RUN_TIMEOUT_MS`. Między fallbackiem a ponawianiem stoi `CircuitBreaker` (`src/middleware/circuit-breaker.ts`): po `CIRCUIT_FAILURE_THRESHOLD` (domyślnie 3) nieudanych wywołaniach modelu z rzędu model nie jest wołany przez `CIRCUIT_OPEN_MS` (domyślnie 30000). Odpowiada wtedy model zapasowy, a bez niego klient od razu dostaje `UPSTREAM_UNAVAILABLE`; potem jedno wywołanie próbne sprawdza, czy dostawca wrócił. Porażka to wywołanie, które po wszystkich próbach skończyło się błędem 429, 5xx, błędem połączenia albo timeoutem modelu. Błędy 4xx poza 429 i przerwany bieg nie są porażką. Stan obwodu jest w pamięci procesu: każda instancja aplikacji ma własny.
5. **Kolejność middleware w `stack.ts`:**
   1. `runLimitResetMiddleware`
   2. `PiiRedaction` (`src/middleware/pii-redaction.ts`): `iban_pl` z NRB, `email`, `credit_card` (maska) i `phone_pl`
   3. `modelCallLimitMiddleware`, `toolCallLimitMiddleware`, `toolCallLimitMiddleware` dla `request_refund`
   4. `humanInTheLoopMiddleware`
   5. `RunTokenBudget` (`src/middleware/run-token-budget.ts`)
   6. `modelFallbackMiddleware`
   7. `CircuitBreaker` (`src/middleware/circuit-breaker.ts`)
   8. `modelRetryMiddleware`
   9. `ModelAttemptReset`
   10. `toolErrorSanitizerMiddleware`
   11. `toolRetryMiddleware`

   W `wrapModelCall` i `wrapToolCall` pierwsze middleware w tablicy jest najbardziej zewnętrzne, więc fallback obejmuje retry: główny model ma 3 próby, potem model zapasowy, a retry przed fallbackiem dawałby jedną próbę głównego modelu. `CircuitBreaker` stoi między nimi: liczy całe wywołania, a nie pojedyncze próby, a otwarty obwód głównego modelu od razu oddaje wywołanie zapasowemu. `RunTokenBudget` jest pierwszym middleware z `wrapModelCall`, czyli najbardziej zewnętrznym: po przekroczeniu `RUN_TOKEN_BUDGET` zwraca wiadomość zamiast wołać model, a to zatrzymanie nie przechodzi przez fallback, obwód ani ponawianie (sekcja 1.1). Ma tylko `wrapModelCall`, więc nie dodaje kroku grafu. Zwrócona wiadomość liczy się w `modelCallLimitMiddleware` jako wywołanie modelu biegu i wątku.

   `PiiRedaction` usuwa dane z ostatniej wiadomości pracownika i z nowych wyników narzędzi przed każdym wywołaniem modelu i zapisuje zredagowany tekst w stanie, więc historia rozmowy ma `[REDACTED_EMAIL]`. Podmienia tylko treść: wynik narzędzia zachowuje `artifact` (źródła cytatów) i `status`, a wiadomość pracownika `additional_kwargs`. Wbudowane `piiMiddleware` gubiło te pola (ustalenie 86 w `docs/plan-implementacji/ustalenia.md`). IBAN i NRB idą przed kartą, bo reguła karty trafiłaby w ich cyfry. Wzorce IBAN, NRB i telefonu są wspólne z `redactText` (`PII_PATTERNS` w `src/observability/redact.ts`). Middleware to jeden krok grafu na wywołanie modelu; domyślne `RECURSION_LIMIT=80` mieści 8 wywołań modelu z `modelRunLimit` (ustalenie 87).

   Stan w kodzie dla `conversationAgent` (`createSupportAgent` w `src/agents/support/support.agent.ts` i `createSupportMiddlewareStack` w `src/middleware/stack.ts`): `danglingToolCallsMiddleware`, `runLimitResetMiddleware`, `PiiRedaction`, `modelCallLimitMiddleware`, `toolCallLimitMiddleware`, `toolCallLimitMiddleware` dla `request_refund` (`runLimit: 1`), `humanInTheLoopMiddleware` w trybie `per_call`, `RunTokenBudget`, `modelFallbackMiddleware`, `CircuitBreaker`, `modelRetryMiddleware`, `ModelAttemptReset`, `toolErrorSanitizerMiddleware`, `toolRetryMiddleware`, `structuredAnswerRetryMiddleware`. Limity działają w `afterModel`, a HITL w `per_call` tylko w `wrapToolCall`, więc wywołanie zwrotu liczy się przed przerwaniem. HITL stoi przed `toolErrorSanitizerMiddleware`, bo w `wrapToolCall` pierwsze middleware jest najbardziej zewnętrzne i sanitizer nie widzi przerwania. `toolRetryMiddleware` stoi za sanitizerem: ponowienia widzą surowy błąd, a model tylko ostateczny `TOOL_ERROR`. `supportAgent` (`/v1/chat`) nie ma limitu zwrotu ani HITL; `RunTokenBudget` stoi w nim po `toolCallLimitMiddleware`.
6. **Każde wywołanie grafu lub agenta** dostaje `recursionLimit`, `thread_id` z `src/memory/thread-id.ts` oraz `runName`, `tags` i `metadata`.
7. **HITL wymaga dwóch rzeczy:** trwałego checkpointera (`PostgresSaver`) i endpointu wznowienia z autoryzacją.
8. **Testy importują kod produkcyjny.** Testy, które kopiują kod, nie wykrywają regresji.
9. **Dane wrażliwe nie trafiają do LangSmith.** Redaguj je przez `anonymizer` albo `hideInputs` / `hideOutputs`.
10. **Nazwy plików** w kebab-case z sufiksem roli: `.agent.ts`, `.tool.ts`, `.workflow.ts`, a w `src/api/` `.controller.ts`, `.service.ts` i `.module.ts`.
11. **Wersje zależności przypięte**, lockfile w repo, `.env` w `.gitignore`.
12. **Czat jest dla pracowników obsługi z rolą `support:agent`.** Akcje z efektem ubocznym sprawdzają uprawnienia w kodzie narzędzia, nie w prompcie. Role trafiają do narzędzi w kontekście biegu (`toolContextFor` w `src/tools/tool-context.ts`). Kontekst bez `roles` nie ma uprawnień. Studio daje biegowi kontekst domyślny bez ról (`studioDefaultContext` w `src/studio/studio-graphs.ts`), więc zwrot wymaga tam `roles` w kontekście biegu (sekcja 1.5).

---

## 3. Skąd brać wzorce

Ścieżki są względne do `~/code/langchain nauka/ksiażki/`.

| Element szablonu | Najlepsze źródło | Uwaga |
|---|---|---|
| `src/config/env.ts` | `langchainjs-app/src/config/environment.ts` | |
| HITL w `src/graphs/` | `langchainjs-app/src/graphs/hitl/` | Użyj `checkpointer`, nie `checkpointSaver`. |
| `src/memory/postgres.ts` | `langchainjs-app` (`PostgresSaver`) | Dodaj zamykanie puli połączeń. |
| `src/workflows/` + `src/domain/` | `production-ai-agent/src/workflows/` | |
| time travel (replay, fork) | `production-ai-agent/src/graphs/debugTimeTravel.ts` | |
| `traceable` na retrievalu i narzędziach | `production-ai-agent` | Dodaj redakcję. |
| `src/observability/langsmith.ts`, `.env.example` | `support-operations-agent` | |
| `src/agents/support/stream.ts` i `src/api/conversations/` (streaming) | `langchainjs-app/src/streaming/examples.ts` | |
| `evals/` | `langchainjs-app/src/evaluation/` | |

---

## 4. Czego tu nie ma celowo

- `utils/withBackoffRetry`: ponawianie jest wbudowane w modele i middleware LangChain.
- Płaskiego folderu z dziesiątkami grafów: każdy graf ma własny folder.
- `MemorySaver` w kodzie produkcyjnym: jest tylko w testach.

---

## 5. CI i przegląd PR

### 5.1. Workflow

- `ci.yml`, na `push` i PR do `main`:
  - `changes` sprawdza, czy zmiana dotyka czegoś poza `context/`, `docs/` i `*.md`. Przy samej dokumentacji pozostałe joby są pomijane przez `if:`, a pominięty job spełnia wymagany check.
  - `check`: `npm ci`, `npm audit --omit=dev --audit-level=high`, `typecheck`, `lint`, `test`, `build`, potem `npm ci --prefix tools/code-reviewer` i `npm run review:check`. Checkout ma `fetch-depth: 0`, bo test evali recenzenta buduje diff przypadków z historii repozytorium.
  - `evals`: tylko na PR, po zielonym `check`, gdy zmiana dotyka kodu agenta. Eksperyment `support-qa` w LangSmith z progiem (zadanie 8.3). Do ustawienia zmiennej repozytorium `EVALS_ENABLED=true` job kończy się na zielono z ostrzeżeniem. Szczegóły: `evals/README.md`.
- `review.yml`: job `ai-review` na każdym PR do `main` (`opened`, `synchronize`, `reopened`, `labeled`), bez filtrów ścieżek. Zasady bramki i etykiet: `CODE_REVIEW.md`, sekcja 5.
- `claude-review.yml`: doradczy przegląd Claude'a po dodaniu etykiety `claude-review`. Nie blokuje merge'a.
- `security.yml`, na PR do `main` i na `push` do `main`, bez filtrów ścieżek:
  - `sast`: CodeQL dla JS/TS i dla workflow Actions. Czerwony, gdy w repozytorium jest podatny wzorzec o wysokiej wadze.
  - `secret-scan`: Gitleaks na każdym commicie PR. Czerwony, gdy którykolwiek commit zawiera sekret.

  `secret-scan` biegnie zawsze. `sast` przy zmianie samych plików `.md` jest pomijany przez `if:` na jobie. Progi, wyjątki i procedura na czerwony check: sekcja 5.4.
- `mutation.yml`, na PR do `main`, bez filtrów ścieżek:
  - `changes` najpierw sprawdza, czy żadna wartość w `mutation-baseline.json` nie spadła względem `main`. Potem wybiera zmienione pliki PR (`base...head`), które są na liście `mutation-modules.txt`, a przy zmianie konfiguracji checku całą listę.
  - `mutation`: Stryker tylko na tych plikach, potem próg per plik z `mutation-baseline.json`. Tabela wyników trafia do podsumowania joba, także przy czerwonym checku.

  PR, który nie zmienia żadnego pliku z listy, pomija `mutation` przez `if:` na jobie. Pominięty job ma stan `skipped`, który spełnia wymagany check. Szczegóły: sekcja 5.5.
- `dependabot.yml`: raz w tygodniu PR tylko z lockfile dla korzenia, `tools/code-reviewer/` i `tools/code-reviewer/evals/`, bez majorów. Raz w miesiącu akcje GitHuba. Przebiegi Dependabota nie dostają sekretów Actions. PR npm zmieniają tylko lockfile, który wypada z diffu `ai-review`, więc check kończy się `skipped`. PR z akcjami zmieniają `.github/workflows/*.yml`, więc mają niepusty diff i potrzebują klucza (niżej).

Repozytorium jest publiczne, więc ruleset `main` jest wymuszany (w prywatnym repo na koncie osobistym GitHub go nie egzekwuje). Ruleset wymaga PR i checków `check`, `integration`, `ai-review`, `sast`, `secret-scan` i `mutation`, blokuje force push i usunięcie `main`, a lista bypass jest pusta. Każda zmiana idzie więc przez gałąź i PR, także zmiana właściciela. Check `mutation` jest wymagany od zmiany rulesetu, którą właściciel wykonuje po merge'u zmiany `mutation-testing` (krok 3 fazy 3 jej planu), a nie od samego merge'u. Do tej zmiany raportuje na PR, ale nie blokuje merge'a. Ruleset nie wymaga przeglądu Code Owners: właściciel jest jedynym współtwórcą, a autor nie może zatwierdzić własnego PR. `.github/CODEOWNERS` tylko dokumentuje, kto odpowiada za `.github/` i `tools/code-reviewer/`.

Sekrety repozytorium: `OPENROUTER_API_KEY` (recenzent, limit kredytu klucza to budżet przeglądów) i `CLAUDE_CODE_OAUTH_TOKEN` (`claude-review`). `OPENROUTER_API_KEY` dodaj też jako sekret Dependabota (Settings → Secrets and variables → Dependabot). Bez niego PR Dependabota z akcjami kończą się `error` i blokują merge. Z nim dostają prawdziwy przegląd. Etykiety `ai-cr:passed`, `ai-cr:failed`, `ai-cr:review` i `claude-review` muszą istnieć w repozytorium. Workflow tylko je dodają i zdejmują.

### 5.2. Bramka `ai-review`

- Job checkoutuje commit bazowy PR z `persist-credentials: false`. Głowę PR pobiera tylko jako obiekty git (`git fetch origin <head-sha>`), więc PR nie podmienia recenzenta, promptu, akcji ani zależności. Ten jeden `git fetch` dostaje `github.token` przez zmienne `GIT_CONFIG_*` (zostało z czasu, gdy repozytorium było prywatne; w publicznym fetch działa i bez tokenu). Token nie trafia do wiersza poleceń ani do `.git/config`.
- Diff pomija `context/`, `docs/`, `*.md`, trzy `package-lock.json` (korzeń, `tools/code-reviewer/`, `tools/code-reviewer/evals/`) i `tools/code-reviewer/evals/cases/*.yaml`. Ta sama lista jest w `CI_DIFF_PATHSPECS` w `tools/code-reviewer/evals/provider.ts`. Test w `tools/code-reviewer/tests/evals.test.ts` pilnuje, żeby się zgadzały.
- Wyniki:

  | Wynik | Kiedy | Etykieta | Check |
  |---|---|---|---|
  | `reviewed` | werdykt `pass` | `ai-cr:passed` | przechodzi |
  | `reviewed` | werdykt `fail` | `ai-cr:failed` | nie przechodzi |
  | `skipped` | pusty diff po wykluczeniach | brak | przechodzi |
  | `too-large` | diff ponad 200 000 znaków | `ai-cr:failed` | nie przechodzi |
  | `unreviewable` | plik źródłowy wygląda w diffie na binarny, zwykle przez bajt NUL. Usuń bajt. Prawdziwie binarny typ pliku dopisz najpierw na `main` do `BINARY_EXTENSIONS` w `tools/code-reviewer/config.ts`, potem scal `main` do gałęzi | `ai-cr:failed` | nie przechodzi |
  | `error` | błąd API albo sieci, limit 810 s, brak klucza, błędny wynik modelu | brak | nie przechodzi |

- Opis PR trafia do recenzenta przez zmienną środowiska. Linux ogranicza jedną zmienną do 128 KiB. Bardzo długi opis kończy się więc wynikiem `error` (fail closed). Skróć opis i dodaj etykietę `ai-cr:review`.
- Etykieta `ai-cr:review` nie powtarza przeglądu po `fail`. Gdy PR ma `ai-cr:failed`, a ostatni przegląd tego samego commita nie przeszedł, job odmawia i check nie przechodzi, bez wywołania modelu. Popraw kod i wypchnij zmianę. Po `error` etykiety `ai-cr:failed` nie ma, więc ponowienie działa.
- Poprawka recenzenta, promptu albo akcji trafia najpierw na `main` w osobnym PR, który ocenia jeszcze stary recenzent. Potem scal `main` do czekającej gałęzi i wypchnij zmianę. Sama etykieta zostawia stary commit bazowy.
- `pull_request` uruchamia wersję `review.yml` z PR. PR, który zmienia `.github/workflows/` albo `.github/actions/`, może więc zmienić bramkę. Taki PR właściciel czyta sam, a jego zielony check nie jest dowodem.

**Break-glass.** Gdy `ai-review` nie może przejść z powodów spoza PR (zepsuty recenzent na `main`, wyczerpany limit kredytu, długa awaria OpenRoutera, uzasadniony diff ponad 200 000 znaków), właściciel zdejmuje `ai-review` z rulesetu `main`, scala PR, przywraca check i sprawdza, że raportuje na następnym PR. Przy przywracaniu check musi zachować źródło GitHub Actions (`integration_id`). Bez niego każdy status o nazwie `ai-review` spełni wymaganie. Decyduje tylko właściciel. Agent nigdy sam nie zdejmuje checku, a werdykt `fail` nie jest powodem. Przed usunięciem `review.yml` najpierw zdejmij `ai-review` z rulesetu, bo wymagany check bez workflow nigdy nie zaraportuje.

### 5.3. Recenzent lokalnie

```
npm ci --prefix tools/code-reviewer
git diff main...HEAD | REVIEW_BASE_REF=main REVIEW_HEAD_REF=HEAD npm run --silent review
npm run review:check
```

- Klucz `OPENROUTER_API_KEY` pochodzi z `.env` w korzeniu albo z powłoki. Powłoka wygrywa. `REVIEWER_MODEL` zmienia model, a puste znaczy `z-ai/glm-5.1`.
- Na stdout jest tylko JSON `ReviewResult`. Na stderr są linie wywołań narzędzi i linia użycia (`model=… cost_usd=… tool_calls=N`). Kody wyjścia: 0 przegląd, 1 błąd, 2 pusty diff, 3 za duży diff, 4 diff nieczytelny.
- Bez `REVIEW_BASE_REF` i `REVIEW_HEAD_REF` recenzent ocenia sam diff, bez czytania repozytorium. Trzeba podać obie zmienne albo żadnej.
- `npm run review:check` sprawdza typy i testy pakietu, bez sieci i kluczy. Bramka korzenia (`npm run typecheck && npm run lint && npm test`) ich nie obejmuje.
- Evale: `npm ci --prefix tools/code-reviewer/evals`, potem `npm run evals:review`. Wymagają Node 22.22 lub nowszego i klucza. Są płatne i nie biegną w CI. Szczegóły: `tools/code-reviewer/evals/README.md`.

### 5.4. Skany bezpieczeństwa

Workflow `.github/workflows/security.yml` ma dwa niezależne joby. Każdy decyduje o wyniku własnym kodem wyjścia, bez udziału ustawień code scanning w GitHubie.

| Check | Narzędzie | Zakres | Czerwony, gdy |
|---|---|---|---|
| `secret-scan` | Gitleaks 8.30.1: reguły domyślne i reguła `url-embedded-credentials` (hasło w adresie URL) z `.github/gitleaks.toml` | Każdy commit PR (`base..head`), a po merge'u każdy commit pusha do `main`. Także diff commita scalającego (`--diff-merges=first-parent`) | Którykolwiek commit dodaje sekret, także gdy późniejszy commit go usuwa |
| `sast` | CodeQL 2.27.6 dla JS/TS i dla workflow Actions, domyślny zestaw zapytań | Całe repozytorium poza katalogami testów, także na PR (nie tylko linie z diffu) | Wynik ma `security-severity` 7.0 lub więcej albo, gdy zapytanie nie ma tej właściwości, poziom `error` |

- `secret-scan` zaczyna każdy przebieg od autotestu skanera na jednorazowym repozytorium z kluczami z `openssl rand`: klucz i hasło w adresie URL dodane i usunięte w następnym commicie oraz klucz dodany w commicie scalającym. Gdy skaner nie wykryje tej próbki, job jest czerwony, choć PR nie ma sekretu. Zepsuty jest wtedy obraz, konfiguracja albo flagi.
- `secret-scan` zawodzi bezpiecznie. Gitleaks 8.30.1 przy zakresie, którego git nie umie odczytać, loguje linię `ERR`, skanuje 0 commitów i kończy się kodem 0. Dlatego krok skanu najpierw sprawdza zakres przez `git rev-list` na runnerze, a po skanie jest czerwony przy każdej linii `ERR` albo `FTL` w logu Gitleaks, niezależnie od kodu wyjścia.
- `sast` zawodzi bezpiecznie. Jest czerwony także wtedy, gdy nie ma pliku SARIF, plik SARIF jest pusty albo nieczytelny, nie jest jednym dokumentem z co najmniej jednym runem i tablicą wyników w każdym runie, pochodzi z analizy zawężonej do diffu (paczka `codeql-action/pr-diff-range`), wynik wskazuje regułę, której nie ma w pliku SARIF, `security-severity` nie jest liczbą, plik wyjątków ma błędny kształt albo wyjątek nie pasuje do żadnego blokującego wyniku.
- Wyniki `sast` o niższej wadze są w podsumowaniu joba (zapytanie, waga, plik z linią, status) i nie blokują.
- PR albo push, który zmienia tylko pliki `.md` (README, CLAUDE.md, `docs/`, `context/`), pomija `sast`: job ma stan `skipped`, a to spełnia wymagany check. CodeQL nie analizuje Markdown, więc wynik byłby taki jak na `main`. Wystarczy jeden plik o innym rozszerzeniu, także w `docs/` albo `context/`, i `sast` biegnie. `secret-scan` biegnie zawsze, bo sekret w pliku `.md` też jest wyciekiem.

**Czego skany nie obejmują.**

- Katalogów testów w `sast`: `tests/` i `tools/code-reviewer/tests/` są poza skanem (`.github/codeql/codeql-config.yml`), więc podatny wzorzec w pliku testu nie blokuje PR. `secret-scan` nie ma takiego wyłączenia.
- Wyników o wadze poniżej 7.0, np. otwartego przekierowania (6.1).
- Klucza wklejonego w zwykłe zdanie, bez słowa kluczowego obok. Żadna reguła Gitleaks go nie zgłasza.
- PR z forka. Jego token ma tylko odczyt, więc wysyłka wyników CodeQL może się nie udać i `sast` będzie czerwony. Zmianę z forka właściciel przenosi na gałąź tego repozytorium, tak jak przy `ai-review`.
- Zmian przed wypchnięciem. Natywny secret scanning i push protection GitHuba są wyłączone, więc sekret jest wykrywany dopiero w wypchniętym commicie, gdy jest już publiczny.
- Miejsc z domyślnej globalnej allowlisty Gitleaks. `.github/gitleaks.toml` ma `useDefault = true`, więc dziedziczy ją razem z regułami, także dla `url-embedded-credentials`. Nie są skanowane: pliki binarne i graficzne, pliki z bajtem NUL, `node_modules/`, `package-lock.json` i inne lockfile (np. pole `resolved` z hasłem do rejestru), ścieżki z samym `gitleaks.toml` i wiadomości commitów. Globalny wzorzec `(?i)^true|false|null$` odrzuca też hasło, które zaczyna się od `true`, zawiera `false` albo kończy się na `null`.
- Części form hasła w adresie URL. Reguła `url-embedded-credentials` nie łapie hasła z `/` albo cudzysłowem, tokenu w samej nazwie użytkownika (`https://TOKEN@host`) ani `password=` w parametrze zapytania.
- Zakresu pusha do `main`, którego przebieg GitHub anulował w kolejce. Grupa concurrency trzyma jeden oczekujący przebieg: gdy trzeci push przychodzi, kiedy jeden przebieg trwa, a drugi czeka, drugi jest anulowany i jego commity nie są skanowane na `main`. Na PR te same commity przeszły już `secret-scan`.

Reguła hasła w URL nie ma progu entropii. Przykładowy adres w dokumentacji ze zwykłym słowem w miejscu hasła (np. `password`) daje czerwony `secret-scan`: w miejscu hasła pisz `<hasło>`.

**Wyjątki.** Własne wyjątki repozytorium są tylko w `.github/` i każdy ma powód. Poza nimi działa domyślna globalna allowlista Gitleaks (wyżej, „Czego skany nie obejmują”). Komentarz wyciszający w kodzie (`gitleaks:allow`, komentarze CodeQL) nie zdejmuje blokady. PR z wyjątkiem zmienia `.github/`, więc właściciel czyta go sam.

| Plik | Kiedy | Wpis |
|---|---|---|
| `.github/codeql/allowlist.json` | Jedno znalezisko `sast`, które nie jest podatnością | Obiekt z dokładnie pięcioma polami: niepuste teksty `rule` (identyfikator zapytania), `path` (plik), `lineHash` (odcisk linii) i `reason` (powód po angielsku; podsumowanie joba pokazuje go przy wyniku) oraz `sources`, posortowana lista różnych ścieżek z `relatedLocations` wyniku (pliki, z których pochodzą dane) |
| `.github/gitleaks.toml` | Ciąg, który nie jest sekretem i zostaje w plikach | Wzorzec z powodem w polu `description`: `[[rules.allowlists]]` pod regułą z tego pliku albo `[[allowlists]]` z `targetRules` dla reguły domyślnej |
| `.github/.gitleaksignore` (jeszcze nie istnieje, powstaje przy pierwszym odcisku) | Jedno znalezisko: klucz, który jest już wymieniony i usunięty z plików | Wiersz `Fingerprint` z logu joba (`<commit>:<plik>:<reguła>:<linia>`), z powodem w komentarzu `#` nad nim |

- **Wyjątek SAST dotyczy jednego znaleziska i jego źródeł.** Pasuje, gdy zgadzają się cztery pola: `rule`, `path`, `lineHash` i `sources`. Zmiana treści linii zmienia odcisk i unieważnia wyjątek. Nowy plik, z którego dane docierają do wyjątkowanej linii, zmienia `sources`: wyjątek przestaje pasować i wynik blokuje, a błąd joba podaje `lineHash` i `sources` wyniku. Nowy przepływ z pliku, który już jest w `sources`, nadal pasuje do wpisu: tę lukę zamyka tylko przegląd człowieka. Dziś jest jeden wpis: `js/insufficient-password-hash` w `src/api/common/auth/safe-compare.ts`, ze źródłem `src/api/common/auth/api-key-identity.guard.ts`.
- **Skąd wziąć `lineHash`.** Podsumowanie czerwonego joba pokazuje zapytanie, wagę i plik z linią, ale nie odcisk. Odcisk to pole `partialFingerprints.primaryLocationLineHash` wyniku w pliku SARIF (`sources` to ścieżki z jego `relatedLocations`), a workflow nie zapisuje tego pliku jako artefaktu. Odczytaj go z lokalnego przebiegu CodeQL w tej samej wersji CLI (paczka z wydania `codeql-bundle-v2.27.6` repozytorium `github/codeql-action`), w czystym klonie gałęzi:

  ```
  codeql database create /tmp/codeql-db --language=javascript-typescript --build-mode=none \
    --codescanning-config=.github/codeql/codeql-config.yml
  codeql database analyze /tmp/codeql-db codeql/javascript-queries:codeql-suites/javascript-code-scanning.qls \
    --format=sarif-latest --output=/tmp/codeql.sarif
  jq -r '.runs[].results[] | [.ruleId, .locations[0].physicalLocation.artifactLocation.uri, .partialFingerprints.primaryLocationLineHash, ([.relatedLocations[]?.physicalLocation.artifactLocation.uri] | unique | tojson)] | @tsv' /tmp/codeql.sarif
  ```

  Dla znaleziska w workflow Actions: `--language=actions` i zestaw `codeql/actions-queries:codeql-suites/actions-code-scanning.qls`.

- **Wyjątek SAST, który nie pasuje do żadnego blokującego wyniku, kończy `sast` błędem.** PR, który naprawia albo zmienia wyjątkowaną linię albo jej źródła, usuwa albo aktualizuje wpis w tym samym PR. Wpis, który pasuje tylko do wyniku poniżej progu, też jest błędem: usuń go. Ten sam błąd na PR, który nie dotyka wyjątkowanego pliku, znaczy, że analiza znów widzi tylko diff: sprawdź `CODEQL_ACTION_DIFF_INFORMED_QUERIES` w `security.yml`.
- **`.github/gitleaks.toml` ma dziś trzy wyjątki**, wszystkie pod regułą `url-embedded-credentials`: symbole zastępcze w miejscu hasła (`<hasło>`, `${VAR}` i `$VAR` z wielkich liter, cyfr i `_`; hasło, które tylko zaczyna się od `$`, jest zgłaszane), lokalną bazę deweloperską `agent:agent@localhost` i jedno wejście testu CORS w `tests/unit/config/env.test.ts`.
- **Trwały wyjątek sekretów idzie do `.github/gitleaks.toml`, nie do `.github/.gitleaksignore`.** Odcisk zawiera SHA commita, więc nie obejmuje tej samej linii w innym commicie. Diff scalenia `main` do gałęzi pokazuje też zmiany przyniesione z `main`: ciąg, który został w plikach, wraca wtedy jako nowe znalezisko w commicie scalającym. Odcisk służy więc tylko kluczowi, który jest wymieniony i usunięty z plików.
- **`.gitleaksignore` w korzeniu repozytorium nic nie wycisza.** Skan czyta katalog `.git`, a nie drzewo robocze, i bierze odciski tylko z `.github/.gitleaksignore`.

**O merge'u decyduje `sast`**, a nie check „CodeQL” ani alerty w zakładce Security. Check „CodeQL”, który GitHub dodaje do PR z wyników code scanning, patrzy tylko na linie z diffu i nie jest wymagany. Wyjątek z `.github/codeql/allowlist.json` nie zamyka alertu w GitHubie, a odrzucenie alertu nie zdejmuje blokady `sast`. Alert dla wyjątkowanego znaleziska właściciel odrzuca ręcznie, z tym samym powodem.

**Czerwony `secret-scan`.** Log joba pokazuje regułę, plik, commit i odcisk (`Fingerprint`) każdego znaleziska. Sam sekret jest w logu zamaskowany.

1. Najpierw wymień klucz u dostawcy. Repozytorium jest publiczne, więc klucz z wypchniętego commita jest ujawniony, także po usunięciu pliku i po przepisaniu gałęzi.
2. Usuń klucz z plików.
3. Potem jedno z dwojga: przepisz historię gałęzi PR tak, żeby żaden jej commit nie zawierał klucza (ruleset blokuje force push tylko na `main`), albo dopisz odcisk znaleziska do `.github/.gitleaksignore`. Odcisk zawiera SHA commita, więc działa na `main` tylko po merge'u, który zachowuje commity PR (merge commit). Po squash albo rebase commit na `main` ma nowy SHA i push do `main` jest czerwony: wtedy przepisz historię gałęzi.

Fałszywy alarm (ciąg, który nie jest sekretem) dostaje wzorzec w `.github/gitleaks.toml`, bez wymiany klucza.

**Skan lokalny.** To samo wywołanie co w jobie: ten sam obraz z digestem, te same flagi i katalog `.git` jako cel. Repozytorium jest montowane tylko do odczytu, a `safe.directory` idzie przez zmienne `GIT_CONFIG_*`. Uruchom w korzeniu klonu, po `git fetch origin main`:

```
docker run --rm \
  -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0='*' \
  -v "$PWD:/workspace:ro" \
  ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f \
  git --config=/workspace/.github/gitleaks.toml --gitleaks-ignore-path=/workspace/.github \
  --ignore-gitleaks-allow --redact --no-banner --verbose --no-color \
  --log-opts="--diff-merges=first-parent origin/main..HEAD" /workspace/.git
```

- Skanuje commity z `origin/main..HEAD`, czyli te, które zobaczy check na PR. Zmian bez commita nie widzi.
- Najpierw sprawdź zakres: `git rev-list --count origin/main..HEAD`. Gdy git go nie odczyta (np. bez `git fetch`), Gitleaks skanuje 0 commitów i kończy się kodem 0.
- Kod wyjścia 1 znaczy znalezisko albo błąd skanu. Kod 0 znaczy brak znalezisk tylko wtedy, gdy log nie ma linii `ERR` ani `FTL`.

**Wersje.**

- **CodeQL.** Wersję CLI i zapytań wyznacza przypięta wersja `github/codeql-action` w `security.yml` (v4.39.6 daje CLI 2.27.6), bo krok `init` ma `tools: linked`. Bez tego wejścia akcja bierze najnowsze CLI włączone flagą GitHuba, więc zapytania mogłyby się zmienić bez PR. Podbija ją Dependabot w comiesięcznym PR z akcjami. Taki PR może przynieść nowe zapytania i nowe znaleziska w starym kodzie: rozwiązaniem jest poprawka albo wyjątek w tym samym PR. Może też zmienić sposób liczenia `lineHash` albo przełącznik `CODEQL_ACTION_DIFF_INFORMED_QUERIES`. W obu przypadkach `sast` jest czerwony z błędem niepasującego wyjątku: w pierwszym zaktualizuj wpis, w drugim sprawdź w źródłach nowej wersji akcji, jak wyłączyć analizę ograniczoną do diffu.
- **Gitleaks.** Dependabot nie podbija obrazu. Nową wersję wpisuje się ręcznie w `GITLEAKS_IMAGE` w `security.yml`, tag i digest razem, i w poleceniu skanu lokalnego wyżej. Digest pokazuje `docker buildx imagetools inspect ghcr.io/gitleaks/gitleaks:<tag>`. Po zmianie obrazu sprawdź listę słów stopu reguły `generic-api-key` w komentarzu nad krokiem autotestu.

**Break-glass.** Zasady są te same co dla `ai-review` (sekcja 5.2). Gdy `sast` albo `secret-scan` nie może przejść z powodów spoza PR (np. niedostępny obraz Gitleaks albo niedostępna paczka CodeQL), właściciel zdejmuje ten check z rulesetu `main`, scala PR, przywraca check ze źródłem GitHub Actions (`integration_id`) i sprawdza, że raportuje na następnym PR. Decyduje tylko właściciel. Agent nigdy sam nie zdejmuje checku, a znalezisko nie jest powodem: od niego jest poprawka kodu, wymiana klucza albo wyjątek z powodem. Przed usunięciem `security.yml` najpierw zdejmij oba checki z rulesetu.

### 5.5. Testy mutacyjne

Zielone testy nie mówią, czy wykryłyby błąd w kodzie. Stryker (StrykerJS 10.1.1 z runnerem Vitest) wprowadza do kodu drobne zmiany, czyli mutanty: odwraca warunek, zmienia operator, usuwa instrukcję. Dla każdego mutanta uruchamia testy jednostkowe, które go pokrywają. Mutant jest zabity (Killed albo Timeout), gdy któryś test jest czerwony, a przeżywa (Survived albo NoCoverage), gdy wszystkie są zielone. Mutation score pliku to odsetek zabitych mutantów: (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage) × 100. Mutanty statyczne (kod wykonywany przy ładowaniu modułu) są pominięte (`ignoreStatic: true`).

- **Lista modułów.** Mutowane są tylko kluczowe moduły z `mutation-modules.txt`: domena, zatwierdzenia zwrotów, metryki i zużycie, budżety. Wiersz z `/` na końcu to katalog z plikami `*.ts` na dowolnej głębokości. Pliki `*.test.ts` nigdy nie pasują. Reguły listy i progów są w jednym miejscu, `scripts/mutation-modules.mjs`, z którego korzystają `stryker.config.mjs` i oba joby `mutation.yml`.
- **Lokalnie.** `npm run test:mutation` mutuje całą listę. Pełny przebieg trwa około 67 minut na 8 rdzeniach. `npm run test:mutation -- --mutate <plik>[,<plik>]` mutuje tylko podane pliki, tak jak check w PR, np. `npm run test:mutation -- --mutate src/domain/usage-day.ts` trwa około półtorej minuty. Raport JSON trafia do `reports/mutation/mutation.json`, a `node scripts/mutation-modules.mjs --check reports/mutation/mutation.json` pokazuje tabelę z progami i kończy się kodem 1, gdy plik jest poniżej progu. Stryker uruchamia tylko testy jednostkowe (`vitest.stryker.config.ts`), bez Dockera.
- **Progi.** Bramką jest próg per plik: wynik bazowy z `mutation-baseline.json` minus 5 punktów (`MARGIN` w `scripts/mutation-modules.mjs`). Globalny `break: 55` w `stryker.config.mjs` jest tylko bezpiecznikiem na cały przebieg: najniższy próg per plik (wynik bazowy minus 5, tylko pliki z ważnymi mutantami) zaokrąglony w dół do 5 punktów, więc nigdy nie jest ostrzejszy od progu per plik. Pomiar bazowy: `context/changes/mutation-testing/reviews/mutation-baseline.md` (po archiwizacji w `context/archive/`). Wyniki bazowe i `break` zmieniają się tylko w górę. PR, który poprawia testy, podnosi wynik bazowy pliku w tym samym PR. Nowy plik na liście dostaje wpis bazowy w tym samym PR. Plik bez ważnych mutantów (dziś `src/domain/triage.ts`, same mutanty statyczne) ma wynik `n/a` i wartość bazową `0`. `--check` przepuszcza wynik `n/a` tylko przy wartości bazowej `0`. Odrzuca plik bez wpisu bazowego, plik z wynikiem `n/a` i dodatnią wartością bazową oraz plik z `--files`, którego nie ma w raporcie.
- **Wartości bazowe tylko w górę, pilnowane w CI.** Job `changes` porównuje `mutation-baseline.json` z wersją z `main` (`node scripts/mutation-modules.mjs --compare-baseline <plik>`). Check jest czerwony, gdy któraś wartość spadła albo zniknął wpis pliku, który wciąż jest na liście. Gdy na `main` nie ma jeszcze `mutation-baseline.json`, nie ma czego porównać. Wpis pliku usuniętego z listy może zniknąć.
- **Cała lista przy zmianie konfiguracji.** PR, który zmienia `mutation-baseline.json`, `stryker.config.mjs`, `vitest.stryker.config.ts`, `vitest.config.ts` (wspólne ustawienia testów), `mutation-modules.txt`, `scripts/mutation-modules.mjs`, `package-lock.json` albo `.github/workflows/mutation.yml` (`TRIGGER_PATHS` w `scripts/mutation-modules.mjs`), mutuje całą listę, a nie tylko zmienione pliki. Taki przebieg trwa ponad godzinę, więc może trafić na limit czasu joba. Zmiana samych testów, bez zmiany pliku z listy, nadal nie uruchamia checku.
- **Czerwony `mutation`.** Tabela w podsumowaniu joba pokazuje wynik, wartość bazową i próg każdego zmienionego pliku. Uruchom lokalnie `npm run test:mutation -- --mutate <plik>` i w raporcie (`reports/mutation/`) znajdź mutanty Survived i NoCoverage. Dopisz test, który zabija mutanta. Progu ani wartości bazowej nie obniżaj.
- **Fałszywe Survived.** Przez otwarte błędy Strykera zabity mutant może wyjść jako Survived: `stryker-js#6335` (wyścig przy `bail` w Vitest; obejście `disableBail: true` jest w `stryker.config.mjs`) i `stryker-js#6146` (przebieg mutanta z 0 testów daje Survived; poprawka czeka w otwartym PR). Gdy mutant przeżywa, a pokrywający go test powinien go zabić, wprowadź tę mutację ręcznie w kodzie i uruchom ten test. Czerwony test znaczy fałszywe Survived: uruchom check ponownie (Re-run jobs) i nie zmieniaj progu. Zielony test znaczy prawdziwą lukę: dopisz test.
