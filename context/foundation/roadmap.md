---
project: langchain-agent-template
version: 2
status: draft                    # draft | active | locked
created: 2026-12-03
updated: 2026-12-06
prd_version: —
main_goal: learn
top_blocker: skills
milestone_id: working-support-agent-on-nest
milestone_seq: 1
milestone_status: open           # open | done
---

# Roadmap: langchain-agent-template

> Derived from `docs/PLAN-ALTERNATYWNY.md` (etapy 1–10, z etapem 2b) + auto-researched codebase baseline.
> Zmiany 2026-12-05: testy automatyczne (S-00 na szczycie) i ochrony przesunięte do wycinków, w których pojawia się ryzyko, według ocen z `docs/oceny/` (tabela „Skąd przesunięcia z 2026-12-05” w planie alternatywnym).
> Edit-in-place; the next milestone continues this file. Archive only when an independent roadmap replaces it.
> Slices below are listed in dependency order. The "At a glance" table is the index.

## Milestone

**M-1: Działający agent obsługi na NestJS** — Status: open

- **Intent:** Aplikacja NestJS z agentem obsługi zgłoszeń, który działa u dowolnego dostawcy modelu: odpowiada z narzędzi i z bazy wiedzy, pamięta rozmowę, prosi człowieka o zgodę na zwrot i robi triage ticketu. Wszystko pod uwierzytelnianiem, z trace'ami, limitami i testami automatycznymi.
- **Source materials:** `docs/PLAN-ALTERNATYWNY.md`, etapy 1–10 i 2b. Szczegóły techniczne każdego etapu: zadania z `docs/plan-implementacji/` wskazane w planie alternatywnym. Uzasadnienie przesunięć: `docs/oceny/`.
- **Done when:** każdy element F-NN i S-NN poniżej ma status `done`. Każdy wycinek ma testy automatyczne i zieloną bramkę `npm run typecheck && npm run lint && npm test` (od S-04 także `npm run test:integration`). Start aplikacji i `curl` zostają jako sprawdzenie ręczne. Testy wróciły decyzją z 2026-12-05.
- **Scope anchors:** kotwice z planu alternatywnego, jedna na etap:
  - MS-00: Testy automatyczne dla zrobionych etapów 1 i 2: API Nest, fabryki modeli, `loadEnv`, redakcja w `model:check` (etap 2b).
  - MS-01: Prosta aplikacja NestJS z `GET /v1/health`, konfiguracją z `loadEnv` i filtrem błędów `AppError` (etap 1).
  - MS-02: Wymienny dostawca modelu: model czatu i embeddingów wybierany w `.env` w formacie `<dostawca>:<model>`, klucz wymagany tylko dla użytego dostawcy, kod poza `src/models/` nie zna dostawcy (etap 2).
  - MS-03: Pierwsza odpowiedź modelu przez `POST /v1/chat`, z trace'em w LangSmith, `requestId`, timeoutami i kosztem w dolarach (etap 3).
  - MS-04: Agent z narzędziem `get_ticket` na danych w pamięci, z limitami wywołań od pierwszego narzędzia (etap 4).
  - MS-05: Strumień SSE pod kluczem API, z lease wątku i przerwaniem biegu po zamknięciu karty (etap 5).
  - MS-06: Pamięć rozmowy, najpierw w pamięci, potem w Postgresie z lease i magazynem idempotencji (etap 6).
  - MS-07: RAG z bazy wiedzy Markdown w pgvector, z wersją indeksu, dokumentami jako danymi i walidacją cytowań (etap 7).
  - MS-08: Zwrot z zatwierdzeniem przez człowieka, z uprawnieniami, audytem, idempotencją i testami wyścigów (etap 8).
  - MS-09: Graf triage z eskalacją (etap 9).
  - MS-10: Ochrona biegu: limit żądań, PII, ponawianie, model zapasowy i model zagrożeń (etap 10).

## Vision recap

Szablon agenta w TypeScript na LangChain v1, LangGraph i LangSmith, z NestJS jako warstwą HTTP i przykładową domeną obsługi zgłoszeń. Plan alternatywny buduje go od najprostszej działającej aplikacji, dokładając po jednej możliwości agenta na etap, żeby poznać każdy element stosu w działaniu. Każda możliwość ze skutkiem wchodzi razem ze swoimi zabezpieczeniami i testami. Dostawca modelu jest wymienny: OpenAI to jedna z opcji, nie założenie.

## North star

**S-02: pracownik pyta o status ticketu i dostaje odpowiedź agenta opartą na wyniku narzędzia** — to pierwszy moment, w którym Nest, wymienny model i `createAgent` działają razem. Przy celu „nauka” to najmniejszy przepływ, który pokazuje cały szkielet w działaniu.

> „North star” znaczy tu: najmniejszy wycinek od żądania HTTP do odpowiedzi, którego działanie dowodzi, że podejście jest dobre. Stoi tak wcześnie, jak pozwalają zależności, bo dalsze etapy mają sens tylko wtedy, gdy ten działa.

## At a glance

| ID   | Change ID                      | Outcome (user can …)                                                        | Prerequisites | PRD refs     | Status   |
| ---- | ------------------------------ | --------------------------------------------------------------------------- | ------------- | ------------ | -------- |
| S-00 | foundation-tests               | zespół uruchamia `npm test` i wie, że szkielet Nest i wybór modelu działają  | F-01, F-02    | MS-00        | done     |
| F-01 | nest-app-skeleton              | (foundation) aplikacja Nest startuje i odpowiada na `GET /v1/health`         | —             | MS-01        | done     |
| F-02 | swappable-model-provider       | (foundation) model czatu i embeddingów wybiera `.env`, nie kod              | —             | MS-02        | done     |
| S-01 | first-model-reply              | pracownik wysyła wiadomość i dostaje odpowiedź modelu                       | S-00          | MS-03        | done     |
| S-08 | langsmith-tracing              | zespół ogląda biegi w LangSmith bez surowych danych, połączone z logiem żądania | S-01      | MS-03        | done |
| S-02 | agent-ticket-lookup            | pracownik pyta o ticket i dostaje odpowiedź agenta z narzędzia              | S-01          | MS-04        | done     |
| S-09 | api-auth                       | tylko klient z kluczem API korzysta z endpointów rozmowy                    | S-02          | MS-05        | done |
| S-03 | streamed-conversation          | pracownik widzi odpowiedź na żywo, a zamknięcie karty przerywa bieg         | S-02, S-09    | MS-05        | done |
| S-04 | persistent-conversation-memory | pracownik kontynuuje rozmowę, także po restarcie aplikacji                  | S-03          | MS-06        | done |
| S-05 | knowledge-base-answers         | pracownik dostaje odpowiedź z bazy wiedzy z cytowanym, sprawdzonym źródłem  | S-04          | MS-07        | done |
| S-06 | refund-with-approval           | osoba z `refund:approve` zatwierdza zwrot, `support:agent` może go odrzucić, a zwrot wykonuje się dokładnie raz | S-04, S-09 | MS-08   | done |
| S-07 | ticket-triage                  | pracownik uruchamia triage i dostaje szkic odpowiedzi albo eskalację        | S-05          | MS-09        | done |
| S-10 | agent-guardrails               | pracownik dostaje odpowiedź mimo chwilowej awarii modelu, bez wycieku PII   | S-02, F-02    | MS-10        | done |

## Streams

Navigation aid — groups items that share a Prerequisites chain. Canonical ordering still lives in the dependency graph below; this table is the proposed reading order across parallel tracks.

| Stream | Theme                   | Chain                                                   | Note                                                                                   |
| ------ | ----------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 0      | Testy                   | `F-01`, `F-02` → `S-00`                                 | Na szczycie: dalsze wycinki zakładają działającą bramkę `npm test`.                    |
| A      | Szkielet i rozmowa      | `S-00` → `S-01` → `S-02` → `S-09` → `S-03` → `S-04`     | Główna ścieżka nauki: od Nest do rozmowy z pamięcią; klucz API przed pierwszym endpointem rozmowy. |
| B      | Wymienny model          | `F-02` → `S-10`                                         | Dołącza do A w `S-01`; `S-10` wymaga też `S-02`.                                       |
| C      | Wiedza i triage         | `S-05` → `S-07`                                         | Dołącza do A w `S-04` (Postgres); triage używa retrievera z `S-05`.                     |
| D      | Zgoda człowieka         | `S-06`                                                  | Dołącza do A w `S-04`; HITL, wznowienie biegu i wszystkie ochrony zwrotu w jednym wycinku. |
| E      | Ślady                   | `S-08`                                                  | Zaraz po `S-01`, żeby każdy bieg agenta miał trace.                                    |

## Baseline

What's already in place in the codebase as of `2026-12-06` (po S-05; sprawdzone w kodzie).
Foundations below assume these are present and do NOT re-scaffold them.

- **Frontend:** absent — poza zakresem, szablon udostępnia tylko API.
- **Backend / API:** present — NestJS w `src/api/`: `GET /v1/health`, `GET /v1/ready` (Postgres i manifest wersji indeksu), `POST /v1/chat`, `POST /v1/conversations/:id/messages` (SSE), `GET /v1/me`; filtr błędów, pipe walidacji, `x-request-id`.
- **Data:** present — Postgres z pgvector: migracje `001_app_tables` i `002_index_versions` (`npm run db:setup`), checkpointer LangGraph, lease i idempotencja w `src/adapters/pg-*`, `PgVectorIndex` z wersjami indeksu, CLI `npm run ingest` i `npm run index-versions`.
- **Auth:** partial — klucz API i nagłówki tożsamości (`x-tenant-id`, `x-user-id`, `x-user-roles`) w `src/api/common/auth/api-key-identity.guard.ts`; tożsamości ufamy od backendu przed API, bez własnego dostawcy tożsamości.
- **Deploy / infra:** partial — `.github/workflows/ci.yml` (audit, typecheck, lint, `npm test`, build, `review:check`, `test:integration`; job `evals` to zaślepka), `review.yml` (`ai-review`), `claude-review.yml`; brak `Dockerfile`.
- **Observability:** present — `nestjs-pino` z request id i kosztem biegu, LangSmith z anonimizacją i `requestId` (`src/observability/`).
- **Model LLM:** present — `src/models/` z rejestrem dostawców, `createChatModel` i `createEmbeddings`; `npm run model:check`.
- **Agent i wiedza:** present — agent wsparcia na `createAgent` z narzędziami `get_ticket` i `search_knowledge_base`, cytowania sprawdzane w kodzie, pamięć rozmowy w checkpointerze.
- **Testy:** present — Vitest: 60 plików i 605 testów jednostkowych, 8 plików i 51 testów integracyjnych (Docker), testy grafu agenta.

## Foundations

### F-01: Szkielet aplikacji NestJS

- **Outcome:** (foundation) aplikacja Nest startuje z `npm run build && npm start`, odpowiada na `GET /v1/health`, czyta konfigurację przez `loadEnv` i zamienia błędy na odpowiedzi przez `AppError`.
- **Change ID:** nest-app-skeleton
- **PRD refs:** MS-01
- **Unlocks:** S-00, S-01.
- **Prerequisites:** —
- **Parallel with:** F-02
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Pierwsze zetknięcie z TS 7 i Nest 12 (dekoratory, brak `@nestjs/cli`); pułapki są opisane w ustaleniach 9–12 głównego planu. Zrobione bez testów; dostaje je w S-00.
- **Status:** done

### F-02: Wymienny dostawca modelu

- **Outcome:** (foundation) model czatu i embeddingów wybiera `.env` w formacie `<dostawca>:<model>`; `loadEnv` wymaga klucza tylko użytego dostawcy, a pakiety dostawców importuje wyłącznie `src/models/`.
- **Change ID:** swappable-model-provider
- **PRD refs:** MS-02
- **Unlocks:** S-00, S-01, S-10.
- **Prerequisites:** —
- **Parallel with:** F-01
- **Blockers:** —
- **Unknowns:**
  - ~~Czy wersje pakietów `@langchain/<dostawca>` są zgodne z przypiętym `@langchain/core`?~~ Rozstrzygnięte 2026-12-03: core podbity do 1.5.2, `@langchain/anthropic` 1.6.7 i `@langchain/openrouter` 0.4.27 pasują.
- **Risk:** Wymienność sprawdzono ręcznie u jednego dostawcy; pozostałe ścieżki (`anthropic`, `openrouter`, embeddingi OpenRoutera) sprawdzą dopiero testy z S-00.
- **Status:** done

## Slices

### S-00: Testy automatyczne dla F-01 i F-02

- **Outcome:** zespół uruchamia `npm run typecheck && npm run lint && npm test` i dostaje zielony wynik, który obejmuje API Nest z F-01 i wybór modelu z F-02; celowe zepsucie któregoś z nich daje czerwony test.
- **Change ID:** foundation-tests
- **PRD refs:** MS-00
- **Prerequisites:** F-01, F-02
- **Parallel with:** —
- **Blockers:** —
- **Zakres** (szczegóły: `docs/PLAN-ALTERNATYWNY.md`, etap 2b):
  - `/10x-test-plan` (`context/foundation/test-plan.md`) i `/10x-configure-hook` z bramką testów;
  - API: `/v1/health`, `/v1/ready`, `404` z `requestId` równym `x-request-id`, przekazany `x-request-id`, `413 PAYLOAD_TOO_LARGE`, `400 VALIDATION_FAILED`, mapowanie kodów w `AppExceptionFilter`, `ZodValidationPipe`; aplikacja z `configureApp` na losowym porcie i `fetch`, bez nowych pakietów;
  - modele: `parseModelSpec`, wybór klasy w `createChatModel` i `createEmbeddings` dla `openai`, `anthropic`, `openrouter`, przekazanie `timeoutMs` i `maxRetries`, bez sieci;
  - `loadEnv`: klucz tylko dla użytych dostawców, `MODEL` bez wartości domyślnej;
  - `model:check`: redakcja zamaskowanego ogona klucza;
  - reguła architektury „pakiety dostawców tylko w `src/models/`” z przypadkiem łamiącym.
- **Unknowns:**
  - Czy redakcja z `scripts/model-check.ts` jest eksportowana, czy trzeba ją wydzielić do funkcji? — Owner: team. Block: no.
- **Risk:** Wszystkie kolejne wycinki dopisują testy do tej bramki; bez niej każdy z nich musiałby ją budować sam. Celowe zepsucie sprawdza, że testy naprawdę coś łapią.
- **Status:** done

### S-01: Pierwsza odpowiedź modelu

- **Outcome:** pracownik wysyła wiadomość przez `POST /v1/chat` i dostaje odpowiedź modelu w JSON; log żądania ma koszt biegu w dolarach.
- **Change ID:** first-model-reply
- **PRD refs:** MS-03
- **Prerequisites:** S-00
- **Parallel with:** —
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** `maxTokens` i `timeout` dla każdej roli modelu, timeout OpenRoutera (ustalenie 53), datowane snapshoty w `.env.example`, `estimateCostUsd` z tabelą cen (zadanie 11.3, bez Prometheusa), licznik braku `usage_metadata`.
- **Unknowns:** —
- **Risk:** Najmniejszy krok łączący Nest z modelem; wykrywa problemy z kluczami i fabryką modelu, zanim dojdzie agent. Koszt liczony od pierwszego wywołania, a nie dopiero w etapie 17.
- **Status:** done

### S-08: Trace'y w LangSmith

- **Outcome:** zespół ogląda biegi w LangSmith, a dane osobowe i identyfikatory użytkownika są w nich zanonimizowane; każdy bieg ma `requestId`, więc łączy się z logiem żądania.
- **Change ID:** langsmith-tracing
- **PRD refs:** MS-03
- **Prerequisites:** S-01, klucz LangSmith
- **Parallel with:** S-02
- **Blockers:** —
- **Zakres:** zadanie 1.2 i `requestId` w metadanych biegu z zadania 10.7. Do tego koszt biegów przerwanych limitem albo czasem: od S-02 `askSupportAgent` liczy użycie tylko po udanym biegu, więc bieg z `RUN_LIMIT_EXCEEDED` lub `RUN_TIMEOUT` (do 5 płatnych wywołań modelu) nie zostawia kosztu w logu. Callbacki biegu mają rejestrować użycie każdego wywołania (przegląd `agent-ticket-lookup`, F2). Także oryginalne błędy narzędzi: `ToolErrorSanitizer` zamienia je dla modelu na `TOOL_ERROR` i nigdzie ich nie zapisuje, bo rdzeń nie ma loggera (komentarz `ai-review` w PR #7).
- **Unknowns:** —
- **Risk:** Przeniesione z etapu 10 do etapu 3: zwroty (S-06) nie mogą działać bez śladu biegu.
- **Status:** done

### S-02: Agent odpowiada z narzędzia

- **Outcome:** pracownik pyta „Jaki jest status T-1001?” i dostaje odpowiedź agenta opartą na wyniku narzędzia `get_ticket`; po przekroczeniu limitu wywołań kolejna wiadomość w tej samej rozmowie działa.
- **Change ID:** agent-ticket-lookup
- **PRD refs:** MS-04
- **Prerequisites:** S-01, kilka ticketów w pamięci na sztywno
- **Parallel with:** S-08, S-10
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** jawny `recursionLimit: env.RECURSION_LIMIT`, limity wywołań modelu i narzędzi (zadanie 5.3), zerowanie liczników i `exitBehavior: "error"` (zadanie 11.1), `SupportAnswerSchema` i `finalizeSupportAnswer` w uproszczeniu (zadanie 5.4, potrzebne w S-03).
- **Unknowns:**
  - Który model u każdego używanego dostawcy obsługuje wywołania narzędzi (zwłaszcza przy lokalnej Ollamie)? — Owner: user. Block: no.
- **Risk:** Pierwszy dowód działania całości (north star). Bez 11.1 pierwsze przekroczenie limitu blokuje rozmowę na stałe (ustalenia 30–31).
- **Status:** done

### S-09: Klucz API i tożsamość

- **Outcome:** żądanie do endpointów rozmowy bez klucza API dostaje `401`, a tożsamość z guarda trafia do `thread_id` (`userIdHash`).
- **Change ID:** api-auth
- **PRD refs:** MS-05
- **Prerequisites:** S-02
- **Parallel with:** S-08, S-10
- **Blockers:** —
- **Zakres:** zadanie 7.2. Limit żądań przeszedł do S-10, a idempotencja do S-06.
- **Unknowns:** —
- **Risk:** Przeniesione przed pierwszy endpoint rozmowy: bez tożsamości `GET` rozmowy pokazuje ją każdemu, kto zna identyfikator, a zwrot może zatwierdzić każdy.
- **Status:** done

### S-03: Rozmowa ze strumieniem

- **Outcome:** pracownik widzi tokeny, wywołania narzędzi i odpowiedź końcową na żywo, a zamknięcie karty przerywa bieg modelu; druga wiadomość w trakcie biegu dostaje `409 THREAD_BUSY`.
- **Change ID:** streamed-conversation
- **PRD refs:** MS-05
- **Prerequisites:** S-02, S-09
- **Parallel with:** S-08, S-10
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** port `ThreadLease` i adapter w pamięci (zadanie 4.3), którego wymaga zadanie 7.4.
- **Unknowns:**
  - Czy kształt elementów strumienia (ustalenie 19 głównego planu) jest taki sam u dostawców innych niż ten, na którym go sprawdzono? — Owner: team. Block: no.
- **Risk:** Rozłączenie wykrywa tylko `res.on("close")` (ustalenie 13); test i sprawdzenie ręczne obejmują zamknięcie połączenia.
- **Status:** done

### S-04: Pamięć rozmowy

- **Outcome:** pracownik kontynuuje rozmowę, a agent pamięta wcześniejsze wiadomości, także po restarcie aplikacji.
- **Change ID:** persistent-conversation-memory
- **PRD refs:** MS-06
- **Prerequisites:** S-03, Postgres uruchomiony przez `npm run db:up`
- **Parallel with:** S-08, S-10
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** lease i magazyn idempotencji w Postgresie (zadanie 4.3), `statement_timeout` (część zadania 11.27), pierwsze testy integracyjne (`npm run test:integration`).
- **Unknowns:** —
- **Risk:** Pierwszy wycinek z Postgresem; wprowadza bazę dopiero wtedy, gdy jest potrzebna (najpierw `MemorySaver`, potem `PostgresSaver`).
- **Status:** done

### S-05: Odpowiedź z bazy wiedzy

- **Outcome:** pracownik pyta o treść z bazy wiedzy i dostaje odpowiedź z identyfikatorem cytowanego źródła, sprawdzonym w kodzie; instancja z nieaktualnym indeksem nie przyjmuje ruchu (`/v1/ready` → 503).
- **Change ID:** knowledge-base-answers
- **PRD refs:** MS-07
- **Prerequisites:** S-04, pliki Markdown bazy wiedzy w repozytorium
- **Parallel with:** S-06, S-08, S-10
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** wersja indeksu i manifest z `/v1/ready` (zadanie 11.4, z M-2), fragmenty owinięte jako dane (część zadania 11.8, z M-2), `validateCitations` (zadanie 5.4), zadania 10.6 i 11.2.
- **Unknowns:**
  - ~~Który model embeddingów jest domyślny i jaki z tego wynika wymiar kolumny wektora? — Owner: user. Block: no.~~ Rozstrzygnięte 2026-12-03 (F-02): wartości domyślnej nie ma. `EMBEDDING_MODEL` i `EMBEDDING_DIMENSIONS` są wymagane, a `.env.example` podaje `openai:text-embedding-3-small` i 1536.
  - ~~Jak trzymać wersję indeksu o innym wymiarze wektora: osobna tabela czy indeks częściowy? — Owner: team. Block: no.~~ Rozstrzygnięte 2026-12-05 (`knowledge-base-answers`): indeks częściowy. Kolumna `embedding` ma typ `vector` bez wymiaru, a każda wersja dostaje własny indeks HNSW na wyrażeniu `embedding::vector(<d>)` z predykatem `index_version = '<v>'` (migracja `002_index_versions`).
- **Risk:** Treść bazy wiedzy trafia do kontekstu agenta, który w S-06 dostaje narzędzie zwrotu; owijanie dokumentów i reguła zwrotu z S-06 zamykają tę drogę wstrzyknięcia.
- **Status:** done

### S-06: Zwrot z zatwierdzeniem

- **Outcome:** osoba z rolą `support:agent` widzi zwrot zaproponowany przez agenta powyżej limitu i może go odrzucić. Zatwierdzić albo zmienić kwotę może tylko osoba z rolą `refund:approve` (ADR 0004). Bieg wznawia się po decyzji, zwrot wykonuje się dokładnie raz, a decyzja trafia do trwałego audytu.
- **Change ID:** refund-with-approval
- **PRD refs:** MS-08
- **Prerequisites:** S-04, S-09
- **Parallel with:** S-05, S-07, S-08, S-10
- **Blockers:** —
- **Zakres dodatkowy (2026-12-05):** uprawnienia (zadanie 10.3), zwrot poniżej limitu tylko na polecenie pracownika (część zadania 11.15, T3, z M-2), idempotencja (zadanie 7.3), trwały audyt (zadanie 10.2), odrzucony zwrot i zgodność czekających zatwierdzeń (zadanie 11.24), zwrot przy ponowieniu i warunek w chwili zapisu (zadanie 11.25), sprawdzenie `REFUND_EXECUTED` w `finalizeSupportAnswer` (zadanie 11.26). Testy wyścigów: podwójne zatwierdzenie, ponowienie po pełnym zwrocie, dwa równoległe zwroty (RF2, RF19, RF20).
- **Unknowns:** —
- **Risk:** Jedyna akcja nieodwracalna. Wszystkie oceny z `docs/oceny/` wskazały okno, w którym zwrot działał bez tożsamości, audytu i idempotencji; ten wycinek je zamyka. Wyścigu nie pokaże `curl`, tylko test.
- **Status:** done

### S-07: Triage ticketu

- **Outcome:** pracownik uruchamia triage ticketu i dostaje szkic odpowiedzi albo eskalację do człowieka z przerwaniem grafu.
- **Change ID:** ticket-triage
- **PRD refs:** MS-09
- **Prerequisites:** S-05
- **Parallel with:** S-06, S-08, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Jedyny jawny graf `StateSchema`; szkic odpowiedzi korzysta z retrievera z S-05, więc idzie po nim.
- **Status:** done

### S-10: Odporność i ochrona w biegu agenta

- **Outcome:** pracownik dostaje odpowiedź mimo chwilowej awarii modelu (ponowienia, opcjonalnie model zapasowy), dane osobowe nie trafiają do modelu, a zbyt częste żądania dostają odmowę.
- **Change ID:** agent-guardrails
- **PRD refs:** MS-10
- **Prerequisites:** S-02, F-02
- **Parallel with:** S-03, S-04, S-05, S-06, S-07, S-08, S-09
- **Blockers:** —
- **Zakres:** middleware PII, ponawiania i modelu zapasowego (zadanie 5.3), limit żądań (zadanie 10.4, z dawnego S-09), model zagrożeń w `docs/THREAT-MODEL.md`. Limity wywołań przeszły do S-02.
- **Unknowns:** —
- **Risk:** Kolejność middleware decyduje o tym, czy fallback w ogóle się uruchamia (ustalenia 1–2 głównego planu); błąd jest cichy, więc test sprawdza kolejność, a sprawdzenie ręczne obejmuje zły klucz modelu.
- **Status:** done

## Backlog Handoff

| Roadmap ID | Change ID                      | Suggested issue title                                            | Ready for `/10x-plan` | Notes                                                |
| ---------- | ------------------------------ | ---------------------------------------------------------------- | --------------------- | ---------------------------------------------------- |
| F-01       | nest-app-skeleton              | Szkielet NestJS z health check, konfiguracją i filtrem błędów    | done                  | Archiwum `2026-12-03-nest-app-skeleton`              |
| F-02       | swappable-model-provider       | Wymienny dostawca modelu czatu i embeddingów                     | done                  | Archiwum `2026-12-03-swappable-model-provider`       |
| S-00       | foundation-tests               | Testy automatyczne dla szkieletu Nest i wymiennego modelu        | done                  | Archiwum `2026-12-05-foundation-tests`               |
| S-01       | first-model-reply              | `POST /v1/chat` z odpowiedzią modelu i kosztem                   | done                  | Archiwum `2026-12-05-first-model-reply`              |
| S-08       | langsmith-tracing              | Trace'y w LangSmith z anonimizacją i `requestId`                 | done                  | Archiwum `2026-12-05-langsmith-tracing`              |
| S-02       | agent-ticket-lookup            | Agent z narzędziem `get_ticket` i limitami wywołań               | done                  | Archiwum `2026-12-05-agent-ticket-lookup`            |
| S-09       | api-auth                       | Klucz API i tożsamość                                            | done                  | Archiwum `2026-12-05-api-auth`                       |
| S-03       | streamed-conversation          | Rozmowa ze strumieniem SSE, lease i przerwaniem                  | done                  | Archiwum `2026-12-05-streamed-conversation`          |
| S-04       | persistent-conversation-memory | Pamięć rozmowy w Postgresie                                      | done                  | Archiwum `2026-12-05-persistent-conversation-memory` |
| S-05       | knowledge-base-answers         | RAG z wersją indeksu, dokumentami jako danymi i cytowaniami      | done                  | Archiwum `2026-12-05-knowledge-base-answers`         |
| S-06       | refund-with-approval           | Zwrot z zatwierdzeniem, audytem, idempotencją i testami wyścigów | done                  | Archiwum `2026-12-06-refund-with-approval`           |
| S-07       | ticket-triage                  | Graf triage z eskalacją                                          | done                  | Archiwum `2026-12-06-ticket-triage`                  |
| S-10       | agent-guardrails               | PII, ponawianie, model zapasowy, limit żądań, model zagrożeń     | yes                   | Run `/10x-new-plan agent-guardrails <intencja>`      |

## Open Roadmap Questions

1. ~~**Który model embeddingów jest domyślny?** Od tego zależy wymiar wektora w migracji indeksu. — Owner: user. Block: S-05.~~ Rozstrzygnięte 2026-12-03 (F-02): wartości domyślnej nie ma. `EMBEDDING_MODEL` i `EMBEDDING_DIMENSIONS` są wymagane, a `.env.example` podaje `openai:text-embedding-3-small` i 1536.
2. ~~**Czy piszemy testy?**~~ Rozstrzygnięte 2026-12-05: tak, testy automatyczne w każdym wycinku; F-01 i F-02 dostają je w S-00.

## Parked

- **Odporność na awarie dostawcy: circuit breaker i budżety tokenów (etap 11)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Ewaluacje z bramką w CI i przypadkami złośliwymi (etap 12)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Wersje promptów (etap 13)** — Why parked: zakres M-2. Wersja indeksu przeszła do S-05.
- **Lepszy retrieval: podział po nagłówkach, hybryda, rerank (etap 14)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Canary i ochrona przed wyciekiem promptu (etap 15)** — Why parked: zakres M-2. Dokumenty jako dane przeszły do S-05, a zwrot tylko na polecenie pracownika do S-06.
- **Subagent badawczy, serwer i klient MCP (etap 16)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Metryki, zdarzenie `usage`, feedback, dashboard (etap 17)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Retencja danych, Docker, CI/CD, Studio, dokumentacja (etap 18)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Sprawdzanie ręczne na drugim dostawcy modelu** — Why parked: decyzja z 2026-12-03; sprawdzamy ręcznie jednego dostawcę, a pozostałe ścieżki sprawdzają testy z S-00.
- **Frontend** — Why parked: szablon udostępnia tylko API.

## Milestone History

## Done

- **F-01: (foundation) aplikacja Nest startuje z `npm run build && npm start`, odpowiada na `GET /v1/health`, czyta konfigurację przez `loadEnv` i zamienia błędy na odpowiedzi przez `AppError`.** — Archived 2026-12-03 → `context/archive/2026-12-03-nest-app-skeleton/`. Lesson: —.
- **F-02: (foundation) model czatu i embeddingów wybiera `.env` w formacie `<dostawca>:<model>`; `loadEnv` wymaga klucza tylko użytego dostawcy, a pakiety dostawców importuje wyłącznie `src/models/`.** — Archived 2026-12-03 → `context/archive/2026-12-03-swappable-model-provider/`. Lesson: —.
- **S-00: zespół uruchamia `npm run typecheck && npm run lint && npm test` i dostaje zielony wynik, który obejmuje API Nest z F-01 i wybór modelu z F-02; celowe zepsucie któregoś z nich daje czerwony test.** — Archived 2026-12-05 → `context/archive/2026-12-05-foundation-tests/`. Lesson: —.
- **S-01: pracownik wysyła wiadomość przez `POST /v1/chat` i dostaje odpowiedź modelu w JSON; log żądania ma koszt biegu w dolarach.** — Archived 2026-12-05 → `context/archive/2026-12-05-first-model-reply/`. Lesson: —.
- **S-02: pracownik pyta „Jaki jest status T-1001?” i dostaje odpowiedź agenta opartą na wyniku narzędzia `get_ticket`; po przekroczeniu limitu wywołań kolejna wiadomość w tej samej rozmowie działa.** — Archived 2026-12-05 → `context/archive/2026-12-05-agent-ticket-lookup/`. Lesson: —.
- **S-08: zespół ogląda biegi w LangSmith, a dane osobowe i identyfikatory użytkownika są w nich zanonimizowane; każdy bieg ma `requestId`, więc łączy się z logiem żądania.** — Archived 2026-12-05 → `context/archive/2026-12-05-langsmith-tracing/`. Lesson: —.
- **S-09: żądanie do endpointów rozmowy bez klucza API dostaje `401`, a tożsamość z guarda trafia do `thread_id` (`userIdHash`).** — Archived 2026-12-05 → `context/archive/2026-12-05-api-auth/`. Lesson: —.
- **S-03: pracownik widzi tokeny, wywołania narzędzi i odpowiedź końcową na żywo, a zamknięcie karty przerywa bieg modelu; druga wiadomość w trakcie biegu dostaje `409 THREAD_BUSY`.** — Archived 2026-12-05 → `context/archive/2026-12-05-streamed-conversation/`. Lesson: —.
- **S-04: pracownik kontynuuje rozmowę, a agent pamięta wcześniejsze wiadomości, także po restarcie aplikacji.** — Archived 2026-12-05 → `context/archive/2026-12-05-persistent-conversation-memory/`. Lesson: —.
- **S-05: pracownik pyta o treść z bazy wiedzy i dostaje odpowiedź z identyfikatorem cytowanego źródła, sprawdzonym w kodzie; instancja z nieaktualnym indeksem nie przyjmuje ruchu (`/v1/ready` → 503).** — Archived 2026-12-05 → `context/archive/2026-12-05-knowledge-base-answers/`. Lesson: —.
- **S-07: pracownik uruchamia triage ticketu i dostaje szkic odpowiedzi albo eskalację do człowieka z przerwaniem grafu.** — Archived 2026-12-06 → `context/archive/2026-12-06-ticket-triage/`. Lesson: —.
- **S-06: osoba z rolą `support:agent` widzi zwrot zaproponowany przez agenta powyżej limitu i może go odrzucić. Zatwierdzić albo zmienić kwotę może tylko osoba z rolą `refund:approve` (ADR 0004). Bieg wznawia się po decyzji, zwrot wykonuje się dokładnie raz, a decyzja trafia do trwałego audytu.** — Archived 2026-12-06 → `context/archive/2026-12-06-refund-with-approval/`. Lesson: —.
- **S-10: pracownik dostaje odpowiedź mimo chwilowej awarii modelu (ponowienia, opcjonalnie model zapasowy), dane osobowe nie trafiają do modelu, a zbyt częste żądania dostają odmowę.** — Archived 2026-12-06 → `context/archive/2026-12-06-agent-guardrails/`. Lesson: —.
