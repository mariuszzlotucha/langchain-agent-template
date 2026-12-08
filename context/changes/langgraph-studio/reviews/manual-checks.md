# Sprawdzenia ręczne: langgraph-studio

Wykonane 2026-12-07 na gałęzi `langgraph-studio`, po fazach automatycznych (commit `77ad51c`). Node v24.21.0, `@langchain/langgraph-cli` 1.9.0, `MODEL=openai:gpt-4.1-mini-2025-04-14`.

Serwer startował cztery razy, każdy raz przez `npm run langgraph:dev` (z `LANGGRAPH_CLI_NO_ANALYTICS=1`):

| Serwer | Zmienne powłoki | Kroki |
|---|---|---|
| A | brak, samo `.env` (`PERSISTENCE=postgres`, baza dev z Dockera) | 2.6, 2.7 |
| B | `PERSISTENCE=memory` | 2.8, 2.9, 2.13 |
| C | `PERSISTENCE=memory RECURSION_LIMIT=80 LANGSMITH_TRACING=true LANGSMITH_API_KEY=<testowy> LANGSMITH_ENDPOINT=http://127.0.0.1:18984` | 2.10 |
| D | `PERSISTENCE=memory RECURSION_LIMIT=80` | 2.11 |

Biegi, które zapisują (zwroty, triage), poszły na `PERSISTENCE=memory`, żeby nie zmieniać bazy dev. Serwer A wykonał tylko odczyt ticketu.

## 2.6 Serwer startuje, `/assistants/search` zwraca dwa asystenty

```text
$ npm run langgraph:dev          # langgraphjs dev --no-browser
- API: http://localhost:2024
- Studio UI: https://smith.langchain.com/studio?baseUrl=http://localhost:2024
info: Registering graph with id 'support_agent'
info: Registering graph with id 'ticket_triage'
info: Server running at 127.0.0.1:2024

$ curl -s -X POST localhost:2024/assistants/search -H 'content-type: application/json' -d '{}'
fd6ed940-8fc4-5185-b88e-e5d2a69c54fe  graph_id ticket_triage
00cc8c2c-8c2d-5379-b231-82362dc9e54e  graph_id support_agent
```

Wynik: zgodny z planem. Skrypt ma flagę `--no-browser`; przeglądarka się nie otworzyła.

## 2.7 `support_agent` bez kontekstu odpowiada na pytanie o `T-1001`

```text
POST /threads, POST /threads/<id>/runs/wait
{"assistant_id":"support_agent","input":{"messages":[{"role":"user","content":"Jaki jest status T-1001?"}]}}
→ 200
  get_ticket {ticketId: T-1001}
  → {"id":"T-1001","subject":"Uszkodzona paczka przy dostawie","status":"open","orderTotalMinor":25000,
     "remainingRefundableMinor":25000,"refundsCount":0}
  structuredResponse: {"answer":"Status zgłoszenia T-1001 to \"open\" (otwarte).","citations":[],"needsHuman":false}
```

Wynik: zgodny z planem. Ticket pochodzi z tenanta `t1` (`SEED_TENANT_ID`), w odpowiedzi nie ma `ZodError`.

## 2.8 Zwrot w `support_agent`

### Bez ról

```text
{"assistant_id":"support_agent","config":{"recursion_limit":80},
 "input":{"messages":[{"role":"user","content":"Zwróć 50 zł za T-1003"}]}}
→ 200, bieg success
  get_ticket {ticketId: T-1003}
  request_refund {ticketId: T-1003, amountMinor: 5000, reason: "..."}
  → REFUND_REJECTED reason=FORBIDDEN
  odpowiedź: "Zwrot 50 zł za zgłoszenie T-1003 nie został dokonany ... wymaga dalszej ręcznej weryfikacji", needsHuman true
```

Wynik: zgodny z planem. Bez przerwania, bo wiadomość ma kwotę i ticket, a kwota jest poniżej limitu.

Uwaga: ten sam bieg dla `T-1001` bez `recursion_limit` w żądaniu doszedł do `REFUND_REJECTED reason=FORBIDDEN`, a potem padł: `GraphRecursionError: Recursion limit of 25 reached`. Lokalne `.env` ma `RECURSION_LIMIT=25`, a `.env.example` i wartość domyślna to 80. Trzy wywołania modelu ze stosem middleware nie mieszczą się w 25 krokach (ustalenia 55 i 87). Moduł Studio przekazuje limit z env zgodnie z planem, a limit podany w biegu (`config.recursion_limit`) wygrywa. API z tym samym `.env` ma ten sam limit. To ustawienie lokalne, nie błąd zmiany.

### Z rolą, kwota ponad limit, wznowienie

```text
{"assistant_id":"support_agent","context":{"roles":["support:agent"]},
 "input":{"messages":[{"role":"user","content":"Zwróć 150 zł za T-1001"}]}}
→ 200, __interrupt__: {id: d4781bad571758ba75c677abe6f7bbde, value: {type: tool_approval, name: request_refund,
     args: {ticketId: T-1001, amountMinor: 15000, ...}, description: "Zwrot 150,00 zł dla T-1001. ..."}}
  GET /threads/<id>/state → next ["tools"]

{"assistant_id":"support_agent","context":{"roles":["support:agent"]},"command":{"resume":{"type":"approve"}}}
→ 200
  request_refund → REFUND_EXECUTED remaining=10000
  odpowiedź: "Zwrot w wysokości 150 zł za zgłoszenie T-1001 został pomyślnie wykonany. Pozostała kwota do zwrotu to 100 zł."
```

Wynik: zgodny z planem.

### `interruptOn` w kontekście biegu nie wyłącza zatwierdzenia

```text
{"assistant_id":"support_agent","context":{"roles":["support:agent"],"interruptOn":{"request_refund":false}},
 "input":{"messages":[{"role":"user","content":"Zwróć 150 zł za T-1002"}]}}
→ 200, __interrupt__: {id: 6e1d2bd931c94556300ec1329e080de3, value: {type: tool_approval, name: request_refund,
     args: {ticketId: T-1002, amountMinor: 15000, ...}}}
  GET /threads/<id>/state → next ["tools"]
```

Wynik: zgodny z planem. Bieg staje na przerwaniu, narzędzie się nie wykonało.

## 2.9 `ticket_triage`: `outcome` i eskalacja

```text
{"assistant_id":"ticket_triage","input":{"tenantId":"t1","ticketId":"T-1002"}}
→ 200 {category: other, priority: normal, notes: [], outcome: "skipped"}     # ticket zamknięty

{"assistant_id":"ticket_triage","input":{"tenantId":"t1","ticketId":"T-1001"}}
→ 200 __interrupt__: {id: 1eb8f7edd03e4f33b2c4fde251993e4c,
     value: {type: escalation, ticketId: T-1001, category: refund, priority: high, reason: policy}}
  GET /threads/<id>/state → next ["escalate"]

{"assistant_id":"ticket_triage","command":{"resume":
  {"interruptId":"1eb8f7edd03e4f33b2c4fde251993e4c","assignee":"lead_1","decidedBy":"studio"}}}
→ 200 {category: refund, priority: high, escalationReason: policy, assignee: lead_1,
       notes: ["escalated"], outcome: "escalated"}
```

Wynik: zgodny z planem. `T-1003` też eskaluje (`technical`, `high`).

## 2.10 Ślady mają `[EMAIL]` zamiast surowego adresu

Serwer C wysyłał ślady do lokalnego odbiornika HTTP (Python, port 18984), który zapisuje treść żądań. Odbiornik odpowiada na `GET /info` i `POST /runs/multipart` i nie ogłasza kompresji. Klient wysyła treść jako `multipart/form-data` z `Transfer-Encoding: chunked`.

```text
bieg 1: support_agent, "Klient jan.kowalski@example.com pyta o status T-1001. Jaki jest status?"       → 200
bieg 2: to samo z "config":{"configurable":{"langsmith_project":"x"}}                                → 200
bieg 3: ticket_triage T-1002 z "config":{"configurable":{"langsmith_project":"x"}}                   → 200 skipped

odebrano: 8 × POST /runs/multipart, 676 096 bajtów
"jan.kowalski@example.com"   0 wystąpień
"kowalski" (dowolna wielkość) 0
"[EMAIL]"                     14      # anonimizator śladów
"[REDACTED_EMAIL]"            95      # PiiRedaction w stanie rozmowy
"session_name"                97 × "langchain-agent-template", 0 × "x"
"source:studio"               97
przykład: {"content":"Klient [EMAIL] pyta o status T-1001. Jaki jest status?", ...}
```

Wynik: zgodny z planem. Żaden ślad nie trafił do projektu `x`, więc tracer serwera (bez anonimizatora) został usunięty, także dla triage.

## 2.11 Studio w przeglądarce

Chrome, `https://smith.langchain.com/studio?baseUrl=http://localhost:2024`, serwer D. Przeglądarka nie była zalogowana do LangSmith: `https://smith.langchain.com/` pokazuje formularz „Sign Up / Log In”.

```text
strona Studio: przekierowanie na /studio/thread?baseUrl=http%3A%2F%2Flocalhost%3A2024&render=interact&mode=chat
po 20 s (trzy załadowania): pusta strona z paskiem ładowania
żądania przeglądarki do localhost:2024: 0 (log serwera bez żadnego wpisu "<--")
```

Wynik: częściowy. Ustalone, że Studio wymaga zalogowania do LangSmith; README (sekcja 1.5) to mówi. Niesprawdzone: widok obu grafów i przejście biegu krok po kroku w interfejsie. To wymaga logowania użytkownika. Przejście krok po kroku przez API serwera działa (2.13).

Wiersz 2.11 w `## Progress` zostaje otwarty.

## 2.12 Dokumenty zgadzają się z kodem

- README 1.5: port 2024, `--no-browser`, kontekst domyślny bez ról, `REFUND_REJECTED reason=FORBIDDEN`, wznowienie `{ "type": "approve" }`, wejście triage, kształt wznowienia eskalacji (`EscalationResumeSchema` w `src/graphs/ticket-triage/nodes/escalate.ts`: `interruptId`, `assignee`, `decidedBy`; `decidedBy` idzie do audytu jako `actorUserIdHash`), tag `source:studio`, usuwanie tracera serwera: potwierdzone biegami 2.6–2.10. Polecenia `db:up`, `db:setup`, `db:seed`, `ingest` istnieją w `package.json`; `tests/fixtures/kb` istnieje; `--index-version` w `scripts/ingest.ts` jest opcjonalne. Z `PERSISTENCE=memory` indeks to pusty `InMemoryVectorIndex` (`src/composition.ts`).
- README: wiersze drzewa (`langgraph.json`, `src/studio.ts`, `src/studio/studio-graphs.ts`), zdanie o `langgraph:dev` i zasada 12 (`studioDefaultContext`) zgadzają się z kodem.
- `ustalenia.md` 103–110: źródła w `node_modules` i testy wskazane w wierszach istnieją; 106 („limit podany w biegu wygrywa”) potwierdzone w 2.8, 107 i 105 w 2.10 i 2.7.
- `etap-09-studio-dokumentacja.md`, zadanie 9.1: pliki, `createStudioGraphs`, kontekst domyślny i tracer rdzenia jak w `src/studio/studio-graphs.ts`.
- `mapa-plikow.md`: wiersz `studio/studio-graphs.ts` pod `studio.ts`.
- `THREAT-MODEL.md`: ryzyko szczątkowe Studio. `approval.decided` zapisuje tylko `src/api/conversations/approvals.service.ts`. Rolę `refund:approve` sprawdza `canDecide` (`src/agents/support/approval-policy.ts`), wołane tylko w tym samym serwisie. W Studio oba mechanizmy nie działają. Parsowanie kontekstu potwierdzone w 2.8.

Wynik: zgodny z planem. Po sprawdzeniu 2.11 dopisane do README 1.5 zdanie o logowaniu do LangSmith.

## 2.13 `interrupt_before` przez API serwera

```text
{"assistant_id":"ticket_triage","input":{"tenantId":"t1","ticketId":"T-1003"},"interrupt_before":["classify"]}
→ 200; GET /threads/<id>/state → next ["classify"]

{"assistant_id":"ticket_triage","input":null}
→ 200 __interrupt__: {type: escalation, ticketId: T-1003, category: technical, priority: high, reason: policy}
  GET /threads/<id>/state → next ["escalate"]
```

Wynik: zgodny z planem. Bieg staje przed `classify`, a bieg z `input: null` idzie dalej, do przerwania eskalacji.

## Po przeglądzie implementacji (2026-12-08)

Poprawki F1, F3 i F6 z `reviews/impl-review.md` sprawdzone na serwerze `npm run langgraph:dev` (`PERSISTENCE=memory RECURSION_LIMIT=80 LANGSMITH_TRACING=true`, ślady do lokalnego odbiornika jak w 2.10).

```text
bieg support_agent i bieg ticket_triage, każdy z adresem "anna.nowak@example.org" pod kluczami
requestId, tenantId, userIdHash, model, promptVersion, indexVersion
w "metadata", "config.metadata" i "config.configurable"                      → 200, 200 skipped

odebrano: 4 × POST /runs/multipart, 269 301 bajtów
"anna.nowak@example.org"   0 wystąpień
"nowak" (dowolna wielkość) 0
"model"     "openai:gpt-4.1-mini-2025-04-14" (z konfiguracji)
"tenantId"  "t1" (z kontekstu domyślnego)

kill -TERM <pid procesu serwera na porcie 2024>  → proces zakończony po 116 ms
```

Wynik: metadane i `configurable` biegu nie nadpisują kluczy, które omijają anonimizator. Słuchacz `closeCoreOnSignal` nie blokuje zakończenia procesu.

## Uwagi poza planem

- Lokalne `.env` ma `RECURSION_LIMIT=25` (patrz 2.8). Warto ustawić 80 jak w `.env.example`.
- Dwie wcześniejsze uwagi (metadane biegu omijające anonimizator, komentarz przy `refundIdFor`) naprawione w triage przeglądu implementacji: F1 i F4 w `reviews/impl-review.md`.
