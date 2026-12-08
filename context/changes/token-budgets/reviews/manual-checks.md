# Sprawdzenia ręczne: token-budgets

Wykonane 2026-12-08 na gałęzi `token-budgets` (`6a71667`), po fazach automatycznych, przed przeglądem implementacji i przed PR.

Aplikacja z `dist/` (`npm run build`), port 3105, `MODEL=openai:gpt-4.1-mini-2025-04-14`, bez modelu zapasowego. Persystencja: Postgres z `docker-compose.yml` (`DATABASE_URL` z `.env`). `METRICS_TOKEN` z `openssl rand -hex 32`. Nagłówki API: `authorization: Bearer $API_KEY`, `x-tenant-id`, `x-user-id: u1`, `x-user-roles: support:agent`. Budżety ustawiane zmienną środowiska procesu; plik `.env` nie był zmieniany.

## 4.2 Migracja `007_usage_daily` przez `npm run db:setup`

```text
npm run db:setup → {"applied":["007_usage_daily"]}

\d usage_daily
  tenant_id | text   | not null
  day       | date   | not null
  tokens    | bigint | not null | 0
  "usage_daily_pkey" PRIMARY KEY, btree (tenant_id, day)

select id from schema_migrations order by id
  001_app_tables … 006_rate_limits, 007_usage_daily (7 wierszy)
```

Wynik: zgodny z planem.

## 4.3 Budżet biegu z `RUN_TOKEN_BUDGET=1000` i prawdziwym modelem

Log startu: `"RUN_TOKEN_BUDGET":1000`, `"TENANT_DAILY_TOKEN_BUDGET":0`.

Pierwsza próba, zwykłe pytanie do bazy wiedzy, nie uruchomiła budżetu:

```text
POST /v1/chat (t1) "Ile mam dni na zwrot towaru?"
  → 200, warnings: ["NO_RELEVANT_CONTEXT"], needsHuman: true
  usage: modelCalls 3, inputTokens 1461, outputTokens 113, lastInputTokens 699
```

Tura ma 2 wywołania modelu agenta i 1 wywołanie multi-query w narzędziu. Przed drugim wywołaniem agenta suma tury to jedna odpowiedź, ok. 700 tokenów, czyli mniej niż 1000. Multi-query nie wchodzi do budżetu biegu, a 1000 to najniższa dozwolona wartość zmiennej. Budżet biegu z tą wartością działa więc dopiero przed trzecim wywołaniem modelu agenta.

Druga próba, pytanie wymagające dwóch narzędzi po kolei:

```text
POST /v1/chat (t1) "Sprawdź zgłoszenie T-1001. Potem, na podstawie tego, czego dotyczy, wyszukaj w bazie
                    wiedzy zasady, które się do niego stosują."
  → 200 {"reply":"Ta sprawa wymaga więcej pracy, niż pozwala limit jednej odpowiedzi. Przekażę ją konsultantowi.",
         "needsHuman":true,"citations":[],"warnings":["NO_STRUCTURED_RESPONSE","RUN_TOKEN_BUDGET"],
         "usage":{"modelCalls":3,"failedModelCalls":0,"inputTokens":1561,"outputTokens":104,"cacheReadTokens":0,
                  "lastInputTokens":108,"contextBudgetTokens":12000,"contextUsedPercent":1,…}}

log (warn): {"requestId":"8d20bc1d-…","tenantId":"t1","usedTokens":1515,"maxTokens":1000,"modelCalls":2,
             "reason":"turn","msg":"run token budget exceeded"}
log (info): "chat reply", usage {"inputTokens":1561,"outputTokens":104}, modelCalls 3,
            warnings ["NO_STRUCTURED_RESPONSE","RUN_TOKEN_BUDGET"]

GET /metrics
  budget_exceeded_total{scope="run"} 1
  structured_output_total{agent="support",outcome="missing"} 1
  agent_answers_total{agent="support",needs_human="true"} 2
```

Wynik: zgodny z planem. Budżet zatrzymał turę przed trzecim wywołaniem modelu agenta (`usedTokens: 1515` z dwóch odpowiedzi agenta; `usage.modelCalls: 3` liczy też multi-query).

Uwaga: w tej turze `usage.lastInputTokens` to 108, a `contextUsedPercent` to 1. Ostatnim wywołaniem modelu było multi-query w narzędziu, bo budżet nie dopuścił końcowego wywołania agenta. Pole opisuje więc wywołanie multi-query, a nie kontekst agenta.

## 4.4 Wiersz `usage_daily` wobec logu `chat reply`

Restart z domyślnymi wartościami (log startu: `"RUN_TOKEN_BUDGET":60000`, `"TENANT_DAILY_TOKEN_BUDGET":0`). Tenant `mc-tb` bez wcześniejszego zużycia.

```text
POST /v1/chat (mc-tb) "Ile mam dni na zwrot towaru?"
  → 200, usage: modelCalls 3, inputTokens 1461, outputTokens 112
log "chat reply": "tenantId":"mc-tb", "usage":{"inputTokens":1461,"outputTokens":112,"cacheReadTokens":0}

SELECT tenant_id, day, tokens FROM usage_daily
 WHERE tenant_id = 'mc-tb' AND day = (now() AT TIME ZONE 'utc')::date
  → mc-tb | 2026-12-08 | 1573
```

Wynik: zgodny z planem. 1461 + 112 = 1573. Licznik obejmuje też wywołanie multi-query.

To samo dla tenanta `t1` narastająco: 1574 po pierwszej turze z 4.3 (1461 + 113), 3239 po turze zatrzymanej budżetem (+1561 + 104), 5021 po turze ze zwrotem z 4.5 (+1729 + 53).

## 4.5 Odmowa po dziennym budżecie, decyzja przechodzi

Przed restartem, w rozmowie `mc-tb-ref-…` tenanta `t1`:

```text
POST /v1/conversations/mc-tb-ref-…/messages "Zwróć 250 zł dla T-1001, podwójne obciążenie"
  → tool_call get_ticket, tool_result, tool_call request_refund, approval_required, usage, done
  approval_required: {"interruptId":"d75c941e…","toolName":"request_refund",
                      "allowedDecisions":["approve","edit","reject"]}
```

Restart z `TENANT_DAILY_TOKEN_BUDGET=1` (log startu: `"TENANT_DAILY_TOKEN_BUDGET":1`). Tenant `t1` ma 5021 tokenów w `usage_daily`. Żądania o 14:44:34 UTC:

```text
POST /v1/chat (t1)                                   → 429, Retry-After: 33326, application/json
  {"error":{"code":"BUDGET_EXCEEDED","message":"Daily token budget exceeded","requestId":"55c1462e-…"}}
POST /v1/conversations/mc-tb-ref-…/messages (t1)     → 429, Retry-After: 33326, application/json (bez strumienia)
POST /v1/tickets/T-1001/triage (t1)                  → 429, Retry-After: 33326
POST /v1/chat (t1), bez x-user-roles, body {}        → 429 (przed sprawdzeniem roli i body)
POST /v1/conversations/mc-tb-ref-…/approvals/d75c941e… {"type":"reject"}, idempotency-key (t1)
  → 200 {"status":"completed","final":{"answer":"Refundacja w kwocie 250 zł nie została zrealizowana…",
         "needsHuman":true,"warnings":[]},"usage":{"modelCalls":1,"inputTokens":1015,"outputTokens":83,…}}
POST /v1/chat (mc-tb2, bez zużycia)                  → 200

log (warn): {"requestId":"55c1462e-…","tenantId":"t1","usedTokens":5021,"maxTokens":1,
             "msg":"tenant daily token budget exceeded"}

GET /metrics
  budget_exceeded_total{scope="tenant_day"} 4

usage_daily po sprawdzeniu: t1 | 6119, mc-tb | 1573, mc-tb2 | 684
```

Wynik: zgodny z planem. `Retry-After: 33326` to 9 h 15 min 26 s, czyli czas od 14:44:34 UTC do północy UTC. Ciało odpowiedzi nie ma `retryAfterSeconds`. Decyzja przeszła mimo przekroczonego budżetu, a jej tokeny trafiły do licznika (5021 + 1015 + 83 = 6119). Tenant bez zużycia nie jest blokowany.

Wybrano `reject`, żeby nie zapisywać zwrotu w bazie. Ścieżkę `approve` przy przekroczonym budżecie sprawdza test „lets the approval of a waiting refund through over the budget” w `tests/unit/api/tenant-budget.test.ts`.

## 4.6 README, etap 5, etap 11 i ustalenia wobec kodu

Porównanie z `src/middleware/stack.ts:289-312`, `src/middleware/run-token-budget.ts`, `src/agents/support/finalize.ts`, `src/config/env.ts` i `.env.example`:

- Kolejność stosu w kodzie: `runLimitReset`, `piiRedaction`, `modelCallLimit`, `toolCallLimit`, limit zwrotów i HITL (gdy `refund`), `runTokenBudget`, `modelFallback`, `circuitBreaker`, `modelRetry`, `modelAttemptReset`, `toolErrorSanitizer`, `toolRetry`. Ta sama kolejność jest w zasadzie 5 README (`README.md:402-413`) i w liście nazw etapu 5 (`docs/plan-implementacji/etap-05-agent.md:251`).
- Etap 11: lista planowanego stosu ma `RunTokenBudget` bezpośrednio przed `modelFallbackMiddleware` z opisem miejsca w kodzie (`etap-11-uzupelnienia-ogloszenia.md:98`); akapit „Stan po S-12” z odstępstwami jest pod zadaniem 11.11 (od wiersza 1042); ustalenie 42 ma dopisek o innym hooku (wiersz 38).
- Trzy stałe teksty w README są takie same jak `RUN_BUDGET_ANSWER_TEXT`, `THREAD_TOO_LONG_ANSWER_TEXT` i `RUN_BUDGET_AFTER_REFUND_ANSWER_TEXT` w kodzie.
- Wartości domyślne i zakresy w README (`README.md:216-217`) i w `.env.example` (`60000`, `0`) zgadzają się ze schematem env (`int(1000, 1000000).default(60000)`, `int(0).default(0)`).
- README podaje `429 BUDGET_EXCEEDED`, `Retry-After`, 3 blokowane trasy, licznik `budget_exceeded_total` z etykietą `scope` i zapytanie SQL z dniem w UTC. Zachowanie z 4.3–4.5 zgadza się z tym opisem.
- Ustalenia 115–118 są w `docs/plan-implementacji/ustalenia.md:92-95`. Nazwy testów podane jako dowód istnieją w `tests/unit/middleware/run-token-budget.test.ts`, `tests/unit/middleware/stack.test.ts`, `tests/graph/support-agent.test.ts` i `tests/unit/api/approvals.test.ts`.

Wynik: zgodny z planem.

Ograniczenie tego sprawdzenia: ustalenie 117 (wiadomość budżetu liczy się w `afterModel` limitu wywołań) i część ustalenia 118 (stan po `edit`, `reject` i po nieudanej odpowiedzi strukturalnej) mają jako dowód próbę z planu i kod biblioteki, a nie test w repozytorium. Wiersze 117 i 118 podają to źródło w kolumnie dowodu.
