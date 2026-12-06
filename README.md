# langchain-agent-template

Szkielet repozytorium dla agentów w TypeScript na LangChain v1, LangGraph i LangSmith.

Stan: struktura folderów i pliki konfiguracyjne. Kodu aplikacji jeszcze nie ma. Puste foldery zawierają `.gitkeep`.

Docelowy stos: `langchain` 1.x, `@langchain/core` 1.x, `@langchain/langgraph` 1.x, `langsmith`, Zod 4, TypeScript strict, ESM, Node 22 lub nowszy.

Struktura wynika z analiz w folderze `docs/`:

- `docs/plan-implementacji/`: specyfikacja i plan zadań. Odrzucone pozycje są w `docs/REJECTED.md`, a pytania do decyzji w `docs/TO-BE-DISCUSSED.md`.
- `docs/PORÓWNANIE-TRZECH-REPO.md`: `langchainjs-app`, `production-ai-agent` i `support-operations-agent`.
- `docs/LANGGRAPH-I-LANGSMITH.md`: użycie LangGraph i LangSmith w tych trzech repozytoriach.
- `docs/adr/`: decyzje architektoniczne. `0001`: NestJS w `src/api/` w jednym pakiecie.
- `docs/archive/`: wcześniejsze analizy, których wnioski są już w planie, w `REJECTED.md` albo w `TO-BE-DISCUSSED.md` (lista w `docs/archive/README.md`).

---

## 1. Struktura

Pliki konfiguracyjne w katalogu głównym, `.github/` i `tools/code-reviewer/` już istnieją. Pliki w `src/`, `tests/`, `evals/` i `scripts/` to plan.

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
├─ .github/workflows/ci.yml  # changes → check: audit, typecheck, lint, test, build, review:check (sekcja 5)
├─ .github/workflows/review.yml         # wymagany check ai-review (recenzent z commita bazowego)
├─ .github/workflows/claude-review.yml  # doradczy przegląd Claude'a na etykietę claude-review
├─ .github/actions/ai-reviewer/         # akcja composite: npm ci i CLI recenzenta
├─ .github/dependabot.yml   # lockfile korzenia i pakietów recenzenta, akcje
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
├─ scripts/
│  ├─ db-setup.ts            # checkpointer.setup(), migracje
│  ├─ ingest.ts
│  └─ sync-dataset.ts        # jsonl → dataset w LangSmith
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

Skrypty `dev`, `start`, `db:setup`, `evals` i `langgraph:dev` zadziałają dopiero, gdy powstaną pliki, które uruchamiają. Pliki `.env` są ładowane przez `--env-file`, bez pakietu `dotenv`.

Z `PERSISTENCE=postgres` (wartość domyślna) tickety i ich zwroty są w tabelach `tickets` i `ticket_refunds`. Po `npm run db:setup` wstaw tickety przykładowe tenanta `SEED_TENANT_ID` (domyślnie `t1`):

```
npm run db:setup
npm run db:seed
```

`db:seed` wypisuje `{ "inserted": n }`, czyli liczbę nowych ticketów. Drugie uruchomienie niczego nie dubluje. Z `PERSISTENCE=memory` te same tickety są w pamięci (`src/adapters/seed-tickets.ts`).

Zmienne zwrotów (kwoty w groszach, 1 zł = 100):

- `REFUND_AUTO_APPROVE_LIMIT_MINOR`, domyślnie `10000`: zwrot do tej kwoty wykonuje się bez zatwierdzenia, ale tylko wtedy, gdy pracownik sam podał kwotę i ticket (sekcja 1.4).
- `REFUND_MAX_AMOUNT_MINOR`, domyślnie `100000`: większego zwrotu nie zapisze nikt, także po zatwierdzeniu (`EXCEEDS_MAX_AMOUNT`).

Aplikacja nie wystartuje, gdy limit automatycznego zwrotu jest większy niż maksimum albo gdy któraś z tych wartości przekracza `2147483647` (kolumny `integer` w Postgresie).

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
     -H "content-type: application/json" -d '{"message":"Ile mam dni na zwrot towaru?"}'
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

Wynik to `{ "conversationId", "messages", "pendingApprovals": [{ "interruptId", "toolName", "args", "description", "allowedDecisions", "ticketNow": { "status", "remainingMinor" } }] }`. `description` opisuje ticket w chwili propozycji, a `ticketNow` w chwili odczytu. `args.reason` jest zredagowany (`redactText`), także w odpowiedzi `awaiting_approval`. Rozmowa bez zapisanego stanu daje `404 NOT_FOUND`.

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
- Odrzucenie bez `message` wysyła modelowi `defaultRejectMessage`. Druga próba zwrotu w tym samym biegu jest zablokowana (jedno `request_refund` na bieg), a odpowiedź dostaje `TOOL_CALL_LIMIT` i `needsHuman: true`. Tura zakończona innym błędem narzędzia dostaje ten sam tekst z ostrzeżeniem `TOOL_ERROR`.
- Powtórzenie z tym samym kluczem zwraca tę samą odpowiedź bez wywołania modelu. Nowy klucz po decyzji albo nieznane `interruptId` dają `409 NO_PENDING_APPROVAL`. Z dwóch równoległych decyzji jedna dostaje `409 THREAD_BUSY` albo `409 NO_PENDING_APPROVAL`. Zwrot wykonuje się raz.
- Nowa wiadomość w rozmowie z czekającym zatwierdzeniem daje `409 APPROVAL_PENDING` jako JSON, bez otwarcia SSE i bez wywołania modelu.

Zwrot zapisuje `recordRefund` (`src/ports/ticket-repository.ts`). Sprawdza on reguły w chwili zapisu: status ticketu, pozostałą kwotę i `REFUND_MAX_AMOUNT_MINOR`. W Postgresie robi to w jednej transakcji z `SELECT … FOR UPDATE`, w której zapisuje też wpis `refund.executed` w `audit_events`: zwrot i jego wpis powstają razem albo wcale. Identyfikator zwrotu to `rf_` i 32 znaki SHA-256 z `<thread_id>:<identyfikator wywołania>` (`refundIdFor`), więc ponowienie tego samego wywołania zwraca zapisany wynik zamiast drugiego zwrotu, a powtórzony przez dostawcę identyfikator wywołania w innej rozmowie daje inny zwrot. Ten sam identyfikator z inną kwotą daje `REFUND_REJECTED reason=REFUND_ID_CONFLICT`. Model dostaje `REFUND_EXECUTED remaining=<n>` albo `REFUND_REJECTED reason=<powód>`. Odpowiedź, która mówi o wykonanym zwrocie bez `REFUND_EXECUTED` w turze, dostaje `UNBACKED_REFUND_CLAIM` i `needsHuman: true`.

Audyt: `approval.decided` dla każdej decyzji, która doszła do wznowienia, i dla edycji pola spoza `editableArgs`. `outcome` to `"applied"`, `"invalid"` (tylko nazwy odrzuconych argumentów w `rejectedArgs`, bez ich wartości) albo `"failed"` z `errorCode`, gdy wznowienie skończyło się innym błędem (np. `RUN_TIMEOUT`). Do tego `refund.executed` nowego zwrotu zapisany razem ze zwrotem, `refund.executed` z `replay: true` przy ponowieniu i `refund.rejected` z workflow (`src/workflows/refund.workflow.ts`). Nieudany wpis ponowienia nie zmienia wyniku (zwrot już jest), trafia do logu na poziomie `error`. Powód zwrotu jest w audycie zredagowany (`redactText`). Zatwierdzenie nie traci ważności, gdy ticket zmienił się od propozycji (T24). Uzasadnienie: `docs/adr/0004-hitl-per-call.md`.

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

   Stan w kodzie dla `conversationAgent` (`createSupportAgent` w `src/agents/support/support.agent.ts` i `createSupportMiddlewareStack` w `src/middleware/stack.ts`): `danglingToolCallsMiddleware`, `runLimitResetMiddleware`, `modelCallLimitMiddleware`, `toolCallLimitMiddleware`, `toolCallLimitMiddleware` dla `request_refund` (`runLimit: 1`), `humanInTheLoopMiddleware` w trybie `per_call`, `toolErrorSanitizerMiddleware`, `structuredAnswerRetryMiddleware`. Limity działają w `afterModel`, a HITL w `per_call` tylko w `wrapToolCall`, więc wywołanie zwrotu liczy się przed przerwaniem. HITL stoi przed `toolErrorSanitizerMiddleware`, bo w `wrapToolCall` pierwsze middleware jest najbardziej zewnętrzne i sanitizer nie widzi przerwania. `supportAgent` (`/v1/chat`) nie ma limitu zwrotu ani HITL.
6. **Każde wywołanie grafu lub agenta** dostaje `recursionLimit`, `thread_id` z `memory/thread-id.ts` oraz `runName`, `tags` i `metadata`.
7. **HITL wymaga dwóch rzeczy:** trwałego checkpointera (`PostgresSaver`) i endpointu wznowienia z autoryzacją.
8. **Testy importują kod produkcyjny.** Testy, które kopiują kod, nie wykrywają regresji.
9. **Dane wrażliwe nie trafiają do LangSmith.** Redaguj je przez `anonymizer` albo `hideInputs` / `hideOutputs`.
10. **Nazwy plików** w kebab-case z sufiksem roli: `.agent.ts`, `.tool.ts`, `.route.ts`.
11. **Wersje zależności przypięte**, lockfile w repo, `.env` w `.gitignore`.
12. **Czat jest dla pracowników obsługi z rolą `support:agent`.** Akcje z efektem ubocznym sprawdzają uprawnienia w kodzie narzędzia, nie w prompcie. Role trafiają do narzędzi w kontekście biegu (`toolContextFor` w `src/tools/tool-context.ts`). Kontekst bez `roles`, np. ze Studio, nie ma uprawnień.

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

---

## 5. CI i przegląd PR

### 5.1. Workflow

- `ci.yml`, na `push` i PR do `main`:
  - `changes` sprawdza, czy zmiana dotyka czegoś poza `context/`, `docs/` i `*.md`. Przy samej dokumentacji pozostałe joby są pomijane przez `if:`, a pominięty job spełnia wymagany check.
  - `check`: `npm ci`, `npm audit --omit=dev --audit-level=high`, `typecheck`, `lint`, `test`, `build`, potem `npm ci --prefix tools/code-reviewer` i `npm run review:check`. Checkout ma `fetch-depth: 0`, bo test evali recenzenta buduje diff przypadków z historii repozytorium.
  - `evals` to na razie zaślepka. Bramkę evali dodaje zadanie 8.3.
- `review.yml`: job `ai-review` na każdym PR do `main` (`opened`, `synchronize`, `reopened`, `labeled`), bez filtrów ścieżek. Zasady bramki i etykiet: `CODE_REVIEW.md`, sekcja 5.
- `claude-review.yml`: doradczy przegląd Claude'a po dodaniu etykiety `claude-review`. Nie blokuje merge'a.
- `dependabot.yml`: raz w tygodniu PR tylko z lockfile dla korzenia, `tools/code-reviewer/` i `tools/code-reviewer/evals/`, bez majorów. Raz w miesiącu akcje GitHuba. Przebiegi Dependabota nie dostają sekretów Actions. PR npm zmieniają tylko lockfile, który wypada z diffu `ai-review`, więc check kończy się `skipped`. PR z akcjami zmieniają `.github/workflows/*.yml`, więc mają niepusty diff i potrzebują klucza (niżej).

Repozytorium jest publiczne, więc ruleset `main` jest wymuszany (w prywatnym repo na koncie osobistym GitHub go nie egzekwuje). Ruleset wymaga PR i checków `check` oraz `ai-review`, blokuje force push i usunięcie `main`, a lista bypass jest pusta. Każda zmiana idzie więc przez gałąź i PR, także zmiana właściciela. Ruleset nie wymaga przeglądu Code Owners: właściciel jest jedynym współtwórcą, a autor nie może zatwierdzić własnego PR. `.github/CODEOWNERS` tylko dokumentuje, kto odpowiada za `.github/` i `tools/code-reviewer/`.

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
