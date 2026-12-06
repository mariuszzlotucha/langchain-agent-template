# Odporność agenta na awarie modelu, ochrona PII i limit żądań — Plan Brief

> Full plan: `context/changes/agent-guardrails/plan.md`

## What & Why

Pracownik obsługi ma dostać odpowiedź mimo chwilowej awarii modelu. Dane osobowe klientów nie mogą trafiać do dostawcy modelu. Zbyt częste żądania mają dostać odmowę 429, zanim wygenerują koszt. To slice S-10 roadmapy: zadania 5.3 (PII, ponawianie, model zapasowy) i 10.4 (limit żądań) oraz model zagrożeń. Kolejność middleware decyduje o tym, czy fallback w ogóle się uruchamia, a błąd jest cichy. Dlatego test przypina kolejność, a sprawdzenie ręczne obejmuje zły klucz modelu.

## Starting Point

Stos agenta (`src/middleware/stack.ts`) ma tylko limity wywołań, HITL i sanitizer błędów narzędzi. Model zapasowy jest już budowany z `FALLBACK_MODEL` (`src/composition.ts:208`), ale nikt go nie używa. Agent ma `maxRetries: 0`, więc dziś każda awaria dostawcy kończy turę błędem. PII jest redagowane tylko w trace'ach (`redactText`). Nie ma limitu żądań ani modelu zagrożeń.

## Desired End State

Główny model dostaje 3 próby, potem odpowiada model zapasowy. Zły klucz (401) nie jest ponawiany i od razu przechodzi na model zapasowy. Strumień wysyła `retry`, gdy tokeny nieudanej próby trzeba wyrzucić. `get_ticket` i `search_knowledge_base` są ponawiane, `request_refund` nigdy. Model nie widzi e-maila, karty, IBAN PL ani telefonu PL. Pięć endpointów z modelem ma wspólny limit na użytkownika z `429` i `Retry-After`. `docs/THREAT-MODEL.md` odsyła każde zabezpieczenie do kodu.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Typy PII | E-mail, karta (maska), IBAN PL, telefon PL, jak `redactText` | Jedna definicja PII dla trace'ów i modelu, reguły już przetestowane. |
| Budowa PII | Wbudowane `piiMiddleware` na typ + test kroków `RECURSION_LIMIT` | API LangChain v1. Koszt dodatkowych węzłów mierzy test, a nie zgadywanie. |
| Zakres PII | Wejście pracownika i wyniki narzędzi, bez wyjścia | Model nie dostaje PII. Przepisanie wyjścia gubi `usage_metadata`. |
| Kolejność | `modelFallback` → `modelRetry({ onFailure: "error" })` | Odwrotna kolejność daje 1 próbę albo brak fallbacku (ustalenia 1–2). |
| Strumień przy ponowieniu | Nowe zdarzenie SSE `retry` z middleware `ModelAttemptReset` | Klient nie skleja urwanej odpowiedzi z nową. |
| Budżet czasu | `loadEnv` odrzuca 3×model + 3×fallback + opóźnienia > `RUN_TIMEOUT_MS`; `MODEL_TIMEOUT_MS` 30 s | Zła konfiguracja wychodzi przy starcie, a nie na produkcji. |
| Co ponawiać | Jawne `retryOn`: znacznik `getRetryable`, a bez niego status 400–409/413 = bez ponowienia | Znacznik ustawia tylko `AsyncCaller`, więc bez tego 401 bywa ponawiany (przegląd planu F2). |
| Koszt po fallbacku | Wycena według `ls_model_name` per wywołanie; nieudana próba = `costUsd: null` | Bez tego tura z fallbackiem ma cenę głównego modelu (przegląd planu F3). |
| Retry narzędzi | `toolRetryMiddleware` dla `get_ticket` i `search_knowledge_base`, bez `AppError` | Chwilowa awaria nie daje `TOOL_ERROR`. Zwrot nie wykona się dwa razy. |
| Zakres 429 | 4 endpointy z zadania 10.4 + `POST /v1/chat`, wspólny licznik | Żaden endpoint z kosztem modelu nie omija limitu. |
| Licznik | `PgRateLimiter` z Postgresem, `InMemoryRateLimiter` bez niego | Zgodnie z `createPersistence`, limit wspólny dla instancji. |
| Model zagrożeń | Tabela z odsyłaczami do plików i testów, luki jako `T<n>` | Dokument jest sprawdzalny, a nie deklaratywny. |

## Scope

**In scope:** fallback i retry modelu, retry narzędzi, zdarzenie SSE `retry`, walidacja czasów, 4× `piiMiddleware`, port `RateLimiter` z dwiema implementacjami, migracja `006_rate_limits`, `RATE_LIMITED` → 429, `RateLimitGuard` na 5 endpointach, `docs/THREAT-MODEL.md`, `T28`/`T29`, aktualizacja zadań 5.3 i 10.4, ustaleń i README.

**Out of scope:** guardrail długości wejścia, podsumowanie, dynamiczny prompt i przycinanie z 5.3; PII w grafie triage (`T28`); PESEL, nazwiska i adresy; `applyToOutput`; limit na `GET`; wyjątek limitu dla powtórki `Idempotency-Key`; ponawianie `request_refund`.

## Architecture / Approach

`wrapModelCall` (od zewnątrz): fallback → retry → `ModelAttemptReset` → `StructuredAnswerRetry`. `wrapToolCall`: HITL → `ToolErrorSanitizer` → `toolRetry`. PII działa w `beforeModel` po `RunLimitReset`, przed limitami, i przepisuje stan, więc dane nie zostają też w checkpointcie. Limit żądań to port w rdzeniu i guard Nest, który działa po globalnym `ApiKeyIdentityGuard`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Odporność modelu | Fallback, retry modelu i narzędzi, `retry` w SSE, walidacja czasów, koszt według modelu | Cicha zła kolejność; lokalny `.env` z 60 s przestanie startować |
| 2. Redakcja PII | 4× `piiMiddleware` na wejściu i w wynikach narzędzi | Dodatkowe węzły mogą przekroczyć `RECURSION_LIMIT` 25 |
| 3. Limit żądań | Port, adaptery, migracja `006`, guard, 429 z `Retry-After` | Kolejność guardów globalnego i kontrolera |
| 4. Model zagrożeń i dokumenty | `THREAT-MODEL.md`, `T28`/`T29`, plan zgodny z kodem | Odsyłacze rozjadą się z kodem |

**Prerequisites:** S-02 i F-02 (done); Docker dla `npm run test:integration`; do sprawdzenia ręcznego klucz drugiego dostawcy dla `FALLBACK_MODEL`.
**Estimated effort:** ~1 przebieg `/goal` na 4 fazy plus sprawdzenia ręczne.

## Open Risks & Assumptions

- `request.runtime.writer` musi być dostępny w `wrapModelCall`. Plan każe to sprawdzić w typach przed implementacją.
- `piiMiddleware` skanuje `String(msg.content)`. Treść w postaci tablicy bloków nie jest skanowana. Wiadomości z API i wyniki narzędzi są dziś stringami.
- Reguła telefonu (9 cyfr) może trafić w inne numery. Test sprawdza identyfikatory ticketów i kwoty.
- Historia rozmowy pokazuje zredagowaną wiadomość pracownika. To decyzja, a nie błąd.

## Success Criteria (Summary)

- Przy złym kluczu głównego modelu pracownik dostaje odpowiedź modelu zapasowego, a bez niego szybki, czysty błąd.
- Dane osobowe z wiadomości i z ticketu nie pojawiają się w wywołaniu modelu.
- Trzecie żądanie przy limicie 2 dostaje `429` z `Retry-After`, a model nie jest wołany.
