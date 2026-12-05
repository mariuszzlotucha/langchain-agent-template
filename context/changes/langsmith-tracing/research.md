---
date: 2026-12-05T16:07:50+01:00
researcher: Claude (Opus 5.5)
git_commit: 803d02d889907b57f7d5d478d6a15ffd27bb04bb
branch: langsmith-tracing
repository: langchain-agent-template
topic: "LangSmith dla biegów agenta: requestId w metadanych, ochrona danych w trace'ach, koszt biegów przerwanych, oryginalne błędy narzędzi"
tags: [research, observability, langsmith, callbacks, tracing, S-08]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (Opus 5.5)
---

# Research: LangSmith dla biegów agenta

**Date**: 2026-12-05T16:07:50+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 803d02d
**Branch**: langsmith-tracing
**Repository**: langchain-agent-template

## Research Question

Jak podpiąć LangSmith do biegów agenta (`createAgent` w `askSupportAgent` i podobnych wywołań), żeby:
1. każdy bieg miał `requestId` w metadanych i łączył się z logiem żądania,
2. dane wrażliwe nie trafiały do trace'ów (anonymizer, `hideInputs`, `hideOutputs`, `userIdHash` zamiast `userId`),
3. callbacki biegu rejestrowały koszt każdego wywołania modelu, także w biegach przerwanych limitem albo czasem,
4. callbacki rejestrowały oryginalne błędy narzędzi ukryte przez `ToolErrorSanitizer`?

Co daje `langsmith` 0.12.0 i `@langchain/core` 1.5.2, a co trzeba napisać samemu?

## Summary

- **Slice.** Zmiana to S-08 `langsmith-tracing` (`context/foundation/roadmap.md:161-172`). Zakres: zadanie 1.2, `requestId` z zadania 10.7, koszt biegów przerwanych (F2) i oryginalne błędy narzędzi (komentarz `ai-review` do PR #7).
- **`replyOnce` już nie istnieje.** Zmiana S-02 go usunęła (`context/archive/2026-12-05-agent-ticket-lookup/plan.md:391`). Jedynym wywołaniem agenta w `src/` jest `askSupportAgent` (`src/agents/support/ask.ts:41-48`), a woła go tylko `ChatService` (`src/api/chat/chat.service.ts:16`).
- **Co daje biblioteka.**
  - `Client` z `langsmith` ma `anonymizer`, `hideInputs`, `hideOutputs` i `hideMetadata`.
  - `createAnonymizer` jest w `langsmith/anonymizer`.
  - `LangChainTracer` jest w `@langchain/core`.
  - Metadane z `invoke` przechodzą do każdego biegu potomnego.
  - `handleLLMEnd` dostaje `usage_metadata`.
  - `handleToolError` dostaje oryginalny błąd narzędzia, zanim złapie go `ToolErrorSanitizer`.
- **Co trzeba napisać.**
  - `createTracing` z własnym `Client` i tracerem.
  - Funkcję `redactText` i `hmacId`.
  - Konfigurację biegu z `requestId`.
  - Handler callbacków na każde żądanie: liczy koszt z `handleLLMEnd` i loguje błędy narzędzi.
  - Logowanie błędów parsowania argumentów: tych `handleToolError` nie dostaje.
  - Ochronę surowego błędu narzędzia przed wyjściem do trace'u.
- **Pułapka 1: planowany `Client` wyłącza anonymizer.** Plan zadania 1.2 przekazuje `hideInputs: env.LANGSMITH_HIDE_INPUTS`. Domyślna wartość tej zmiennej to `false`, a `Client` liczy `config.hideInputs ?? config.anonymizer` (`node_modules/langsmith/lib/client.js:952-957`). Jawne `false` wygrywa z anonymizerem, a `processInputs` przy `false` zwraca wejścia bez zmian (`client.js:1296-1299`). Wejścia i wyjścia poszłyby więc do LangSmith bez maskowania. Poprawka: `true` przy fladze, a w przeciwnym razie `undefined` albo sam anonymizer.
- **Pułapka 2: surowy błąd narzędzia trafia do trace'u.** `ToolErrorSanitizer` ukrywa błąd przed modelem, ale nie przed LangSmith. `handleToolError` odpala w `StructuredTool.call` (`node_modules/@langchain/core/dist/tools/index.js:144-146`) przed `catch` middleware. Tracer zapisuje wtedy surowy tekst błędu w biegu narzędzia. Ten tekst czyści tylko `anonymizer` (`processError`, `client.js:1344-1349`). `hideInputs` i `hideOutputs` go nie obejmują.
- **Koszt biegów przerwanych da się policzyć, ale nie w całości.**
  - Handler z `handleLLMEnd` łapie każde wywołanie modelu zakończone przed przerwaniem.
  - Wywołanie przerwane sygnałem nie ma użycia, gdy dostawca respektuje sygnał. Wtedy jest `handleLLMError`.
  - Gdy dostawca ignoruje sygnał, `handleLLMEnd` przychodzi po odrzuceniu `invoke`.
  - Częściowe użycie istnieje tylko na ścieżce strumieniowej.

## Detailed Findings

### 1. Co już decyduje plan

- **Zadanie 1.2 „Obserwowalność”** (`docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md:37-86`) planuje:
  - `src/observability/redact.ts`: `hmacId(value, secret)` daje `"h_" + HMAC-SHA256.hex.slice(0,32)`; `redactText` daje `[EMAIL]`, `[IBAN]`, `[CARD]` i `[PHONE]`.
  - `src/observability/langsmith.ts`: `anonymizeTraceValues = createAnonymizer(...)` (l.50), `interface Tracing { client; callbacks; flush() }` (l.51) i `createTracing(env)` (l.52-54).
  - Dwa testy (l.72-73).
- **Zadanie 1.3** (`etap-01…:88-108`): `Core.tracing`; `close()` najpierw woła `tracing.flush()`. Dziś `close()` ma tylko komentarz o tym miejscu (`src/composition.ts:112-113`).
- **`zasady.md:13-21`:** każde wywołanie agenta dostaje `callbacks: core.tracing.callbacks`, `runName`, `tags`, `metadata` i `signal`. Wolno przekazać tylko `userIdHash`.
- **`etap-05-agent.md:281-283`:** `buildSupportRunConfig` daje:
  - `runName: "support-agent"`,
  - `tags: ["agent:support", "tenant:…"]`,
  - `metadata: { tenantId, userIdHash, conversationId }`.
- **Zadanie 10.7** (`etap-10…:370-419`): `requestId` w metadanych biegu, z `req.id`. Test „puts requestId into support run metadata” (l.399-407).
- **Zadanie 11.3** (`etap-11…:321, 349-354`): `createTracing(env, extraHandlers?)` i `MetricsCallbackHandler`. Ten handler czyta `usage_metadata` w `handleLLMEnd` i usuwa wpisy starsze niż 10 minut, „bo przerwany bieg może nie wywołać ani `handleLLMEnd`, ani `handleLLMError`”.
- **Zadanie 11.27** (`etap-11…:1865+`): `describeErrorForLog` zostawia tylko `{name, code?, status?}`.
- **Decyzje odroczone do S-08:**
  - F2 „Koszt nieudanych biegów nie jest liczony” (`context/archive/2026-12-05-agent-ticket-lookup/reviews/impl-review.md:45-62`).
  - F1: logowanie w `ToolErrorSanitizer` pominięte, „brak loggera w rdzeniu” (tamże, l.43).
- **Env już istnieje:**
  - `LANGSMITH_TRACING`, `LANGSMITH_HIDE_INPUTS`, `LANGSMITH_HIDE_OUTPUTS`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` (`src/config/env.ts:73-77`).
  - Wymóg klucza przy włączonym śledzeniu (`env.ts:125-130`).
  - `REDACTION_HMAC_SECRET` (`env.ts:72`).
  - W `src/` nikt jeszcze nie używa żadnej z tych zmiennych.

### 2. `requestId` w metadanych i powiązanie z logiem

- **Źródło `requestId`.** `resolveRequestId` (`src/api/common/request-id.ts:11-21`) ustawia `req.id` i nagłówek `x-request-id`. Kontroler przekazuje `String(req.id)` do serwisu (`src/api/chat/chat.controller.ts:26`). `askSupportAgent` dostaje `requestId` (`src/agents/support/ask.ts:16`), ale nie przekazuje go do `invoke` (`ask.ts:44`). Używa go tylko do logów użycia.
- **Biblioteka:** `config.metadata` z `invoke` trafia do wszystkich biegów potomnych.
  - Model łączy je z kluczami `ls_*` (`node_modules/@langchain/core/dist/language_models/chat_models.js:214-216`).
  - Narzędzie podaje je do `CallbackManager.configure` (`@langchain/core/dist/tools/index.js:124`).
  - LangGraph dokłada `langgraph_*` (`@langchain/langgraph/dist/pregel/algo.js:274-281`), a `createAgent` dokłada `ls_integration` i `lc_agent_name` (`langchain/dist/agents/ReactAgent.js:55-58`).
  - Próba na `fakeModel()` potwierdziła `requestId` w metadanych `handleChatModelStart` i `handleToolStart` (skrypt agenta: `/tmp/claude-1000/s/203943947260/scratchpad/x.mjs`).
- **Do napisania:**
  - Konfiguracja biegu (wg planu `buildSupportRunConfig`) z `metadata: { requestId, tenantId, userIdHash }`, `runName`, `tags` i `callbacks`.
  - Przekazanie jej w `ask.ts:44`.
  - W drugą stronę: LangSmith jest przeszukiwalny po metadanych, więc `requestId` z logu odnajduje bieg. Opcjonalnie `config.runId` ustala identyfikator korzenia biegu (ustalenie 36) i można go zalogować.
- **Zastrzeżone klucze.** Nie nazywaj własnych kluczy `ls_*`, `langgraph_*` ani `usage_metadata`: tracer zapisuje `usage_metadata` w metadanych biegu (`@langchain/core/dist/tracers/tracer_langchain.js:108-118`).

### 3. Dane wrażliwe w trace'ach

- **Opcje `Client`** (`node_modules/langsmith/lib/client.d.ts:33-36`):
  - `anonymizer` to `(values) => KVMap | Promise<KVMap>`.
  - `hideInputs`, `hideOutputs` i `hideMetadata` to `boolean` albo funkcja (synchroniczna albo asynchroniczna).
  - `true` wysyła `{}`, `false` wysyła bez zmian, funkcja przekształca (`client.js:1296-1330`).
- **Kolejność:** `hideX ?? anonymizer ?? env` (`client.js:952-957`). Zmienne `LANGSMITH_HIDE_*` działają tylko jako ostatni fallback i tylko przy wartości `"true"` (`client.js:1036-1038`). Skutek dla planu: zobacz pułapkę 1 w Summary.
- **Anonymizer obejmuje też metadane i błędy.** Metadane: przez `hideMetadata ?? anonymizer`. Błędy: przez `processError`, który woła `anonymizer({ error })`.
- **`createAnonymizer`** (`langsmith/lib/anonymizer/index.js:57`):
  - Klonuje dane przez JSON i przechodzi po liściach-stringach.
  - Domyślne `maxDepth` to 10 (`index.js:7`): stringi głębiej nie są maskowane.
  - Trzeba podać `maxDepth` jawnie (np. 24, jak `createSecretAnonymizer`, `index.js:268`) i mieć test na wiadomości z blokami treści.
  - `createSecretAnonymizer` z regułami sekretów (`[SECRET_DETECTED]`) to gotowy dodatek do własnego `redactText`.
- **`userIdHash`:** kontekst narzędzi ma już tylko `userIdHash` (`src/tools/tool-context.ts:4-7`); `DEMO_USER_ID_HASH` czeka na S-09 (l.12). Do metadanych przekazać `userIdHash`, nigdy `userId`. `hmacId` z `REDACTION_HMAC_SECRET` jest w planie (1.2), w kodzie go nie ma.
- **Domyślny tracer.** Przy `LANGSMITH_TRACING=true` core dokłada domyślny `LangChainTracer`, jeśli w callbackach nie ma handlera o nazwie `langchain_tracer` (`@langchain/core/dist/callbacks/manager.js:534-538`). Ten tracer używa singletonu klienta bez anonymizera.
  - Każde wywołanie poza konfiguracją biegu (skrypty, ewaluacje, bezpośredni `model.invoke`) wyśle więc trace bez maskowania.
  - Potwierdza to ustalenie 16 (`docs/plan-implementacji/ustalenia.md:24`).
  - Wniosek: każde wywołanie modelu musi mieć `callbacks: tracing.callbacks`. Jeśli `createTracing` nie ustawia procesowo `LANGSMITH_TRACING`, trzeba to opisać jako ograniczenie.
- **`TracePolicy`** jest ustawiane tylko per `RunnableSequence` (`@langchain/core/dist/runnables/base.d.ts:591`). Dla `createAgent` nie pomaga.

### 4. Koszt każdego wywołania modelu, także w biegach przerwanych

- **Dziś** `askSupportAgent` liczy użycie z `state.messages` po udanym `invoke` (`src/agents/support/ask.ts:50-60`). `catch` przerabia każdy błąd na `runTimeoutError` i rzuca dalej (`ask.ts:46-48`). Bieg z `RUN_LIMIT_EXCEEDED` albo `RUN_TIMEOUT` nie zostawia więc kosztu w logu (F2).
- **Biblioteka:**
  - `handleLLMEnd` dostaje użycie w `output.generations[0][0].message.usage_metadata`.
  - `llmOutput.tokenUsage` jest tylko na ścieżkach strumieniowych (`chat_models.js:262, 299`); z `fakeModel` było `{}`.
  - Jedno wywołanie modelu to jeden bieg LLM w callbackach (ustalenie 34).
  - Metadane (`requestId`) mają tylko hooki startowe (`handleChatModelStart`, `handleToolStart`, `handleChainStart`). Hooki końca i błędu dostają `runId` i `parentRunId`, ale bez metadanych (`@langchain/core/dist/callbacks/base.d.ts:45-125`).
- **Przerwanie sygnałem** (próba na `fakeModel`, `AbortSignal.timeout(30)`, model 150 ms):
  - `invoke` odrzuca od razu z `TimeoutError`, bo `Runnable` ściga wywołanie z sygnałem (`@langchain/core/dist/runnables/base.js:165`).
  - Model respektuje sygnał: `handleLLMError(AbortError)`, użycia brak.
  - Model ignoruje sygnał: `handleLLMEnd` z pełnym użyciem przychodzi **po** odrzuceniu `invoke`.
  - Częściowe użycie (`ModelAbortError.partialMessage`, `chat_models.js:279-292`) jest tylko na ścieżce strumieniowej.
  - Nie sprawdzono, czy SDK Anthropic, OpenAI i OpenRouter respektują sygnał.
- **Limit `modelCallLimitMiddleware` z `exitBehavior: "error"`** (`src/middleware/stack.ts:31-35`) rzuca przed wywołaniem modelu, więc zablokowane wywołanie nic nie kosztuje. To wniosek z lektury, bez próby. Wcześniejsze wywołania tego biegu zakończyły się i miały swoje `handleLLMEnd`. Ustalenie 55 (`ustalenia.md:44`): domyślnie `GraphRecursionError` po 5 wywołaniach.
- **LangSmith a koszt.** Biblioteka nie liczy kosztu po stronie klienta: `UsageMetadata` ma tylko pola `*_cost` (`langsmith/lib/schemas.d.ts:729-748`). LangSmith liczy koszt na serwerze z `usage_metadata`, `ls_model_name` i swojego cennika. Tego nie sprawdzono w kodzie. Lokalny koszt w logu wymaga własnego kodu.
- **Do napisania: handler na każde żądanie**, przekazany w `callbacks` obok tracera (`createTracing(env, extraHandlers?)` z zadania 11.3):
  - w `handleChatModelStart` zapisuje `runId → { requestId, model }`;
  - w `handleLLMEnd` woła istniejący `UsageRecorder.record(spec, message, requestId)` (`src/observability/model-usage.ts:15-19`) i sumuje;
  - w `handleLLMError` liczy wywołania bez użycia.
  - `askSupportAgent` czyta sumę z handlera także w `catch` i loguje koszt przed rzuceniem błędu.
  - Spec modelu: dziś `deps.spec` (`ask.ts:11`). Odczyt z `ls_model_name` tego nie zastąpi: `fakeModel` nie ma `ls_model_name` (ustalenie 34).
- **Kolejność i tło.**
  - Handlery bez `_awaitHandler: true` idą do kolejki tła (`@langchain/core/dist/callbacks/base.js:65`, `manager.js:112`).
  - Żeby suma była gotowa po `invoke`, handler kosztu powinien mieć `super({ _awaitHandler: true })`.
  - Wywołanie, które skończy się po odrzuceniu `invoke`, zostawi `handleLLMEnd` po zalogowaniu wyniku. Handler może je zalogować osobno z `requestId` („late usage”) albo je pominąć. To wybór do planu.
- **Zastąpienie liczenia z wiadomości.** Handler może zastąpić `modelReplies` (`ask.ts:76-86`). Ta funkcja istnieje, bo `toolStrategy` dokłada wiadomość bez `usage_metadata` (ustalenie 56). Handler jej nie widzi, bo to nie jest wywołanie modelu. Obie metody muszą dać tę samą sumę w udanym biegu, więc to dobry test.

### 5. Oryginalne błędy narzędzi ukryte przez `ToolErrorSanitizer`

- **Middleware** (`src/middleware/tool-error-sanitizer.ts:24-37`) łapie błąd i zwraca stały `ToolMessage`. Błędu nigdzie nie zapisuje.
- **Biblioteka:**
  - `StructuredTool.call` woła `runManager.handleToolError(e)` i rzuca dalej (`@langchain/core/dist/tools/index.js:144-146`).
  - Dzieje się to w `baseHandler` ToolNode (`langchain/dist/agents/nodes/ToolNode.js:209-262`), czyli przed `catch` w `wrapToolCall` (`ToolNode.js:282-288`).
  - Próba potwierdziła: `handleToolError` dostał „SECRET /srv/path db password=xyz”, a model zobaczył `TOOL_ERROR`.
- **Wyjątek: błędne argumenty.** `ToolInputParsingException` powstaje przed `handleToolStart` (`tools/index.js:104-121`). Nie ma wtedy biegu narzędzia ani `handleToolError`. Te błędy zobaczy tylko `catch` middleware (`ToolInvocationError`).
- **Do napisania, dwie drogi:**
  - **A.** Handler callbacków z `handleToolError`: `runId → requestId` z `handleToolStart`, potem log. Nie obejmuje błędów parsowania.
  - **B.** Hak w `ToolErrorSanitizer` (np. `onToolError(error, { toolName, requestId })`) wstrzykiwany z `createCore`, gdzie jest logger (`src/composition.ts:90`). Obejmuje oba rodzaje błędów. `requestId` w `wrapToolCall` można wziąć z kontekstu biegu (trzeba by dodać `requestId` do `ToolContextSchema`) albo z metadanych `ToolRuntime` (ustalenie 41, niesprawdzone w tej zmianie).
- **Sprzeczność do rozstrzygnięcia w planie.** Zadanie 11.27 (`describeErrorForLog`) zostawia w logu tylko `{name, code?, status?}`, a S-08 chce „oryginalnych błędów”. Treść błędu może nieść sekrety. Plan musi wybrać: treść po `redactText`, treść tylko na `debug` albo sama nazwa i kod.
- **Trace.** Niezależnie od logu surowy błąd trafia do biegu narzędzia w LangSmith (pułapka 2). Anonymizer musi więc maskować też ścieżki i sekrety, nie tylko PII.

## Code References

- `src/agents/support/ask.ts:41-48`: `invoke` bez `callbacks`, `metadata`, `runName`, `tags`.
- `src/agents/support/ask.ts:50-67`: koszt tylko z udanego biegu.
- `src/agents/support/support.agent.ts:27-36`: `createAgent` z `name: "support"`.
- `src/middleware/tool-error-sanitizer.ts:24-37`: `catch` bez logowania.
- `src/middleware/stack.ts:31-35`: limit modelu z `exitBehavior: "error"`.
- `src/observability/model-usage.ts:13-56`: `UsageRecorder` do użycia w handlerze.
- `src/composition.ts:32-43, 101-115`: `Core` bez `tracing`; `close()` z miejscem na `flush()`.
- `src/api/chat/chat.service.ts:13-37`: log „chat reply” z `requestId`; przy błędzie nie loguje kosztu.
- `src/config/env.ts:72-77, 125-130`: zmienne LangSmith i HMAC.
- `node_modules/langsmith/lib/client.js:952-958, 1036-1038, 1296-1349`: kolejność ukrywania, env, `processError`.
- `node_modules/langsmith/lib/anonymizer/index.js:7, 57, 268`: `maxDepth`.
- `node_modules/@langchain/core/dist/callbacks/manager.js:534-538`: domyślny tracer.
- `node_modules/@langchain/core/dist/singletons/callbacks.js:44-47`: `awaitAllCallbacks` czeka tylko na klienta-singleton.
- `node_modules/@langchain/core/dist/tools/index.js:104-121, 144-146`: parsowanie przed startem; `handleToolError` przed `rethrow`.
- `node_modules/langchain/dist/agents/nodes/ToolNode.js:209-262, 282-288`: kolejność callbacku i middleware.

## Architecture Insights

- `createTracing` i handlery należą do rdzenia (`src/observability/`), nie do `src/api/`. Granice z `tests/unit/architecture.test.ts` nie są naruszone, bo `langsmith` jest dozwolony poza `src/domain/`.
- **Flush.** `awaitAllCallbacks()` nie wystarczy przy własnym `Client`: czeka na kolejkę i na singleton (`singletons/callbacks.js:44-47`). `close()` musi wołać `client.awaitPendingTraceBatches()`, jak w planie 1.2.
- **Ważny import.** `Client` importuj z `"langsmith"` (`langsmith/lib/index.d.ts:1`). Ścieżka `langsmith/client` w 0.12.0 wskazuje na wygenerowaną klasę REST `Langsmith` (`node_modules/langsmith/client.js:670`).
- **Testy bez sieci.** Handler kosztu i błędów da się testować na `fakeModel()` i `createAgent`, bez LangSmith. Anonymizer da się testować jako czystą funkcję. Sprawdzenie, że `Client` przy `hideInputs` równym `false` nie maskuje, wymaga testu na `client.processInputs`. To metoda publiczna w JS; trzeba sprawdzić, czy też w `.d.ts`.

## Historical Context (from prior changes)

- `context/archive/2026-12-05-agent-ticket-lookup/reviews/impl-review.md:43`: F1, sanitizer bez logowania, bo rdzeń nie miał loggera. Dziś `Core.logger` istnieje (`src/composition.ts:34`), więc ta przeszkoda zniknęła.
- `context/archive/2026-12-05-agent-ticket-lookup/reviews/impl-review.md:45-62`: F2, wybrana poprawka B, czyli koszt przez callbacki w S-08.
- `context/archive/2026-12-05-agent-ticket-lookup/plan.md:47`: `callbacks`, `runName`, `tags` i `metadata` odroczone do S-08.
- `context/archive/2026-12-05-first-model-reply/plan.md:262`: `replyOnce` (S-01), potem usunięty w S-02 (`agent-ticket-lookup/plan.md:391`). Wzmianka o „replyOnce-podobnych wywołaniach” w pytaniu dotyczy dziś tylko `askSupportAgent`.
- `context/archive/2026-12-03-nest-app-skeleton/plan.md:41,118`: śledzenie do S-08; `close()` musi zrobić flush.
- Zadanie śledzenia to 1.2, nie 1.3. Zadanie 1.3 tylko składa `tracing` w `Core` i robi flush.

## Related Research

Brak wcześniejszych `research.md` o śledzeniu w `context/changes/` ani `context/archive/`.

## Open Questions

1. **Treść oryginalnego błędu narzędzia w logu:** zredagowana, tylko na `debug` czy tylko nazwa i kod (konflikt z zadaniem 11.27)?
2. **Droga dla błędów narzędzi:** A (`handleToolError`, bez błędów parsowania) czy B (hak w sanitizerze, oba rodzaje)? Skąd `requestId` w `wrapToolCall`: kontekst czy `runtime` metadata?
3. **Wywołania modelu zakończone po odrzuceniu `invoke`:** logować osobno czy pominąć?
4. **Domyślny tracer:** czy zabezpieczyć wywołania spoza konfiguracji biegu (skrypty, ewaluacje), które przy `LANGSMITH_TRACING=true` pójdą przez singleton bez anonymizera?
5. **Niesprawdzone:** czy SDK Anthropic, OpenAI i OpenRouter respektują `signal`; czy LangSmith liczy koszt bez jawnych `*_cost`; wynik anonymizera na prawdziwym ładunku wysłanym do LangSmith; zachowanie `modelCallLimitMiddleware` z `"error"` w callbackach (wniosek z lektury).
