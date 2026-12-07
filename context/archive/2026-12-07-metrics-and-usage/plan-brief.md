# Metryki modelu w `/metrics` i zdarzenie `usage` — Plan Brief

> Full plan: `context/changes/metrics-and-usage/plan.md`

## What & Why

Wycinek S-22 roadmapy M-2 (zadania 11.3 i 11.12). Zespół czyta `GET /metrics` z opóźnieniem, kosztem i błędami wywołań modelu z etykietami `provider` i `model`. Pracownik widzi zużycie tokenów swojej tury. Na tych metrykach stoją breaker (S-11), budżety tokenów (S-12), hybryda (S-15), dashboard (S-24) i CI/CD (S-26).

## Starting Point

Koszt i tokeny tury liczy już `RunUsageCollector` z cennikiem według specu `<provider>:<model>`, ale tylko do logów. Nie ma `prom-client`, portu metryk ani `/metrics`. Specyfikacja z 2026-11-27 zakłada rzeczy, których w kodzie nie ma: `createTestCore`, guard wejścia z `GUARD_MESSAGE_NAMES` i `SUPPORT_LIMITS.trimMaxTokens`.

## Desired End State

`/metrics` z tokenem scrapera pokazuje metryki HTTP, wywołań modelu, tur (rozmowa, zatwierdzenie, `/v1/chat`, triage), retrievalu, structured output i `agent_answers_total{needs_human}`, bez danych tenanta w etykietach. Strumień rozmowy ma zdarzenie `usage`, a JSON zatwierdzenia i `/v1/chat` mają pole `usage`. Narzędzie wyszukiwania oddaje modelowi najwyżej `RETRIEVAL_MAX_CONTEXT_TOKENS` tokenów fragmentów.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Źródło metryk modelu | Rozszerzony `RunUsageCollector`, nie globalny callback | Jedno miejsce liczy zużycie, więc logi i `/metrics` się nie rozjadą. |
| Etykiety modelu | `provider` i `model` ze specu z env | Ograniczona kardynalność; model zapasowy rozpoznany jak dziś. |
| Limit kontekstu RAG | W zakresie (`fitToTokenBudget`, domyślnie 2000) | Zamyka 11.12 w całości; evale przed i po jako sprawdzenie ręczne. |
| Budżet w `usage` | Nowa zmienna `CONTEXT_BUDGET_TOKENS` (12000) | Klient dostaje wskaźnik zajętości; nic go nie egzekwuje. |
| Gdzie `usage` | SSE, JSON zatwierdzenia i `/v1/chat` | Te same dane w każdej odpowiedzi agenta obsługi. |
| Metryki tur | Rozmowa, zatwierdzenie, `/v1/chat` i triage | Każda ścieżka, która wydaje tokeny, ma czas i wynik. |
| Ochrona `/metrics` | `@Public()` + własny `METRICS_TOKEN`, brak tokenu → 404 | Klucz API pracownika nie daje dostępu do metryk. |
| `usage` przy przerwaniu | Po `approval_required`, przed `done` | `approval_required` wychodzi w trakcie strumienia, a sumy są znane po jego końcu. |

## Scope

**In scope:**
- `prom-client` 15.1.3, port `Metrics`, `PrometheusMetrics`, `GET /metrics`, middleware HTTP, reguła architektury
- `model_call` z collectora (także wywołania spóźnione), `llm_usage_missing_total`, `llm_price_missing_total`
- `agent_turn`, `answer`, `structured_output`, `retrieval`
- `fitToTokenBudget`, `RETRIEVAL_MAX_CONTEXT_TOKENS`
- `TurnUsage` z szacunkiem składu wejścia, `CONTEXT_BUDGET_TOKENS`, SSE `usage`, pola `usage` w JSON
- Ustalenia o odejściach od specyfikacji 11.3 i 11.12

**Out of scope:**
- Globalny `MetricsCallbackHandler`, guard wejścia, middleware trim/summarization
- `usage` dla triage, koszt w USD w `usage` dla pracownika
- Dashboard, alerty i runbook (S-24), metryki breakera i budżetów (S-11, S-12)

## Architecture / Approach

Port `Metrics.record(event)` w `src/ports/`, adapter Prometheus w `src/adapters/`, port w `CorePorts.metrics`. Testy podmieniają go na `RecordingMetrics` przez `CoreOverrides`. Źródła zdarzeń:
- collector → `model_call`
- serwisy → tury
- retriever → `retrieval`
- middleware Express → `http_request`

Collector liczy też szacunek składu wejścia ostatniego wywołania z wiadomości z `handleChatModelStart`. Z tego i z `CONTEXT_BUDGET_TOKENS` powstaje `TurnUsage`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Port metryk i `/metrics` | Endpoint z tokenem, metryki HTTP i procesu | `exclude` w prefiksie i `@Public()` muszą działać razem |
| 2. Metryki modelu w collectorze | `llm_*` z `provider`/`model`, koszt, błędy | Awaria portu metryk nie może psuć wywołania modelu |
| 3. Metryki tur i retrievalu | Czas, wynik, T6, structured output | Wynik `aborted` vs `error` i tury przed otwarciem strumienia |
| 4. Limit kontekstu RAG | Przycięte fragmenty, źródła zgodne z cytowaniami | Zmienia wejście modelu: evale przed i po |
| 5. Zużycie tury | SSE `usage`, `usage` w JSON | Kolejność zdarzeń przy przerwaniu |

**Prerequisites:** S-03, S-05, S-06 (done). Do sprawdzeń ręcznych: klucz dostawcy, Docker (Postgres), klucz LangSmith do evali.
**Estimated effort:** ~2–3 sesje, 5 faz. Dwa PR: plan (`plan/metrics-and-usage`) i implementacja (`metrics-and-usage`).

## Open Risks & Assumptions

- `CONTEXT_BUDGET_TOKENS` jest liczbą umowną: 100% nic nie wyzwala. Gdy powstanie middleware trim, budżet powinien przejść na jego limit.
- Model wywołany w narzędziu dostaje etykietę specu głównego (jak dziś koszt).
- Szacunek `estimatedInput` (znaki/4) jest przybliżony; `otherTokens` zbiera też błąd szacunku.

## Success Criteria (Summary)

- Zespół widzi w `/metrics` opóźnienie, tokeny, koszt i błędy modelu z `provider` i `model`, bez danych tenanta.
- Pracownik dostaje `usage` w strumieniu rozmowy oraz w odpowiedzi zatwierdzenia i `/v1/chat`.
- Evale z limitem kontekstu RAG trzymają progi jakości.
