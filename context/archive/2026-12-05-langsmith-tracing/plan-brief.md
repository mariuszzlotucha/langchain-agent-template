# Śledzenie biegów agenta w LangSmith (S-08) — Plan Brief

> Full plan: `context/changes/langsmith-tracing/plan.md`
> Research: `context/changes/langsmith-tracing/research.md`

## What & Why

Biegi agenta obsługi mają trafiać do LangSmith bez danych wrażliwych i łączyć się z logiem żądania przez `requestId`. Dziś bieg przerwany limitem albo czasem nie zostawia kosztu w logu (F2 z przeglądu S-02), a oryginalne błędy narzędzi ukryte przez `ToolErrorSanitizer` nigdzie nie trafiają (F1).

## Starting Point

`askSupportAgent` woła `invoke` bez `callbacks` i `metadata`. Koszt liczy z wiadomości po udanym biegu. Zmienne `LANGSMITH_*` są w env, ale nikt ich nie czyta. `Core` nie ma `tracing`, a sanitizer nie ma loggera.

## Desired End State

Przy `LANGSMITH_TRACING=true` każde `POST /v1/chat` daje w LangSmith bieg `support-agent` z `requestId`, `tenantId` i `userIdHash` w metadanych. E-maile, telefony, karty, IBAN-y i klucze są zamaskowane. Każde wywołanie modelu ma koszt w logu, także w biegu przerwanym (`chat run failed`) i spóźnionym (`late model usage`). Błąd narzędzia daje log `tool error` ze zredagowaną treścią, a model nadal widzi stały tekst.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Opcje `hideInputs`/`hideOutputs` | Tylko `true` albo brak pola | Jawne `false` wyłącza anonymizer (`client.js:952-957`), więc plan 1.2 wysyłałby dane bez maskowania. | Research |
| Zakres anonymizera | PII z 1.2 + `DEFAULT_SECRET_RULES`, `maxDepth: 24` | Surowy błąd narzędzia trafia do trace'u przed sanitizerem; domyślna głębokość 10 pomija zagnieżdżone treści. | Plan |
| Treść błędu narzędzia w logu | `warn`: nazwa, kod, zredagowany `message` do 500 znaków; stack tylko na `debug` | Daje się debugować bez surowych sekretów; szersze niż 11.27, więc 11.27 dostaje aktualizację. | Plan |
| Droga błędów narzędzi | Hak `onToolError` w `ToolErrorSanitizer`, `requestId` w `ToolContextSchema` | `handleToolError` nie widzi błędnych argumentów; hak widzi oba rodzaje. | Plan |
| Koszt wywołań | `RunUsageCollector` na żądanie z `handleLLMEnd`, `_awaitHandler: true` | Łapie każde zakończone wywołanie, także przed przerwaniem biegu. | Research |
| Użycie po odrzuceniu `invoke` | Osobny log `late model usage` z `requestId` | Każde płatne wywołanie trafia do logu. | Plan |
| Domyślny tracer bez anonymizera | Reguła + test, że konfiguracja biegu zawsze ma callbacki rdzenia | Bez globalnych efektów ubocznych; skrypty zostają opisanym ograniczeniem. | Plan |

## Scope

**In scope:**
- `redact.ts` (`redactText`, `hmacId`, `describeErrorForLog`), `langsmith.ts` (`createTracing`, `traceClientOptions`), `Core.tracing` i `flush` w `close()`.
- `buildSupportRunConfig` z `runName`, `tags`, `metadata` i `callbacks`; `requestId` w kontekście narzędzi.
- `RunUsageCollector` zamiast liczenia z wiadomości; logi `chat run failed` i `late model usage`.
- Hak błędów w `ToolErrorSanitizer` i log `tool error`.
- Ustalenia 57+, korekta zadania 1.2, wpis w `zasady.md`, aktualizacja 11.27.

**Out of scope:**
- `conversationId` i `thread_id` (S-03, S-04), tożsamość z klucza (S-09).
- Triage i ewaluacje z 10.7, Prometheus (11.3), dzienne zużycie (11.11), feedback i retencja trace'ów.
- Wyłączanie domyślnego tracera przez `process.env`, ochrona skryptów.

## Architecture / Approach

Wszystko w rdzeniu. `createCore` buduje `tracing` (klient z anonymizerem i `LangChainTracer`) oraz hak błędów narzędzi z loggerem. `askSupportAgent` na każde żądanie tworzy `RunUsageCollector`. Woła `invoke` z `buildSupportRunConfig`, czyli z callbackami rdzenia, kolektorem, metadanymi i kontekstem z `requestId`. Na końcu zamyka kolektor: przy sukcesie zwraca sumę, przy błędzie loguje ją i rzuca. `ChatService` podaje tylko `requestId` z `req.id`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Redakcja i klient LangSmith | Maskowanie, `createTracing`, `Core.tracing`, flush | Regexy sekretów maskują identyfikatory podobne do kluczy. |
| 2. Konfiguracja biegu z `requestId` | Metadane i callbacki w każdym biegu agenta | Zmiana sygnatury `demoToolContext` w testach. |
| 3. Koszt każdego wywołania modelu | `RunUsageCollector`, koszt przy limicie i czasie | Test spóźnionego `handleLLMEnd` zależy od kolejności asynchronicznej. |
| 4. Oryginalne błędy narzędzi | Hak w sanitizerze, log `tool error` | Redakcja regexami może przepuścić nieznany format sekretu. |
| 5. Dokumentacja i sprawdzenie na żywo | Ustalenia 57+, korekta planu, ręczny bieg w LangSmith | Wymaga klucza LangSmith do sprawdzenia ręcznego. |

**Prerequisites:** S-01 i S-02 zmergowane (są). Klucz LangSmith tylko do fazy 5.
**Estimated effort:** ~2 sesje, 5 faz.

## Open Risks & Assumptions

- Nie sprawdzono, czy SDK Anthropic, OpenAI i OpenRouter respektują `signal`. Plan obsługuje oba przypadki: `handleLLMError` przed zamknięciem albo `late model usage` po nim.
- LangSmith liczy koszt na serwerze z `ls_model_name`. Tego nie sprawdzano; lokalny koszt w logu tego nie wymaga.
- Wywołania poza `buildSupportRunConfig` (skrypty) przy `LANGSMITH_TRACING=true` idą przez domyślny tracer bez anonymizera.

## Success Criteria (Summary)

- Bieg w LangSmith da się znaleźć po `requestId` z nagłówka, bez PII i kluczy w treści.
- Bieg przerwany limitem albo czasem zostawia koszt w logu.
- Błąd narzędzia zostawia log ze zredagowaną przyczyną, a model widzi stały tekst.
