# Pierwsza odpowiedź modelu (S-01) — Plan Brief

> Full plan: `context/changes/first-model-reply/plan.md`

## What & Why

Pracownik wysyła wiadomość przez `POST /v1/chat` i dostaje odpowiedź modelu w JSON. To pierwszy krok, który łączy Nest z wymiennym modelem, zanim dojdzie agent (S-02). Ten krok ujawnia problemy z kluczami i fabryką modelu. Koszt jest liczony od pierwszego wywołania, a nie dopiero w etapie 17.

## Starting Point

Aplikacja Nest ma tylko `GET /v1/health` i `GET /v1/ready`. Rdzeń (`createCore`) buduje modele ról z jednym `MODEL_TIMEOUT_MS`, bez `maxTokens`. OpenRouter nie ma timeoutu (ustalenie 53). Testy HTTP nie umieją podstawić modelu.

## Desired End State

- `curl -X POST /v1/chat -d '{"message":"Cześć"}'` zwraca `{"reply":"..."}` z nagłówkiem `x-request-id`.
- Log ma wpis `chat reply` z tokenami i `costUsd`.
- Każda rola modelu ma własne `maxTokens` i timeout, także u OpenRoutera.
- Brak `usage_metadata` daje warn i zwiększa licznik.
- Timeout modelu daje 504 u każdego dostawcy.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| LangSmith w S-01 | Nie, zostaje w S-08 | Roadmapa wydzieliła trace'y do osobnego wycinka, mimo że etap 3 planu alternatywnego je zawiera. |
| Body odpowiedzi | `{ reply }`, `requestId` w nagłówku, koszt tylko w logu | Kontrakt nie zdradza cen klientowi i nie zmieni się, gdy w S-02 dojdzie agent. |
| `maxTokens` i timeout | Zmienne na rolę: `*_MAX_TOKENS` z wartościami domyślnymi, puste `*_TIMEOUT_MS` = `MODEL_TIMEOUT_MS` | Każda rola ma osobne ustawienia, a istniejące `.env` dalej działają. |
| Timeout OpenRoutera | Podklasa `TimedChatOpenRouter` w `src/models/` | Fabryka dalej zwraca `BaseChatModel`, a `withConfig` tego nie daje. |
| Brak `usage_metadata` | Warn w logu + licznik `missingUsageTotal` w rdzeniu | Brak danych jest widoczny i policzony, a nie liczony jako 0, jak w 11.3. |
| Klucz tabeli cen | Pełny spec z env, np. `openai:gpt-4.1-mini-2025-04-14` | Ten sam model u OpenRoutera i u dostawcy ma inną cenę, a snapshot zgadza się z `.env.example`. |
| Limit wiadomości | `MAX_INPUT_CHARS` (4000) w DTO, przekroczenie = 400 | Endpoint bez klucza API nie płaci za długie wejścia. |
| Kod przy timeoucie | Zawsze `504 RUN_TIMEOUT` (nowa reguła dla `APIConnectionTimeoutError`) | Klient dostaje jeden kod za to samo zjawisko, niezależnie od dostawcy. |
| Model endpointu | `core.models.utility` (`MODEL`, `MODEL_MAX_RETRIES`) | Rola `agent` ma 0 ponowień, bo ponawia ją middleware, którego jeszcze nie ma. |

## Scope

**In scope:**
- zmienne ról w env, `maxTokens` w fabryce, podklasa OpenRoutera, datowane snapshoty w `.env.example`;
- `estimateCostUsd` z tabelą cen, rejestr użycia z licznikiem braków, `APIConnectionTimeoutError` → 504;
- `replyOnce` w `src/agents/`, `ChatModule` z `POST /v1/chat`, `forRoot` z `CoreOverrides` do testów.

**Out of scope:** LangSmith (S-08), agent i narzędzia (S-02), SSE i historia (S-03, S-04), klucz API (S-09), Prometheus (etap 17), ponawianie przez middleware i model zapasowy (S-10).

## Architecture / Approach

Kontroler Nest (`src/api/chat/`) waliduje body i przekazuje `req.id` do `ChatService`. Serwis woła `replyOnce` z rdzenia (`src/agents/chat-reply.ts`) z modelem `utility` i `AbortSignal.timeout(RUN_TIMEOUT_MS)`. `replyOnce` wywołuje model i przekazuje odpowiedź do `UsageRecorder` (`src/observability/`). Ten liczy koszt z `DEFAULT_MODEL_PRICES` albo zwiększa licznik braków. Serwis loguje `chat reply` i zwraca `{ reply }`. Błędy idą przez `toAppError` i `AppExceptionFilter`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Role modeli | `maxTokens` i timeout na rolę, OpenRouter z timeoutem, snapshoty | Podklasa zależy od wewnętrznych `_generate` i `_streamResponseChunks`. Aktualizacja pakietu może ją zepsuć, a wtedy test to wyłapie. |
| 2. Koszt i błędy | `estimateCostUsd`, licznik braków `usage`, 504 przy timeoucie | Ceny w tabeli starzeją się. `asOf` i `source` mówią, skąd i z kiedy są. |
| 3. Endpoint `POST /v1/chat` | Działający endpoint z testami HTTP na `fakeModel()` | `forRoot` zmienia sposób składania `AppModule`, a testy health i błędów muszą dalej przechodzić. |

**Prerequisites:** S-00 zrobione (testy i bramka); klucz jednego dostawcy do sprawdzeń ręcznych.
**Estimated effort:** ~2–3 sesje, 3 fazy.

## Open Risks & Assumptions

- Endpoint działa bez uwierzytelniania aż do S-09. Koszt jednego żądania ograniczają `MAX_INPUT_CHARS`, `MODEL_MAX_TOKENS` i timeouty, ale liczby żądań nic nie ogranicza. Nie wystawiaj aplikacji publicznie przed S-09.
- U OpenRoutera timeout obejmuje całe wywołanie z ponowieniami, a u OpenAI i Anthropic jedną próbę.
- Datowane snapshoty i ceny trzeba sprawdzić u dostawców w dniu implementacji.
- Licznik braków żyje w pamięci procesu. Do etapu 17 widać go w logu i w testach.

## Success Criteria (Summary)

- `curl` na `POST /v1/chat` zwraca odpowiedź modelu, a log ma koszt w USD.
- Zła wiadomość daje 400 bez wywołania modelu, a timeout daje 504.
- `npm run typecheck && npm run lint && npm test` jest zielone, a wszystkie nowe zachowania mają testy na `fakeModel()`.
