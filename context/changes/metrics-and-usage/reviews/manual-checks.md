# Sprawdzenia ręczne: metrics-and-usage

Wykonane 2026-12-07 na gałęzi `metrics-and-usage`, po poprawkach z przeglądu implementacji (F1–F7), przed PR.

Aplikacja z `dist/` (`npm run build`), port 3105. Persystencja przez `DATABASE_URL`: Postgres z `docker-compose.yml`, `npm run db:setup` → `{"applied":[]}`. `METRICS_TOKEN` z `openssl rand -hex 32`. Nagłówki API: `authorization: Bearer $API_KEY`, `x-tenant-id: t1`, `x-user-id: u1`, `x-user-roles: support:agent`.

Lokalny `.env` ma `MODEL_TIMEOUT_MS=60000`. Walidacja startu odrzuca tę wartość przy `RUN_TIMEOUT_MS=120000`, bo najgorszy przypadek z fallbackiem trwa 181875 ms. Dla procesów sprawdzeń ustawiono więc `MODEL_TIMEOUT_MS=30000`. Plik `.env` nie był zmieniany.

## 1.3 `/metrics` po `GET /v1/health`, bez nagłówka 401

`MODEL=openai:gpt-4.1-mini` (z `.env`).

```text
GET /v1/health                                      → 200
GET /metrics (bez nagłówka)                         → 401
GET /metrics (authorization: Bearer nope)           → 401
GET /v1/metrics (poprawny token)                    → 404
GET /metrics (poprawny token)                       → 200, Content-Type: text/plain; version=0.0.4; charset=utf-8
  http_request_duration_seconds_count{method="GET",route="/v1/health",status_code="200"} 1
  http_request_duration_seconds_count{method="GET",route="unmatched",status_code="404"} 1
```

Wynik: zgodny z planem. `GET /v1/metrics` ma etykietę `unmatched`, a nie surowy URL. W treści nie ma `route="/metrics"`.

## 5.3 `event: usage` przed `event: final`, drugie pytanie ma wyższe `historyTokens`

Dwa pytania w tej samej rozmowie `mu-kb-…`, `MODEL=openai:gpt-4.1-mini`.

```text
POST /v1/conversations/mu-kb-…/messages "Ile mam dni na zwrot towaru?"
  → tool_call, progress, tool_result, usage, final, done
  usage: {"modelCalls":3,"failedModelCalls":0,"inputTokens":1779,"outputTokens":111,"cacheReadTokens":0,
          "lastInputTokens":858,"contextBudgetTokens":12000,"contextUsedPercent":7,
          "estimatedInput":{"historyTokens":7,"toolResultTokens":5,"otherTokens":846}}
POST /v1/conversations/mu-kb-…/messages "A jak zwrócić towar kupiony w promocji?"
  → tool_call, progress, tool_result, usage, final, done
  usage: {"modelCalls":3,"failedModelCalls":0,"inputTokens":2285,"outputTokens":132,"cacheReadTokens":0,
          "lastInputTokens":1111,"contextBudgetTokens":12000,"contextUsedPercent":9,
          "estimatedInput":{"historyTokens":76,"toolResultTokens":62,"otherTokens":973}}
```

Wynik: zgodny z planem. `usage` przychodzi przed `final`, a `inputTokens` i `contextUsedPercent` są niezerowe. `historyTokens` rośnie z 7 do 76.

Uwaga: baza wiedzy tenanta `t1` nie zwróciła kontekstu dla tych pytań. Obie odpowiedzi mają `NO_RELEVANT_CONTEXT` i `needsHuman: true`, a metryka to `retrieval_total{status="no_relevant_context",mode="dense"} 2`. Ścieżka `status="ok"` jest sprawdzona tylko testem e2e.

## 3.3 `/metrics` po pytaniu przez SSE: tokeny, tura, koszt, brak identyfikatorów

Po dwóch pytaniach z 5.3 (`MODEL=openai:gpt-4.1-mini`):

```text
agent_turn_duration_seconds_count{agent="support",outcome="final"} 2
agent_time_to_first_event_seconds_count{agent="support"} 2
llm_call_duration_seconds_count{provider="openai",model="gpt-4.1-mini",outcome="ok"} 6
llm_tokens_total{provider="openai",model="gpt-4.1-mini",kind="input"} 4064
llm_tokens_total{provider="openai",model="gpt-4.1-mini",kind="output"} 243
llm_price_missing_total{provider="openai",model="gpt-4.1-mini"} 6
retrieval_total{status="no_relevant_context",mode="dense"} 2
structured_output_total{agent="support",outcome="valid_first_try"} 2
agent_answers_total{agent="support",needs_human="true"} 2
```

Przy tym modelu nie ma `llm_cost_usd_total`. `DEFAULT_MODEL_PRICES` (`src/observability/model-prices.ts`) zna `openai:gpt-4.1-mini-2025-04-14`, a nie alias `openai:gpt-4.1-mini` z lokalnego `.env`. Licznik `llm_price_missing_total` zgłasza ten brak, czyli działa zgodnie z planem. `.env.example` ma model z datą.

Po restarcie z `MODEL=openai:gpt-4.1-mini-2025-04-14` i scenariuszu z 5.4:

```text
llm_tokens_total{provider="openai",model="gpt-4.1-mini-2025-04-14",kind="input"} 1729
llm_cost_usd_total{provider="openai",model="gpt-4.1-mini-2025-04-14"} 0.0007764000000000001
  (po decyzji z 5.4: 0.00128)
agent_turn_duration_seconds_count{agent="support",outcome="approval_required"} 1
agent_turn_duration_seconds_count{agent="support",outcome="final"} 1
```

Identyfikatory: `grep -cE 'mu-ref|mu-kb|"t1"|"u1"|T-1001|<interruptId>'` na treści `/metrics` → 0. Słowo „conversation” występuje tylko we wzorcu trasy `route="/v1/conversations/:conversationId/messages"`.

Wynik: zgodny z planem.

## 5.4 Zwrot powyżej limitu: `usage` po `approval_required`, decyzja zwraca `usage`

`MODEL=openai:gpt-4.1-mini-2025-04-14`, rozmowa `mu-ref-…`.

```text
POST /v1/conversations/mu-ref-…/messages "Zwróć 250 zł dla T-1001, podwójne obciążenie"
  → tool_call, tool_result, tool_call, approval_required, usage, done
  approval_required: {"interruptId":"662d7f9a…","toolName":"request_refund","allowedDecisions":["approve","edit","reject"]}
  usage: {"modelCalls":2,"failedModelCalls":0,"inputTokens":1729,"outputTokens":53,"cacheReadTokens":0,
          "lastInputTokens":901,"contextBudgetTokens":12000,"contextUsedPercent":8,
          "estimatedInput":{"historyTokens":11,"toolResultTokens":38,"otherTokens":852}}
POST /v1/conversations/mu-ref-…/approvals/662d7f9a… {"type":"reject"}, idempotency-key
  → 200 {"status":"completed","final":{"answer":"Nie wykonano zwrotu 250 zł dla zgłoszenia T-1001 z powodu
         podwójnego obciążenia. Sprawa wymaga ręcznej weryfikacji.","citations":[],"needsHuman":false,"warnings":[]},
         "usage":{"modelCalls":1,"failedModelCalls":0,"inputTokens":1015,"outputTokens":61,"cacheReadTokens":0,
         "lastInputTokens":1015,"contextBudgetTokens":12000,"contextUsedPercent":8,
         "estimatedInput":{"historyTokens":11,"toolResultTokens":93,"otherTokens":911}}}
```

Wynik: zgodny z planem. Wybrano `reject`, żeby nie zapisywać zwrotu w bazie.

## 4.3 `npm run evals` bez limitu i z `RETRIEVAL_MAX_CONTEXT_TOKENS=2000`

Niewykonane. `evals/run-evals.ts` wymaga `LANGSMITH_API_KEY`, którego nie ma w `.env` ani w środowisku powłoki. Do zrobienia po dodaniu klucza: `npm run evals` na `main` i na tej gałęzi, a potem porównanie progów z zadania 8.1 i średnich `inputTokens` z obu eksperymentów.
