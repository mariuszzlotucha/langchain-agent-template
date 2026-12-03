# Porównanie: `langchainjs-app`, `production-ai-agent`, `support-operations-agent`

Data analizy: 2026-11-20

Zakres:

- `../../langchainjs-app`: tylko kod dodany od commita `77d1a5d` (commity „roz 8”–„roz 13”, 73 pliki, ok. 4900 linii).
- `../../production-ai-agent`: tylko kod dodany od commita `f9a71d5` (commity „roz 7”–„roz 11”, 105 plików, ok. 3600 linii) i nieśledzony `src/prompts/safeRagPrompt.ts`.
- `../../support-operations-agent`: całe repozytorium (33 pliki, ok. 1230 linii). Według autora to rozwinięcie `production-ai-agent`. Nie jest repozytorium git.

Metoda: analiza tylko do odczytu, wykonana przez 3 równoległe agenty. Błąd `Annotation` (sekcja 2) potwierdzony osobnym testem. Pozostałe odwołania `plik:linia` pochodzą z raportów agentów. Przed skopiowaniem wzorca otwórz wskazany plik.

Wcześniejsze ustalenia o tych repozytoriach są w `archive/OCENA-I-DOBRE-PRAKTYKI.md` (sekcje 1–6 i 12).

---

## 1. Tabela porównawcza

| | `langchainjs-app` | `production-ai-agent` | `support-operations-agent` |
|---|---|---|---|
| Charakter | katalog przykładów z książki (rozdz. 1–13) | przykłady z książki, małe moduły (rozdz. 1–11) | jedna aplikacja: endpoint + graf |
| Rozmiar | 111 plików, nowe ok. 4900 linii | 172 pliki, nowe ok. 3600 linii | 33 pliki, ok. 1230 linii |
| `tsc --noEmit` | **nie przechodzi**: `\` w `src/retrieval/loaders.ts:80` nadal jest; po jego obejściu 33 błędy | **nie przechodzi**: 79 błędów (53 w nowych `*State.ts`) | **nie przechodzi**: 8 błędów w `FinalSupportState.ts` |
| Testy | brak | 8 plików, ale `vitest` nie jest zainstalowany; 6 testuje kopię kodu w pliku testu, 2 wołają prawdziwe OpenAI | 3 testy jednej funkcji routingu |
| Błąd `Annotation` z `default` | nie dotyczy | **tak**: workflow odporny na błędy zawsze trafia w `error` | **tak**: te same pola w `FinalSupportState.ts` |
| Zależności | brak 4 pakietów; `langchain/vectorstores/memory` nie istnieje w v1 | brak `vitest`, `langsmith`, pakietów pgvector | wszystkie 14 na `"latest"`, brak lockfile |
| HITL | najlepszy: Zod `safeParse` payloadu wznowienia, fail-closed, `reviewerId`, approve/edit/reject, limit regeneracji | wznowienie walidowane Zod; entrypoint z `interrupt` bez checkpointera | `interrupt` + Zod, ale **brak endpointu wznowienia** |
| Checkpointer | `MemorySaver` + `PostgresSaver` (pula niezamykana); `checkpointSaver` zamiast `checkpointer` wyłącza pamięć bez błędu | `MemorySaver` w 4 grafach; time travel poprawny (replay, fork) | `MemorySaver` |
| Idempotencja | brak | dobry wzorzec ticketu (`actionId`, `alreadyCreated`); słaby klucz maila; nic niepodpięte | `idempotencyKey` w audycie, ale klucz to nowy UUID na żądanie, więc idempotencja jest pozorna |
| Pamięć długoterminowa | namespace per użytkownik, redakcja przed zapisem, sprawdzenie właściciela wątku | allowlista kluczy, limity, `source`; `Map`, częściowe RODO, wartości z LLM w prompcie | brak |
| RAG | najlepszy: odmowa bez kontekstu, walidacja `sourceIds`, grounding check, rerank, negatywna ewaluacja | `safeRagPrompt` (nieużywany) | retriever zakodowany na sztywno; prompt traktuje kontekst jako dane |
| Bezpieczeństwo | `hardening.ts`: SSRF, SQL, authz, redakcja. **`workspaceId` z body bez auth, keyword search bez filtra tenanta** | LLM proponuje, deterministyczna polityka ma weto | macierz ról, audyt w Postgresie, redakcja; **auth to stub, większość niepodłączona** |
| Warstwa HTTP | Express: limit body, Zod, 429, timeout, graceful shutdown, `/health` | Fastify (wcześniejsze przykłady) | Fastify: Zod body, ogólne 500; brak timeoutu, shutdown i `/health` |
| Middleware v1 | nieużywane, wszystko ręcznie | nieużywane, wszystko ręcznie | nieużywane |
| Organizacja | foldery tematyczne | `src/graphs/` z 75 plikami na płasko, kolizje nazw, dużo martwego kodu | czyste warstwy, ale martwy kod |
| Tracing | `runName` / `tags` / `metadata`, hash `userId`; `redactForTracing` nieużywany | `runName` / `tags` / `metadata`, `traceable`; brak redakcji PII | `runName` / `tags` / `metadata`, `traceable` |

---

## 2. Błąd krytyczny: `Annotation({ default })` bez reducera

Dotyczy: `production-ai-agent` (wszystkie `src/graphs/*State.ts`) i `support-operations-agent` (`FinalSupportState.ts`).

**Objaw:** pole zdefiniowane jako `Annotation<T>({ default: () => wartość })`, bez `reducer` i bez `value`, ma w węźle wartość `undefined`. Wartość domyślna jest ignorowana. TypeScript zgłasza przy tym błąd TS2345 (`Property 'value' is missing ... SingleReducer`).

**Przyczyna** (`@langchain/langgraph` 1.7.4, `dist/graph/annotation.js:93-96`): `getChannel` tworzy `BinaryOperatorAggregate` z wartością domyślną tylko wtedy, gdy obiekt ma `reducer` albo `value`. W pozostałych przypadkach zwraca `LastValue`, który nie przyjmuje wartości domyślnej.

**Weryfikacja:** test na `@langchain/langgraph` 1.7.4. Stan `{ errorType: Annotation({ default: () => "none" }), x: Annotation({ reducer: (_, b) => b, default: () => "none" }) }` daje w węźle `{"x":"none"}`. Pola `errorType` nie ma.

**Skutek w `production-ai-agent`:**

- `src/graphs/failureRoutes.ts:6` sprawdza `state.errorType !== "none"`. Dla `undefined` warunek jest zawsze prawdziwy, więc każde żądanie trafia do węzła `error`.
- `failureResponseNode` zwraca wtedy ogólny komunikat. Test `tests/createFailureAwareWorkflow.test.ts:19` oczekuje innego wyniku, więc nie przeszedłby.
- `RevisionState.ts:11`: `revisionCount` ma wartość `undefined`.

**Naprawa:**

```ts
errorType: Annotation<ErrorType>({ reducer: (_, next) => next, default: () => "none" })
```

albo stan zdefiniowany schematem Zod (`@langchain/langgraph/zod`).

---

## 3. `langchainjs-app`: nowy kod (rozdziały 8–13)

### 3.1. Build

- `npx tsc --noEmit` zatrzymuje się na `src/retrieval/loaders.ts(80,38): error TS1127: Invalid character.` (`"https:"\)`). Błąd zgłoszony wcześniej nie został naprawiony i blokuje dalsze sprawdzanie.
- Po wykluczeniu tego pliku (konfiguracja w scratchpadzie, repo bez zmian): 33 błędy.
  - `langchain/vectorstores/memory` nie istnieje w `langchain` 1.6.6 (ok. 14 plików). W v1 klasa jest w `@langchain/classic/vectorstores/memory`.
  - Brakujące zależności: `@langchain/langgraph-checkpoint-postgres`, `@langchain/textsplitters`, `@langchain/community`, `@supabase/supabase-js`.
  - `createAgent({ checkpointSaver })` w `src/memory/threads.ts:37` i `src/memory/postgres-agent.ts:22`. W v1 opcja nazywa się `checkpointer`. Bez poprawki agent nie ma pamięci wątku.
  - Wtórne błędy TS7006 (implicit any).

### 3.2. Obszary

**HITL** (`src/graphs/hitl/`, `interrupt` + `Command({ resume })` + `MemorySaver`), od wersji podstawowej do walidowanej.

- Dobre:
  - Walidacja wznowienia przez Zod `safeParse` z fail-closed do odrzucenia (`approval-validated.ts:57-65`, `review-approve-edit-reject.ts:59-76`).
  - Wymagany `reviewerId` daje ślad audytowy.
  - Edycja bez treści kończy się odrzuceniem (`:69`).
  - Pętla regeneracji ma limit `attempts < 3` (`review-regeneration-loop.ts:81`).
- Złe: `approval-basic.ts` (ok. l. 42) rzutuje `as { decision }` bez walidacji (celowo, jako wersja 1). `thread_id` zakodowany na sztywno (`approval-validated.ts:104`). Brak sprawdzenia, czy wznowienie pochodzi od uprawnionego recenzenta.

**Persistence i time travel** (`persistence-and-time-travel.ts`): `MemorySaver`, `getState`, `getStateHistory`, `updateState` oraz `PostgresSaver.fromConnString` z `setup()`.

- Brak prawdziwego time travel: nie ma replay ani fork z `checkpoint_id` (`:63-86`).
- Pula `PostgresSaver` nigdy nie jest zamykana. Stały `thread_id` (`:124`).

**Reducer i `Command`, routing, subgrafy, multi-agent:** poprawne. `Command` ma `ends` (`reducer-and-command.ts:95-97`). Pętle mają licznik prób (`routing-and-loops.ts:157`).

**Pamięć** (`src/memory/`)

- Dobre:
  - Namespace `["users", userId, "preferences"]` (`user-preferences.ts:13`).
  - Redakcja przed zapisem (`redaction.ts:22`).
  - Sprawdzenie właściciela wątku (`threads.ts:47`).
  - Ekstrakcja przez structured output z allowlistą kategorii (`memory-extraction.ts:60`).
  - `createdAt` zachowywany przy aktualizacji (`user-preferences.ts:51`).
- Złe:
  - Ekstrakcja nie redaguje przed `saveUserPreference`; ochrona PII tylko w prompcie (`memory-extraction.ts:27,67`).
  - Regex nie łapie e-maili, telefonów, PESEL ani numerów kart ze spacjami (`redaction.ts:7-9`).
  - Przycinanie przez `slice` może osierocić `ToolMessage` (`trimming.ts:13,27`). Lepiej `trimMessages` z `@langchain/core`.
  - Sztuczny obiekt `BaseMessage` z `_getType` (`summarize.ts:66-71`).
  - Pamięć przeszukiwalna filtruje po `userId` dopiero po pobraniu top 3k, więc może zwrócić 0 wyników (`searchable-memory.ts:36-43`).
  - Własny `LocalMemoryStore` zamiast LangGraph `BaseStore` / `InMemoryStore`.

**Retrieval** (`src/retrieval/`)

- Dobre:
  - Przepisywanie zapytania zachowuje kody błędów (`query-rewriter.ts:23`).
  - Rerank odrzuca ID spoza kandydatów (`rerank-documents.ts:52`).
  - Ewaluacja pozytywna i negatywna („nie zwracaj zakazanych źródeł”) (`evaluate-retriever.ts:16,56`).
  - Allowlista metadanych (`search.ts:5-31`).
- Złe:
  - **Hybrid search: gałąź keyword przeszukuje `allDocuments` bez filtra workspace i `accessLevel`.** Grozi wyciekiem danych między tenantami (`hybrid-search.ts:33`). Łączenie to nie RRF: najpierw wyniki wektorowe, potem `slice(k)` obcina wyniki keyword (`:52`).
  - Rerank bez fallbacku: pusta odpowiedź modelu daje 0 dokumentów (`rerank-documents.ts:50`).
  - Metryki to tylko hit@k jako boolean, bez recall, MRR i agregatu (`evaluate-retriever.ts:28`).
  - Filtr `{ in: ... }` nie zadziała w `MemoryVectorStore`, który wymaga funkcji (`metadata-filtered-retriever.ts:13`).
  - `replaceSourceDocuments` robi delete i add bez atomowości (`production-retrievers.ts:32-38`).
  - `TracedRetriever` loguje surowe zapytanie (`:49`).
  - Supabase z kluczem service role, co omija RLS.
  - Post-filtr po `k * 3` (`search.ts:37`).
  - `sourceId` budowany z tytułu grozi kolizjami (`indexing/loaders.ts:27`).

**RAG** (`src/rag/answer-question.ts`)

- Dobry pipeline, w kolejności:
  1. brak kontekstu daje odmowę (`:21`),
  2. walidacja `sourceIds` wobec pobranych źródeł (`validate-sources.ts:12`),
  3. odrzucenie `isGrounded` bez źródeł (`:27`),
  4. LLM grounding check (`answer-question.ts:45`).
- Minus: kontekst wstawiany do promptu bez oznaczenia jako niezaufany (`generate-answer.ts:17`).

**`src/security/hardening.ts`** obejmuje:

- prompt injection: podział na system i treść niezaufaną (`:13`),
- SSRF: tylko https, allowlista hostów, brak danych logowania w URL, `redirect: "error"`, timeout 3 s, sprawdzenie content-type (`:37-82`),
- autoryzację i zgodę w narzędziu (`:101-106`),
- SQL injection: parametry `$1` i allowlista sortowania (`:146,161`),
- redakcję błędów (`:174`).

Luki: `response.text()` czyta całe body przed sprawdzeniem limitu 20000 znaków (`:74`). `approvalGranted` to statyczna flaga ustawiana przy tworzeniu narzędzia, a nie HITL.

**Warstwa produkcyjna** (`src/production/`)

- Dobre: limit body 64 kB (`server.ts:14`), walidacja Zod (`:18`), 429 (`:44`), timeout 15 s (`:61`), ogólny komunikat 500, graceful shutdown z wymuszeniem po 10 s i `unref` (`:91-110`), `/health`.
- Złe:
  - **`workspaceId` przychodzi z body bez uwierzytelniania**, więc klient sam wybiera tenanta (`server.ts:20,67`).
  - `withTimeout` nie anuluje operacji, LLM pracuje dalej (`runtime-patterns.ts:20`).
  - Mapa rate limitu rośnie bez usuwania wpisów (`:50`).
  - `request.ip` bez `trust proxy`.
  - `catch {}` bez logu (`server.ts:78`).
  - Port 3000 zakodowany na sztywno. Brak readiness i zamykania zasobów.

**Observability** (`src/observability/tracing-examples.ts`)

- Dobre: `runName`, `tags`, `metadata` (`:20-25,117-121,192`). Hash `userId` w metadanych (`:218`).
- Złe:
  - `redactForTracing` zdefiniowany, ale nieużywany. Surowe zapytanie trafia do logów (`:53`).
  - Brak `hideInputs` / `hideOutputs` w LangSmith.
  - Hash 32-bitowy, niekryptograficzny, odwracalny słownikiem (`:208`). Lepiej HMAC-SHA256.
  - Regex redakcji skopiowany w 3 miejscach (`redaction.ts`, `hardening.ts:179`, `tracing-examples.ts:201`).

**Middleware v1:** nowy kod ich nie używa. Odpowiedniki są pisane ręcznie: `summarize.ts`, `trimming.ts`, grafy HITL, `redaction.ts`, `checkRateLimit`. W grafach `StateGraph` ręczny `interrupt` jest właściwy. W `createAgent` lepsze są wbudowane middleware.

**Testy:** brak plików `*.test.ts` i skryptu `test`. Są tylko funkcje ewaluacyjne.

### 3.3. Najlepsze nowe praktyki

1. Zod `safeParse` payloadu wznowienia z fail-closed do odrzucenia i `reviewerId` (`approval-validated.ts:57`).
2. Approve / edit / reject z walidacją kombinacji pól (`review-approve-edit-reject.ts:69`).
3. Walidacja `sourceIds` wobec pobranych źródeł, LLM grounding check i odmowa przy braku kontekstu (`src/rag/`).
4. Negatywna ewaluacja retrievalu (`evaluate-retriever.ts:56`).
5. Fetch odporny na SSRF: allowlista, `redirect: "error"`, timeout, content-type (`hardening.ts:37-82`).
6. Serwer: limit body, Zod, 429, timeout, graceful shutdown z wymuszeniem (`production/server.ts`).
7. Namespace pamięci per użytkownik i sprawdzenie właściciela wątku (`user-preferences.ts:13`, `threads.ts:47`).
8. `runName` / `tags` / `metadata` i hashowany `userId` w tracingu (`tracing-examples.ts`).

### 3.4. Najważniejsze problemy

1. Build nie przechodzi: `\` w `retrieval/loaders.ts:80`, potem 33 błędy, w tym `checkpointSaver`, które po cichu wyłącza pamięć.
2. Izolacja tenantów: `workspaceId` z body bez auth (`server.ts:20`), keyword search bez filtra (`hybrid-search.ts:33`), post-filtr po top-k (`search.ts:37`, `searchable-memory.ts:36`).
3. PII: ekstrakcja pamięci nie redaguje (`memory-extraction.ts:67`), surowe zapytania w logach (`tracing-examples.ts:53`, `production-retrievers.ts:49`), nieużywany `redactForTracing`, słaby regex i hash.
4. Brak wbudowanych middleware v1. Przycinanie może zepsuć pary tool call / `ToolMessage` (`trimming.ts:13`).
5. Runtime: `withTimeout` bez anulowania, mapa rate limitu bez czyszczenia, `catch` bez logu, rerank bez fallbacku, brak replay z `checkpoint_id`, zero testów.

---

## 4. `production-ai-agent`: nowy kod (rozdziały 7–11)

### 4.1. Build i testy

- `npx tsc --noEmit`: 79 błędów. 53 w nowych `src/graphs/*State.ts` i stanach inline (błąd `Annotation`, sekcja 2; pierwszy: `src/graphs/DecisionWorkflowState.ts(9,60)`). Reszta to wcześniejsze błędy w `src/retrieval/*`: brak `@langchain/pgvector`, `pg`, `@langchain/textsplitters`, `langchain/vectorstores/memory`, implicit any.
- `vitest` nadal nie jest w `package.json` ani w `node_modules`. Testy nie uruchomiły się ani razu.
- `langsmith` importowany bezpośrednio (`traceable`), ale niezadeklarowany. Działa tylko jako zależność przechodnia.

### 4.2. Obszary

- **Stan:** wszędzie `Annotation.Root`, bez Zod. 11 plików `*State.ts` plus stany inline (`debugTimeTravel.ts:6`, `tracedRagGraph.ts:36`, `retrievalSubgraph.ts:3`, `supportParentGraph.ts:4`). Unie typu `"billing" | "account" | ...` skopiowane w ok. 8 miejscach. Reducer `concat` dla `messages` napisany ręcznie (`PlanWorkflowState.ts:7`) zamiast `MessagesAnnotation`.
- **Idempotentne węzły:**
  - Ticket (`createIdempotentTicketNode.ts:21`): `actionId` przychodzi ze stanu od wywołującego, deduplikację robi serwis. Dobry wzorzec.
  - E-mail (`createIdempotentSendEmailNode.ts:15-16`): klucz to `subject + body.length`. Dwa różne maile mogą dostać ten sam klucz, a ten sam mail w innym wątku również. Lepiej `thread_id` z checkpointu albo hash treści.
  - Żaden z nich nie jest podpięty. `createEmailApprovalGraph.ts:21` używa nieidempotentnego `createSendEmailNode`.
- **HITL e-mail:** `interrupt()` i odpowiedź walidowane Zod (`requestEmailApprovalNode.ts:13-20`). `MemorySaver` tworzony w fabryce (`createEmailApprovalGraph.ts:16`). Wersja Functional API (`createEmailApprovalEntrypoint.ts:33`) nie ma checkpointera, więc `interrupt` rzuci błąd w runtime. `Command` zaimportowany, ale nieużywany.
- **Workflow odporny na błędy:** `try/catch` zamienia awarię na `errorType` (`safeDecisionNode.ts:37`, `createTicketNode.ts:24`). `withTimeout` z `AbortSignal` (`finalAnswerNode.ts:26`). Działanie psuje błąd `Annotation`.
- **Routing:** LLM proponuje, deterministyczna polityka ma weto (`decisionWorkflow.ts`, `policyDecisionNode.ts:8-30`, `applyRoutingPolicyNode.ts`). Polityka oparta na `includes("refund")` jest wrażliwa na język i odmianę, ale wzorzec jest dobry. `validateRequestNode.ts` niepodpięty.
- **Multi-agent:** research → response → review. Węzeł `revise` kończy się na `END` (`multiAgentSupportGraph.ts:29`), więc pętli poprawek nie ma. `routeWithRevisionLimit` (`RevisionState.ts:21`) nieużywany.
- **Pamięć długoterminowa:**
  - Dobre: klucze z allowlisty (enum), `value` do 500 znaków, pola `source` i daty (`LongTermMemoryStore.ts:3-16`). Prompt ekstrakcji zabrania zapisywania PII (`extractMemoryCandidate.ts:21`).
  - Złe: store to `Map` w pamięci. Klucz `${userId}:${key}` koliduje, gdy `userId` zawiera `:`. Brak `deleteAllForUser`, więc RODO pokryte częściowo (`deleteUserMemory` usuwa jeden klucz). Brak LangGraph `BaseStore` z namespace `[userId, "memories"]`. Wartość zapisana przez LLM trafia bez filtra do system promptu (`answerWithLongTermMemory.ts:16`), co daje ryzyko prompt injection przez pamięć.
- **Streszczanie:** `summarizeConversationNode.ts:24-31` streszcza `slice(-12)` w każdej turze po 12 wiadomościach, więc te same wiadomości są streszczane wielokrotnie. Brak `RemoveMessage`, więc stan rośnie bez końca. `_getType()` jest przestarzałe. Węzeł niepodpięty.
- **Time travel:** `getStateHistory`, replay przez `invoke(null, checkpoint.config)` i fork przez `updateState(..., "classify")` poprawne (`debugTimeTravel.ts:82-121`). Minusy: stały `thread_id`, historia iterowana 3 razy.
- **Tracing:** `runName`, `tags`, `metadata` (`tracedRagGraph.ts:95`, `index.ts`), `traceable` wokół retrievalu. „Redakcja” to tylko przycięcie do 160 znaków (`tracedSearchDocuments.ts:27`). `tracedTicketStatusTool.ts:16` loguje pełne `summary` ticketu. Brak `hideInputs` / `hideOutputs` i `anonymizer`. `.env.example` ustawia `LANGSMITH_TRACING=true` z pustym kluczem, a `env.ts:18` wtedy rzuca błąd, więc skopiowanie przykładu kończy się awarią przy starcie.
- **Functional API:** `entrypoint` i `task` z `@langchain/langgraph` użyte poprawnie. Logika biznesowa wydzielona i czysta (`supportBusinessLogic.ts`).
- **`safeRagPrompt`:** krótki prompt traktujący kontekst jako dane. Kontekst bez delimiterów i tagów (`safeRagPrompt.ts:15`). Plik nieużywany.

### 4.3. Testy

- 8 plików. 6 testuje kopię kodu zdefiniowaną w samym pliku testu, a nie `src` (np. `routeAfterClassification.test.ts:8`, `createClassifyNode.test.ts:14`). Takie testy niczego nie chronią.
- `createFailureAwareWorkflow.test.ts` woła prawdziwe OpenAI przez `safeDecisionNode` i wymaga klucza, bo `env.ts` rzuca błąd przy imporcie.
- `retrieveFromMemoryStore.test.ts` woła `OpenAIEmbeddings` przez sieć.
- Brak mocków LLM (`FakeListChatModel`) i brak wstrzykiwania modelu: `createChatModel()` wywoływany na poziomie modułu.

### 4.4. API v1 i organizacja

- `createAgent` z `langchain` użyty poprawnie (`createPlanAgent.ts:25`). Brak `createReactAgent`.
- Middleware v1 nieużywane. HITL, streszczanie i PII napisane ręcznie.
- `MemorySaver` w 4 grafach na poziomie modułu, bez wstrzykiwania.
- `runPlanAgentNode.ts:8` tworzy agenta przy każdym wywołaniu.
- `src/graphs/`: 75 plików na płasko.
  - Kolizje nazw: `routeAfterClassification` eksportowany z 2 plików (`routeAfterClassification.ts`, `routeRoutingAfterClassification.ts`). 3 różne `reviewNode`, 2 różne `finalAnswerNode` (`finalAnswerNode.ts`, `finalNodes.ts`), 2 różne `createTicketNode` (`createTicketNode.ts`, `ticketSubgraph.ts:34`).
  - Niespójne nazwy: `*Node.ts`, `create*Node`, pliki z wieloma węzłami (`routeNodes.ts`, `decisionRouteNodes.ts`), PascalCase dla stanu.
  - Interfejsy `EmailService` i `TicketService` skopiowane w 5 miejscach.
  - Martwy kod: idempotentne węzły, streszczanie, pamięć, `safeRagPrompt`, `runTicketSubgraphNode`, `validateRequestNode`.
  - Zalecenie: jeden folder na workflow (`graphs/email-approval/{state,nodes,routes,graph}.ts`) i `src/services/types.ts`.

### 4.5. Najlepsze nowe praktyki

1. LLM proponuje akcję, deterministyczna polityka ma weto, routing to czysta funkcja (`decisionWorkflow.ts`, `routeAfterPolicy.ts`).
2. Odpowiedź z `interrupt()` walidowana Zod przed użyciem (`requestEmailApprovalNode.ts:20`).
3. Klucz idempotencji przekazywany do serwisu, który zwraca `alreadyCreated` (`createIdempotentTicketNode.ts`).
4. Błędy zamieniane na typowany `errorType` w stanie i osobny węzeł z bezpiecznym komunikatem „No external action was completed”.
5. `withTimeout` z `AbortSignal` przekazanym do `chain.invoke` (`finalAnswerNode.ts:26`).
6. Pamięć długoterminowa z allowlistą kluczy, polem `source`, limitami długości i jawnym usuwaniem.
7. `entrypoint` / `task` jako cienka warstwa nad czystą logiką biznesową (`supportBusinessLogic.ts`).
8. `thread_id` z prefiksem i walidacją wejścia (`continueSupportConversation.ts:25`) oraz `runName` / `tags` / `metadata` w tracingu.

### 4.6. Najważniejsze problemy

1. Błąd `Annotation` (sekcja 2): 53 błędy `tsc`, workflow odporny na błędy zawsze trafia w `error`.
2. Brak `vitest`. Większość testów testuje kopie kodu, 2 wołają prawdziwe API.
3. Idempotencja i HITL źle spięte: graf maila używa nieidempotentnego węzła, słaby klucz maila, entrypoint z `interrupt` bez checkpointera.
4. Ręczny HITL, streszczanie i PII zamiast middleware v1. Streszczanie ma błędy. Tracing nie redaguje PII. Pamięć wstrzykuje wartości z LLM do promptu bez filtra.
5. Płaski `src/graphs/` z 75 plikami, kolizjami nazw i martwym kodem.

---

## 5. `support-operations-agent`

### 5.1. Cel, architektura, zależności

Jeden endpoint `POST /agent/support/final` (`src/server.ts:24`). Uruchamia graf LangGraph: guardrail → classify (LLM, structured output) → policy → retrieve / answer / draft → review (`interrupt`) → finalize (`createFinalSupportOperationsGraph.ts:32-62`).

Warstwy: `config`, `security` (auth, role, audyt, redakcja), `db` (pula, audit logger), `models`, `retrieval` (retriever zakodowany na sztywno, bez pgvector), `workflows`, `tools`.

Wszystkie 14 zależności w `package.json:14-29` mają wersję `"latest"`. Brak `node_modules` i `package-lock.json`. Wersje z `node_modules` projektu bazowego: `@langchain/core` 1.4.1, `@langchain/langgraph` 1.7.4, `@langchain/openai` 1.8.4, `langchain` 1.6.6, `langsmith` 0.12.0, `fastify` 5.12.8, `zod` 4.6.7, `typescript` 7.0.2, `tsx` 4.23.15. Pakietów `pg`, `@types/pg` i `vitest` tam nie ma.

`.env` jest w `.gitignore:3`, `.env.example` istnieje.

### 5.2. Build i testy

Sprawdzone na kopii w scratchpadzie z dowiązaniem do `node_modules` projektu bazowego, bez instalacji w repo.

- `tsc` nie przechodzi: 8 błędów w `FinalSupportState.ts:14-43` (błąd `Annotation`, sekcja 2) i jeden wynikający z braku `pg`.
- `npx vitest run` (vitest 5.1.1 pobrany przez npx do jego cache): 3/3 testy przechodzą.
- `tsconfig.json:15` obejmuje tylko `src`, więc `tsc` nie sprawdza testów.

### 5.3. Co pochodzi z `production-ai-agent`

- **Identyczne:** `prompts/safeRagPrompt.ts`, `models/createChatModel.ts`.
- **Przerobione:**
  - `config/env.ts`: doszły `NODE_ENV`, `PORT`, `DATABASE_URL` zamiast zmiennych `PG*`.
  - `configureLangSmith.ts` przeniesiony do `observability/`.
  - `createGetTicketStatusTool` dostał wstrzykiwany `TicketService` (plus).
  - `createAuditedTicketNode` powstał z `createIdempotentTicketNode`, ale zgubił `alreadyCreated`.
  - `interrupt` wzorowany na `requestEmailApprovalNode`.
- **Nowe:** serwer Fastify, stub auth, macierz ról `permissions.ts` (zamiast `AgentRequestContext`), audyt w Postgresie z SQL, `redactSensitiveFields`, Dockerfile.
- **Nieprzeniesione:** ewaluacje, pgvector, `withTimeout` / `withBackoffRetry`, streaming z `AbortController` (`serverStreamCancellable.ts`), `AiServiceError`, `docker-compose.yml`.

### 5.4. Dobre praktyki

- Env przez Zod z regułą zależną od LangSmith (`env.ts:4-18`).
- Walidacja body Zod i 400 (`server.ts:19-31`). Ogólny komunikat 500 bez szczegółów (`server.ts:55`).
- Structured output w każdym węźle LLM, `temperature: 0`, `runName`, tagi i metadane LangSmith (`classifyFinalSupportRequestNode.ts:31-48`, `createRunFinalSupportWorkflow.ts:42-48`).
- `traceable` na retrieverze (`createRetrieveSupportContextNode.ts:19`).
- Prompty traktują kontekst RAG jako dane (`generateGroundedAnswerNode.ts:17`). Szkic nie twierdzi, że coś wysłano (`createSupportDraftNode.ts:16`).
- Narzędzie sprawdza uprawnienie i tenanta (`createGetTicketStatusTool.ts:30-38`).
- Deterministyczne trasy w osobnym pliku, testowalne bez LLM (`finalSupportRoutes.ts`).
- Wznowienie po `interrupt` walidowane Zod (`requestFinalHumanReviewNode.ts:21`).
- Audyt ze zdarzeniami success / failure / rejected i `idempotencyKey` (`createAuditedTicketNode.ts:30-88`). Parametryzowany SQL (`postgresAuditLogger.ts:6`). Indeksy (`audit_events.sql:14-18`).
- Redakcja kluczy wrażliwych (`redactSensitiveFields.ts`).
- Wieloetapowy Dockerfile z `npm ci --omit=dev`.

### 5.5. Błędy i antywzorce

1. **Build nie działa.** Błąd `Annotation` w `FinalSupportState.ts`. `Dockerfile:5,15` kopiuje nieistniejący `package-lock.json`. `"latest"` daje niepowtarzalne buildy.
2. **HITL bez wznowienia.** `server.ts:39-51` zwraca wynik `invoke` bez sprawdzenia `__interrupt__`. Brak endpointu z `Command({ resume })`, więc klient dostaje pusty `answer` i `approvalStatus: "pending"`. Nikt nie sprawdza `canApproveActions`.
3. **Stan przecieka między turami w tym samym wątku.** Reducery `concat` w `retrievedContext` i `sourceIds` (`FinalSupportState.ts:20-27`) zbierają źródła ze wszystkich wcześniejszych żądań. `approvalStatus`, `draftResponse` i `answer` też przechodzą dalej: po jednym `approved` `finalizeSupportResponseNode.ts:12` zwróci stary szkic. Do modelu trafia tylko ostatnia wiadomość, więc rosnąca historia `messages` nic nie daje.
4. **Kolizja wątków między tenantami.** `thread_id: support:${conversationId}` (`createRunFinalSupportWorkflow.ts:40`) nie zawiera `accountId`, a `conversationId` podaje klient.
5. **`MemorySaver`** (`createFinalSupportOperationsGraph.ts:30`): oczekujące akceptacje giną po restarcie i nie działają przy kilku instancjach.
6. **Auth to stub.** Dowolny nagłówek daje `support_agent` / `acct_123` (`authenticateRequest.ts:14-22`). Brak nagłówka daje 500 zamiast 401 (`server.ts:52-58`).
7. **`needsReview` po odpowiedzi ignorowane.** Krawędź `answer` → `finalize` jest bezwarunkowa (`createFinalSupportOperationsGraph.ts:57`), a `confidence` jest odrzucane (`generateGroundedAnswerNode.ts:51`).
8. **Martwy kod.** `createAuditedTicketNode`, `postgresAuditLogger`, `dbPool`, `createGetTicketStatusTool`, `safeRagPrompt`, `redactSensitiveFields` i `registerErrorHandler` nie są podłączone. Audyt `agent_request_received` nie jest nigdzie zapisywany, a mimo to `DATABASE_URL` jest wymagany.
9. **Pozorna idempotencja.** `idempotencyKey = requestId`, a nowy UUID powstaje przy każdym żądaniu HTTP (`createRunFinalSupportWorkflow.ts:25`), więc ponowienie tworzy duplikat. Zapis audytu w `catch` też może rzucić wyjątek.
10. **Szkic bez retrievalu.** `routeAfterPolicy` kieruje `draft_reply` prosto do `draft` (`finalSupportRoutes.ts:18`), więc kontekst jest pusty.
11. **Guardrail i polityka to proste dopasowanie słów** (`inputGuardrailNode.ts:28`, `applyFinalSupportPolicyNode.ts:31-36`). Łatwe do obejścia, dają fałszywe trafienia (np. „cancel”).
12. **Brak odporności.** `ChatOpenAI` bez `timeout` i `maxRetries`, tworzony przy imporcie modułu. Brak timeoutu żądania, obsługi SIGTERM i `app.close()` (`server.ts:62`), `/health`, rate limitu, SSE, CORS / helmet. Docker działa jako root, bez HEALTHCHECK i `.dockerignore`. Brak CI, migracji SQL i compose dla Postgresa.
13. **Testy:** 3 testy jednej funkcji routingu. Brak mocków LLM i testów grafu, interrupt / resume, uprawnień i audytu.

**Ocena: 2/5.** Szkielet z dobrymi wzorcami w izolacji. Gotowość jako szablon produkcyjny: ok. 35–40%. Struktura katalogów i pomysły (polityka, audyt, HITL, redakcja) są dobre. Brakuje połączenia ich w całość, trwałego checkpointera, endpointu wznowienia, prawdziwego auth, przypiętych wersji i testów.

---

## 6. Werdykt

- **`langchainjs-app`** jest najbogatszy we wzorce: najlepszy HITL, RAG, hardening, serwer z graceful shutdown. Jednocześnie najwięcej łamie: build, izolacja tenantów, PII w logach. Pozostaje biblioteką przykładów, nie aplikacją.
- **`production-ai-agent`** ma dobre pomysły architektoniczne: weto polityki, idempotencję, Functional API, time travel. Błąd `Annotation` psuje działanie w runtime, testy niczego nie chronią, a płaski `src/graphs/` przestał się skalować.
- **`support-operations-agent`** jako jedyny jest jedną spójną aplikacją z warstwami (config, security, db, workflows). To dobry kierunek na szablon, ale gotowy w ok. 35–40%. Odziedziczył błąd `Annotation`, HITL nie ma wznowienia, `thread_id` nie zawiera `accountId`, audyt i redakcja nie są podpięte.

**Wspólne dla wszystkich trzech:**

- żadne się nie kompiluje,
- żadne nie używa wbudowanych middleware v1,
- wszystkie mają `MemorySaver` w ścieżce produkcyjnej,
- brak mocków LLM w testach.

---

## 7. Kolejność naprawy `support-operations-agent`

Repozytorium jest najbliżej szablonu. Kolejność ma znaczenie, bo wcześniejsze kroki odblokowują późniejsze:

1. Dodać `reducer: (_, next) => next` przy każdym polu z `default` w `FinalSupportState.ts`. Po tym kroku `tsc` powinien przejść, poza błędem braku `pg`.
2. Przypiąć wersje zależności, zainstalować je i zatwierdzić `package-lock.json`. Dockerfile zacznie działać.
3. Dodać endpoint wznowienia z `Command({ resume })` i sprawdzaniem `canApproveActions`.
4. Zbudować `thread_id` z `accountId` (np. `support:${accountId}:${conversationId}`) i wyzerować pola jednego żądania (`approvalStatus`, `draftResponse`, `answer`, `retrievedContext`, `sourceIds`) na początku każdej tury.
5. Zastąpić `MemorySaver` przez `PostgresSaver`.
6. Podpiąć audyt, redakcję, `registerErrorHandler` i narzędzie ticketu. Idempotencję oprzeć na kluczu od klienta (nagłówek `Idempotency-Key`).
7. Dopisać testy grafu z `FakeListChatModel`: routing, interrupt / resume, uprawnienia, audyt.
