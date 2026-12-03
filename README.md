# langchain-agent-template

Szkielet repozytorium dla agentów w TypeScript na LangChain v1, LangGraph i LangSmith.

Stan: struktura folderów i pliki konfiguracyjne. Kodu aplikacji jeszcze nie ma. Puste foldery zawierają `.gitkeep`.

Docelowy stos: `langchain` 1.x, `@langchain/core` 1.x, `@langchain/langgraph` 1.x, `langsmith`, Zod 4, TypeScript strict, ESM, Node 22 lub nowszy.

Struktura wynika z analiz w folderze `docs/`:

- `docs/PLAN-IMPLEMENTACJI.md`: specyfikacja i plan zadań. Odrzucone pozycje są w `docs/REJECTED.md`, a pytania do decyzji w `docs/TO-BE-DISCUSSED.md`.
- `docs/PORÓWNANIE-TRZECH-REPO.md`: `langchainjs-app`, `production-ai-agent` i `support-operations-agent`.
- `docs/LANGGRAPH-I-LANGSMITH.md`: użycie LangGraph i LangSmith w tych trzech repozytoriach.
- `docs/adr/`: decyzje architektoniczne. `0001`: NestJS w `src/api/` w jednym pakiecie.
- `docs/archive/`: wcześniejsze analizy, których wnioski są już w planie, w `REJECTED.md` albo w `TO-BE-DISCUSSED.md` (lista w `docs/archive/README.md`).

---

## 1. Struktura

Pliki konfiguracyjne w katalogu głównym już istnieją. Pliki w `src/`, `tests/`, `evals/` i `scripts/` to plan.

```
langchain-agent-template/
├─ package.json              # wersje przypięte (bez "latest"), "type": "module", engines node>=22
├─ package-lock.json         # lockfile w repo (npm ci w CI)
├─ .nvmrc                    # 22
├─ tsconfig.json             # strict, NodeNext, noUncheckedIndexedAccess; typecheck całego repo
├─ tsconfig.build.json       # build tylko z src/ do dist/
├─ biome.json                # lint i format
├─ vitest.config.ts
├─ langgraph.json            # grafy widoczne w `langgraph dev` i LangGraph Studio
├─ docker-compose.yml        # postgres + pgvector
├─ .env.example              # LANGSMITH_TRACING=false, puste klucze, MODEL=provider:model
├─ .gitignore                # .env, dist, coverage
├─ .github/workflows/ci.yml  # typecheck → lint → test → evals (bramka)
├─ docs/adr/                 # krótkie decyzje architektoniczne
│
├─ src/
│  ├─ index.ts               # bootstrap: env → container → server, graceful shutdown
│  ├─ container.ts           # composition root: model, checkpointer, store i adaptery tworzone raz
│  │
│  ├─ config/
│  │  ├─ env.ts              # Zod + superRefine (klucz LangSmith wymagany, gdy tracing=true)
│  │  └─ startup-summary.ts  # log konfiguracji bez sekretów
│  │
│  ├─ models/
│  │  └─ create-chat-model.ts   # initChatModel("provider:model", { timeout, maxRetries })
│  │
│  ├─ agents/
│  │  └─ <name>/             # jeden agent = jeden folder
│  │     ├─ <name>.agent.ts     # createAgent({ model, tools, middleware, responseFormat, checkpointer })
│  │     ├─ <name>.prompt.ts
│  │     ├─ <name>.schema.ts    # toolStrategy(schema): ponawia przy błędnym structured output
│  │     └─ <name>.tools.ts     # lista narzędzi tego agenta
│  │
│  ├─ middleware/
│  │  ├─ stack.ts            # standardowy stos z jawną kolejnością (zasada 5)
│  │  ├─ guardrails.ts       # własne createMiddleware
│  │  └─ trim-messages.ts    # trimMessages w beforeModel
│  │
│  ├─ tools/
│  │  └─ <name>.tool.ts      # tool() + Zod, fabryka z deps, bez zmiennych globalnych
│  │
│  ├─ graphs/
│  │  └─ <name>/             # jeden graf = jeden folder
│  │     ├─ state.ts         # stan w Zod albo Annotation z jawnym reducer
│  │     ├─ nodes/           # jeden węzeł = jeden plik, fabryka z deps
│  │     ├─ routing.ts       # funkcje dla addConditionalEdges i Command
│  │     └─ graph.ts         # budowa grafu + compile({ checkpointer, store })
│  │
│  ├─ workflows/             # Functional API (entrypoint / task) nad domain/
│  ├─ domain/                # czysta logika biznesowa, bez importów LangChain
│  ├─ ports/                 # interfejsy: TicketService, Retriever, AuditLog, Clock
│  ├─ adapters/              # implementacje portów: baza, HTTP, vector store
│  │
│  ├─ retrieval/
│  │  ├─ retriever.ts        # adapter portu Retriever
│  │  ├─ query-transforms.ts # rewrite, multi-query
│  │  ├─ fusion.ts           # RRF
│  │  ├─ quality-gate.ts     # próg score; przy słabym kontekście odpowiedź "nie wiem"
│  │  └─ citations.ts        # walidacja cytowań
│  ├─ ingestion/             # loaders, splitters, deduplikacja, record manager (@langchain/classic)
│  │
│  ├─ memory/
│  │  ├─ checkpointer.ts     # PostgresSaver + setup() + close(); MemorySaver tylko w testach
│  │  ├─ store.ts            # BaseStore: pamięć długoterminowa
│  │  └─ thread-id.ts        # `${tenantId}:${userId}:${conversationId}` + walidacja
│  │
│  ├─ observability/
│  │  ├─ langsmith.ts        # konfiguracja, anonymizer, hideInputs, hideOutputs
│  │  ├─ redact.ts           # HMAC-SHA256, nie 32-bitowy hash
│  │  └─ logger.ts           # pino, requestId, threadId
│  │
│  ├─ http/
│  │  ├─ server.ts
│  │  ├─ routes/
│  │  │  ├─ chat.route.ts    # SSE + AbortController, streamMode updates / messages / custom
│  │  │  └─ resume.route.ts  # Command({ resume }) + sprawdzenie uprawnień
│  │  ├─ middleware/         # auth, Idempotency-Key, error handler
│  │  └─ schemas.ts          # Zod dla body i query
│  │
│  └─ errors/                # AppError + mapowanie na kody HTTP
│
├─ tests/
│  ├─ unit/                  # domain, tools, middleware, routing
│  ├─ graph/                 # FakeListChatModel + MemorySaver: ścieżki grafu, interrupt → resume
│  ├─ integration/           # Postgres (testcontainers)
│  ├─ fakes/                 # fałszywe adaptery portów
│  └─ fixtures/
│
├─ evals/
│  ├─ datasets/              # *.jsonl, źródło prawdy w repo
│  ├─ evaluators/            # źródła RAG, trajektoria narzędzi, groundedness, LLM-as-judge
│  ├─ run-evals.ts           # evaluate()
│  └─ thresholds.ts          # progi dla bramki w CI
│
└─ scripts/
   ├─ db-setup.ts            # checkpointer.setup(), migracje
   ├─ ingest.ts
   └─ sync-dataset.ts        # jsonl → dataset w LangSmith
```

### 1.1. Uruchomienie

```
cp .env.example .env
npm ci
npm run db:up
npm run typecheck && npm run lint && npm test
```

Skrypty `dev`, `start`, `db:setup`, `evals` i `langgraph:dev` zadziałają dopiero, gdy powstaną pliki, które uruchamiają. Pliki `.env` są ładowane przez `--env-file`, bez pakietu `dotenv`.

---

## 2. Zasady

1. **Kierunek zależności.** `http` zależy od `agents`, `graphs` i `workflows`. Te zależą od `domain` i `ports`. `domain` nie importuje niczego. `adapters` implementują `ports`.
2. **Fabryki zamiast singletonów.** Agent, graf, węzeł i narzędzie to funkcje `createX(deps)`. Wszystko składa jedno miejsce: `src/container.ts`. Testy podmieniają zależności bez mockowania modułów.
3. **Stan grafu.** Używaj stanu w Zod albo `Annotation` z jawnym reducerem. Nie używaj `Annotation({ default })` bez `reducer`: LangGraph tworzy wtedy kanał `LastValue` i ignoruje wartość domyślną.
4. **Bez własnego retry.** Ustaw `timeout` na modelu. Ponawianie i fallback dają `modelRetryMiddleware`, `modelFallbackMiddleware` i `toolRetryMiddleware`.
5. **Kolejność middleware w `stack.ts`:**
   1. `piiMiddleware`
   2. przycinanie wiadomości lub `summarizationMiddleware`
   3. `modelCallLimitMiddleware`, `toolCallLimitMiddleware`
   4. `modelRetryMiddleware`
   5. `modelFallbackMiddleware`
   6. `toolRetryMiddleware`
   7. `humanInTheLoopMiddleware`
6. **Każde wywołanie grafu lub agenta** dostaje `recursionLimit`, `thread_id` z `memory/thread-id.ts` oraz `runName`, `tags` i `metadata`.
7. **HITL wymaga dwóch rzeczy:** trwałego checkpointera (`PostgresSaver`) i endpointu wznowienia z autoryzacją.
8. **Testy importują kod produkcyjny.** Testy, które kopiują kod, nie wykrywają regresji.
9. **Dane wrażliwe nie trafiają do LangSmith.** Redaguj je przez `anonymizer` albo `hideInputs` / `hideOutputs`.
10. **Nazwy plików** w kebab-case z sufiksem roli: `.agent.ts`, `.tool.ts`, `.route.ts`.
11. **Wersje zależności przypięte**, lockfile w repo, `.env` w `.gitignore`.

---

## 3. Skąd brać wzorce

Ścieżki są względne do `~/code/langchain nauka/ksiażki/`.

| Element szablonu | Najlepsze źródło | Uwaga |
|---|---|---|
| `src/config/env.ts` | `langchainjs-app/src/config/environment.ts` | |
| HITL w `src/graphs/` | `langchainjs-app/src/graphs/hitl/` | Użyj `checkpointer`, nie `checkpointSaver`. |
| `src/memory/checkpointer.ts` | `langchainjs-app` (`PostgresSaver`) | Dodaj zamykanie puli połączeń. |
| `src/workflows/` + `src/domain/` | `production-ai-agent/src/workflows/` | |
| time travel (replay, fork) | `production-ai-agent/src/graphs/debugTimeTravel.ts` | |
| `traceable` na retrievalu i narzędziach | `production-ai-agent` | Dodaj redakcję. |
| `src/observability/langsmith.ts`, `.env.example` | `support-operations-agent` | |
| `src/http/routes/chat.route.ts` (streaming) | `langchainjs-app/src/streaming/examples.ts` | |
| `evals/` | `langchainjs-app/src/evaluation/` | |

---

## 4. Czego tu nie ma celowo

- `utils/withBackoffRetry`: ponawianie jest wbudowane w modele i middleware LangChain.
- Płaskiego folderu z dziesiątkami grafów: każdy graf ma własny folder.
- `MemorySaver` w kodzie produkcyjnym: jest tylko w testach.
