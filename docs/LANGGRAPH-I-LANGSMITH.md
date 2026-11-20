# LangGraph i LangSmith w trzech repozytoriach

Data analizy: 2026-11-20

Repozytoria: `../../langchainjs-app`, `../../production-ai-agent`, `../../support-operations-agent`.

Metoda: zliczenie wystąpień API (`grep` po `src/` i `tests/`) oraz odczyt wybranych plików. Liczby w nawiasach to liczba wystąpień w kodzie, nie liczba plików. Szczegóły błędów są w `PORÓWNANIE-TRZECH-REPO.md`.

Wersje z `node_modules`: `@langchain/langgraph` 1.7.4, `langsmith` 0.12.0.

---

## 1. LangGraph

| | `langchainjs-app` | `production-ai-agent` | `support-operations-agent` |
|---|---|---|---|
| Liczba grafów `StateGraph` | 21 | 18 | 1 |
| Definicja stanu | `Annotation.Root` (21) | `Annotation.Root` (21), 11 osobnych plików `*State.ts` | `Annotation.Root` (1) |
| `MessagesAnnotation` / stan w Zod | brak | brak (ręczny reducer `concat`) | brak |
| Routing | `addConditionalEdges` (8) i `Command` z `ends` (8) | `addConditionalEdges` (12), bez `Command` | `addConditionalEdges` (3) |
| HITL | `interrupt` (5) i `Command({ resume })`, walidacja Zod, approve / edit / reject | `interrupt` (2), walidacja Zod | `interrupt` (1), walidacja Zod, **brak wznowienia** |
| Checkpointer | `MemorySaver` (19) i `PostgresSaver` (11) | tylko `MemorySaver` (8) | tylko `MemorySaver` (2) |
| Time travel | `getStateHistory`, `updateState`, bez replay | `getStateHistory`, replay, fork (najpełniejszy) | brak |
| Functional API | `entrypoint` / `task` | `entrypoint` / `task` nad czystą logiką biznesową | brak |
| Subgrafy, multi-agent | tak (`src/graphs/subgraphs/`, `src/graphs/multi-agent/`) | tak (`ticketSubgraph`, `multiAgentSupportGraph`) | brak |
| `createAgent` | 22 | 4 | 0 |
| `ToolNode` (prebuilt) | brak | 1 (`supportToolNode.ts`) | brak |
| Streaming | `streamMode`: `messages`, `updates`, `custom` (`src/streaming/examples.ts`) | brak | brak |
| `recursionLimit` | 0 | 0 | 0 |
| `thread_id` | zakodowany na sztywno w przykładach | z prefiksem i walidacją (`continueSupportConversation.ts:25`) | `support:${conversationId}`, bez `accountId` |
| Błąd `Annotation` z `default` bez reducera | nie dotyczy | **tak** | **tak** |
| `checkpointSaver` zamiast `checkpointer` | **tak** (`src/memory/threads.ts:37`, `src/memory/postgres-agent.ts:22`), pamięć wyłączona bez błędu | nie | nie |

### 1.1. Ocena

- **`langchainjs-app`** pokrywa najszerszy zakres LangGraph: `Command`, `PostgresSaver`, streaming i HITL z edycją.
- **`production-ai-agent`** ma najlepszy time travel (replay i fork) oraz Functional API oddzielone od logiki biznesowej.
- **`support-operations-agent`** używa tylko podstaw: jeden graf, `MemorySaver` i `interrupt` bez endpointu wznowienia.

### 1.2. Luki wspólne dla wszystkich trzech

- Brak `recursionLimit` w wywołaniach grafów.
- Brak `MessagesAnnotation` i stanu w Zod (`@langchain/langgraph/zod`).
- Brak `InMemoryStore` / `BaseStore` dla pamięci długoterminowej. Wszystkie mają własne struktury typu `Map`.
- Brak `langgraph.json`, więc grafów nie da się uruchomić w `langgraph dev` ani LangGraph Studio.

---

## 2. LangSmith

| | `langchainjs-app` | `production-ai-agent` | `support-operations-agent` |
|---|---|---|---|
| `langsmith` w `package.json` | **nie** (zależność przechodnia) | **nie** (zależność przechodnia) | tak, ale `"latest"` |
| Włączanie tracingu | Zod: `LANGSMITH_TRACING` + `superRefine` wymaga klucza (`src/config/environment.ts:10-28`) | Zod (`src/config/env.ts:6-20`) + `configureLangSmith()` ustawia `process.env` (`src/configureLangSmith.ts`, wywołane w `src/index.ts:6`) | jak w `production-ai-agent` (`src/observability/configureLangSmith.ts`, wywołane w `src/server.ts:9`) |
| `.env.example` | brak | `LANGSMITH_TRACING=true` z pustym kluczem, **więc start kończy się błędem** | `LANGSMITH_TRACING=false` (poprawnie) |
| `runName` / `tags` / `metadata` | tak (6 / 4 / dużo) | tak (3 / 2 / 7) | tak (3 / 2 / 2) |
| `traceable` | 0 | 3 (`tracedSearchDocuments.ts`, `tracedTicketStatusTool.ts`, `tracedRagGraph.ts`) | 1 (`createRetrieveSupportContextNode.ts`) |
| Redakcja PII w trace | `redactForTracing` napisany, ale nieużywany; hash `userId` 32-bitowy | tylko przycięcie do 160 znaków; pełne `summary` ticketu w trace | brak |
| `hideInputs` / `hideOutputs` / `anonymizer` | brak | brak | brak |
| Ewaluacje LangSmith | `evaluate()` na datasecie `rag-regression-dataset` z ewaluatorem `expected_source_present` (`src/evaluation/langsmith-eval.ts`); lokalne ewaluatory w `src/evaluation/evaluators.ts`: źródła RAG, klasyfikator, użycie narzędzi, groundedness | brak | brak (nieprzeniesione) |
| Tworzenie datasetu w kodzie | brak (`new Client()` jako nieużywany `_client`) | brak | brak |

### 2.1. Ocena

- **`langchainjs-app`** jako jedyny ma ewaluacje, hostowane w LangSmith i lokalne. Nie używa `traceable`, a jego redakcja nie jest podłączona.
- **`production-ai-agent`** najlepiej śledzi własne funkcje przez `traceable`, ale nic nie redaguje. Jego `.env.example` psuje start aplikacji.
- **`support-operations-agent`** ma poprawną konfigurację i `.env.example`. Nie przejął ewaluacji i ma `traceable` tylko w jednym miejscu.

### 2.2. Luki wspólne dla wszystkich trzech

- Brak `hideInputs` / `hideOutputs` lub `anonymizer`, więc pełne treści i PII trafiają do LangSmith.
- `langsmith` niezadeklarowany jako zależność albo z wersją `"latest"`.
- Brak skryptu tworzącego dataset.
- Ewaluacje nie są bramką w CI.

---

## 3. Co wziąć do szablonu

**LangGraph**

- `PostgresSaver` z `setup()` i zamykaniem puli przy wyłączaniu aplikacji (`langchainjs-app`, uzupełnione o zamykanie).
- HITL z `interrupt`, walidacją Zod payloadu wznowienia, fail-closed i approve / edit / reject (`langchainjs-app/src/graphs/hitl/`) oraz endpoint wznowienia z `Command({ resume })`.
- Time travel: replay i fork (`production-ai-agent/src/graphs/debugTimeTravel.ts`).
- Functional API nad czystą logiką biznesową (`production-ai-agent/src/workflows/`).
- `thread_id` z prefiksem i walidacją, rozszerzony o `accountId` / `userId`.
- `streamMode: ["updates", "messages", "custom"]` (`langchainjs-app/src/streaming/examples.ts`).
- Dołożyć: `recursionLimit` w każdym wywołaniu, stan w Zod albo `Annotation` z jawnym `reducer`, `MessagesAnnotation`, `BaseStore` dla pamięci długoterminowej, `langgraph.json`.

**LangSmith**

- Walidacja env z `superRefine` (`langchainjs-app/src/config/environment.ts`).
- `configureLangSmith()` i `.env.example` z `LANGSMITH_TRACING=false` (`support-operations-agent`).
- `traceable` na retrievalu i narzędziach (`production-ai-agent`).
- `evaluate()` i lokalne ewaluatory (`langchainjs-app/src/evaluation/`).
- Dołożyć: `anonymizer` albo `hideInputs` / `hideOutputs`, HMAC-SHA256 zamiast 32-bitowego hasha, `langsmith` jako przypiętą zależność, skrypt tworzący dataset, ewaluacje jako bramkę w CI.
