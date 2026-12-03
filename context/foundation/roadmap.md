---
project: langchain-agent-template
version: 1
status: draft                    # draft | active | locked
created: 2026-12-03
updated: 2026-12-03
prd_version: —
main_goal: learn
top_blocker: skills
milestone_id: working-support-agent-on-nest
milestone_seq: 1
milestone_status: open           # open | done
---

# Roadmap: langchain-agent-template

> Derived from `docs/PLAN-ALTERNATYWNY.md` (etapy 1–10) + auto-researched codebase baseline.
> Edit-in-place; the next milestone continues this file. Archive only when an independent roadmap replaces it.
> Slices below are listed in dependency order. The "At a glance" table is the index.

## Milestone

**M-1: Działający agent obsługi na NestJS** — Status: open

- **Intent:** Aplikacja NestJS z agentem obsługi zgłoszeń, który działa u dowolnego dostawcy modelu: odpowiada z narzędzi i z bazy wiedzy, pamięta rozmowę, prosi człowieka o zgodę na zwrot i robi triage ticketu. Wszystko pod uwierzytelnianiem, z trace'ami i limitami.
- **Source materials:** `docs/PLAN-ALTERNATYWNY.md`, etapy 1–10. Szczegóły techniczne każdego etapu: zadania z `docs/PLAN-IMPLEMENTACJI.md` wskazane w planie alternatywnym.
- **Done when:** każdy element F-NN i S-NN poniżej ma status `done`. Każdy etap sprawdzony ręcznie (`npm run typecheck && npm run lint`, start aplikacji, `curl`). Testów nie piszemy ani nie uruchamiamy (decyzja z 2026-12-03).
- **Scope anchors:** kotwice z planu alternatywnego, jedna na etap:
  - MS-01: Prosta aplikacja NestJS z `GET /v1/health`, konfiguracją z `loadEnv` i filtrem błędów `AppError` (etap 1).
  - MS-02: Wymienny dostawca modelu: model czatu i embeddingów wybierany w `.env` w formacie `<dostawca>:<model>`, klucz wymagany tylko dla użytego dostawcy, kod poza `src/models/` nie zna dostawcy (etap 2).
  - MS-03: Pierwsza odpowiedź modelu przez `POST /v1/chat` (etap 3).
  - MS-04: Agent z narzędziem `get_ticket` na danych w pamięci (etap 4).
  - MS-05: Strumień SSE z przerwaniem biegu po zamknięciu karty (etap 5).
  - MS-06: Pamięć rozmowy, najpierw w pamięci, potem w Postgresie (etap 6).
  - MS-07: RAG z bazy wiedzy Markdown w pgvector, z cytowaniami (etap 7).
  - MS-08: Zwrot z zatwierdzeniem przez człowieka (etap 8).
  - MS-09: Graf triage z eskalacją (etap 9).
  - MS-10: Obserwowalność i bezpieczeństwo: LangSmith z redakcją, klucz API, limit żądań, idempotencja, middleware agenta (etap 10).

## Vision recap

Szablon agenta w TypeScript na LangChain v1, LangGraph i LangSmith, z NestJS jako warstwą HTTP i przykładową domeną obsługi zgłoszeń. Plan alternatywny buduje go od najprostszej działającej aplikacji, dokładając po jednej możliwości agenta na etap, żeby poznać każdy element stosu w działaniu. Dostawca modelu jest wymienny: OpenAI to jedna z opcji, nie założenie.

## North star

**S-02: pracownik pyta o status ticketu i dostaje odpowiedź agenta opartą na wyniku narzędzia** — to pierwszy moment, w którym Nest, wymienny model i `createAgent` działają razem. Przy celu „nauka” to najmniejszy przepływ, który pokazuje cały szkielet w działaniu.

> „North star” znaczy tu: najmniejszy wycinek od żądania HTTP do odpowiedzi, którego działanie dowodzi, że podejście jest dobre. Stoi tak wcześnie, jak pozwalają zależności, bo dalsze etapy mają sens tylko wtedy, gdy ten działa.

## At a glance

| ID   | Change ID                      | Outcome (user can …)                                                        | Prerequisites | PRD refs     | Status   |
| ---- | ------------------------------ | --------------------------------------------------------------------------- | ------------- | ------------ | -------- |
| F-01 | nest-app-skeleton              | (foundation) aplikacja Nest startuje i odpowiada na `GET /v1/health`         | —             | MS-01        | done        |
| F-02 | swappable-model-provider       | (foundation) model czatu i embeddingów wybiera `.env`, nie kod              | —             | MS-02        | done |
| S-01 | first-model-reply              | pracownik wysyła wiadomość i dostaje odpowiedź modelu                       | F-01, F-02    | MS-03        | proposed |
| S-02 | agent-ticket-lookup            | pracownik pyta o ticket i dostaje odpowiedź agenta z narzędzia              | S-01          | MS-04        | proposed |
| S-03 | streamed-conversation          | pracownik widzi odpowiedź na żywo, a zamknięcie karty przerywa bieg         | S-02          | MS-05        | proposed |
| S-04 | persistent-conversation-memory | pracownik kontynuuje rozmowę, także po restarcie aplikacji                  | S-03          | MS-06        | proposed |
| S-05 | knowledge-base-answers         | pracownik dostaje odpowiedź z bazy wiedzy z cytowanym źródłem               | S-04          | MS-07        | proposed |
| S-06 | refund-with-approval           | osoba zatwierdzająca akceptuje albo odrzuca zwrot zaproponowany przez agenta | S-04          | MS-08        | proposed |
| S-07 | ticket-triage                  | pracownik uruchamia triage i dostaje szkic odpowiedzi albo eskalację        | S-05          | MS-09        | proposed |
| S-08 | langsmith-tracing              | zespół ogląda biegi agenta w LangSmith bez surowych danych osobowych        | S-02          | MS-10        | proposed |
| S-09 | api-auth-and-limits            | tylko klient z kluczem API korzysta z API, w limicie żądań, bez dubli       | S-03          | MS-10        | proposed |
| S-10 | agent-guardrails               | pracownik dostaje odpowiedź mimo chwilowej awarii modelu, bez wycieku PII   | S-02, F-02    | MS-10        | proposed |

## Streams

Navigation aid — groups items that share a Prerequisites chain. Canonical ordering still lives in the dependency graph below; this table is the proposed reading order across parallel tracks.

| Stream | Theme                   | Chain                                          | Note                                                                                   |
| ------ | ----------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| A      | Szkielet i rozmowa      | `F-01` → `S-01` → `S-02` → `S-03` → `S-04`     | Główna ścieżka nauki: od Nest do rozmowy z pamięcią.                                    |
| B      | Wymienny model          | `F-02` → `S-10`                                | Dołącza do A w `S-01`; `S-10` wymaga też `S-02`.                                       |
| C      | Wiedza i triage         | `S-05` → `S-07`                                | Dołącza do A w `S-04` (Postgres); triage używa retrievera z `S-05`.                     |
| D      | Zgoda człowieka         | `S-06`                                         | Dołącza do A w `S-04`; najważniejsze nowe API do nauki: HITL i wznowienie biegu.       |
| E      | Dostęp i ślady          | `S-08` → `S-09`                                | Kolejność czytania, nie zależność: `S-08` dołącza do A w `S-02`, `S-09` w `S-03`.      |

## Baseline

What's already in place in the codebase as of `2026-12-03` (auto-researched + user-confirmed).
Foundations below assume these are present and do NOT re-scaffold them.

- **Frontend:** absent — poza zakresem, szablon udostępnia tylko API.
- **Backend / API:** absent — `src/api/` pusty; skrypty `dev` i `start` w `package.json` wskazują nieistniejący `src/index.ts`. Obecne: `loadEnv` (`src/config/env.ts`), `buildStartupSummary` (`src/config/startup-summary.ts`), `AppError` (`src/errors/app-error.ts`).
- **Data:** partial — `docker-compose.yml` z `pgvector/pgvector:pg17`, zależność `pg`; brak migracji, adapterów i `scripts/db-setup.ts`.
- **Auth:** absent.
- **Deploy / infra:** partial — `.github/workflows/ci.yml` (typecheck, build, lint, test; job `evals` to zaślepka); brak `Dockerfile`.
- **Observability:** partial — zależność `pino` i podsumowanie konfiguracji przy starcie; brak loggera i podłączenia LangSmith.
- **Model LLM:** partial — `src/config/env.ts` ma domyślny `openai:gpt-4.1-mini` i zawsze wymaga `OPENAI_API_KEY`; brak `src/models/`.

## Foundations

### F-01: Szkielet aplikacji NestJS

- **Outcome:** (foundation) aplikacja Nest startuje z `npm run build && npm start`, odpowiada na `GET /v1/health`, czyta konfigurację przez `loadEnv` i zamienia błędy na odpowiedzi przez `AppError`.
- **Change ID:** nest-app-skeleton
- **PRD refs:** MS-01
- **Unlocks:** S-01; ścieżka weryfikacji „start aplikacji + `curl`”, której używa każdy kolejny wycinek zamiast testów.
- **Prerequisites:** —
- **Parallel with:** F-02
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Pierwsze zetknięcie z TS 7 i Nest 12 (dekoratory, brak `@nestjs/cli`); pułapki są opisane w ustaleniach 9–12 głównego planu, więc szkielet idzie pierwszy, zanim dojdzie LLM.
- **Status:** in-progress

### F-02: Wymienny dostawca modelu

- **Outcome:** (foundation) model czatu i embeddingów wybiera `.env` w formacie `<dostawca>:<model>`; `loadEnv` wymaga klucza tylko użytego dostawcy, a pakiety dostawców importuje wyłącznie `src/models/`.
- **Change ID:** swappable-model-provider
- **PRD refs:** MS-02
- **Unlocks:** S-01, S-10.
- **Prerequisites:** —
- **Parallel with:** F-01
- **Blockers:** —
- **Unknowns:**
  - ~~Czy wersje pakietów `@langchain/<dostawca>` są zgodne z przypiętym `@langchain/core`?~~ Rozstrzygnięte 2026-12-03: core podbity do 1.5.2, `@langchain/anthropic` 1.6.7 i `@langchain/openrouter` 0.4.27 pasują.
- **Risk:** Obecny `env.ts` wymusza OpenAI; poprawka musi przyjść przed pierwszym wywołaniem modelu, inaczej założenie o jednym dostawcy rozejdzie się po kodzie.
- **Status:** done

## Slices

### S-01: Pierwsza odpowiedź modelu

- **Outcome:** pracownik wysyła wiadomość przez `POST /v1/chat` i dostaje odpowiedź modelu w JSON.
- **Change ID:** first-model-reply
- **PRD refs:** MS-03
- **Prerequisites:** F-01, F-02
- **Parallel with:** —
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Najmniejszy krok łączący Nest z modelem; wykrywa problemy z kluczami i fabryką modelu, zanim dojdzie agent.
- **Status:** proposed

### S-02: Agent odpowiada z narzędzia

- **Outcome:** pracownik pyta „Jaki jest status T-1001?” i dostaje odpowiedź agenta opartą na wyniku narzędzia `get_ticket`.
- **Change ID:** agent-ticket-lookup
- **PRD refs:** MS-04
- **Prerequisites:** S-01, kilka ticketów w pamięci na sztywno
- **Parallel with:** —
- **Blockers:** —
- **Unknowns:**
  - Który model u każdego używanego dostawcy obsługuje wywołania narzędzi (zwłaszcza przy lokalnej Ollamie)? — Owner: user. Block: no.
- **Risk:** Pierwszy dowód działania całości (north star); przesuwanie go później opóźniłoby naukę `createAgent`.
- **Status:** proposed

### S-03: Rozmowa ze strumieniem

- **Outcome:** pracownik widzi tokeny, wywołania narzędzi i odpowiedź końcową na żywo, a zamknięcie karty przerywa bieg modelu.
- **Change ID:** streamed-conversation
- **PRD refs:** MS-05
- **Prerequisites:** S-02
- **Parallel with:** S-08, S-10
- **Blockers:** —
- **Unknowns:**
  - Czy kształt elementów strumienia (ustalenie 19 głównego planu) jest taki sam u dostawców innych niż ten, na którym go sprawdzono? — Owner: team. Block: no.
- **Risk:** Rozłączenie wykrywa tylko `res.on("close")` (ustalenie 13); bez testów łatwo to przeoczyć, dlatego sprawdzenie ręczne obejmuje zamknięcie `curl -N`.
- **Status:** proposed

### S-04: Pamięć rozmowy

- **Outcome:** pracownik kontynuuje rozmowę, a agent pamięta wcześniejsze wiadomości, także po restarcie aplikacji.
- **Change ID:** persistent-conversation-memory
- **PRD refs:** MS-06
- **Prerequisites:** S-03, Postgres uruchomiony przez `npm run db:up`
- **Parallel with:** S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Pierwszy wycinek z Postgresem; wprowadza bazę dopiero wtedy, gdy jest potrzebna (najpierw `MemorySaver`, potem `PostgresSaver`).
- **Status:** proposed

### S-05: Odpowiedź z bazy wiedzy

- **Outcome:** pracownik pyta o treść z bazy wiedzy i dostaje odpowiedź z identyfikatorem cytowanego źródła.
- **Change ID:** knowledge-base-answers
- **PRD refs:** MS-07
- **Prerequisites:** S-04, pliki Markdown bazy wiedzy w repozytorium
- **Parallel with:** S-06, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:**
  - ~~Który model embeddingów jest domyślny i jaki z tego wynika wymiar kolumny wektora? — Owner: user. Block: no.~~ Rozstrzygnięte 2026-12-03 (F-02): wartości domyślnej nie ma. `EMBEDDING_MODEL` i `EMBEDDING_DIMENSIONS` są wymagane, a `.env.example` podaje `openai:text-embedding-3-small` i 1536.
- **Risk:** Zmiana dostawcy embeddingów zmienia wymiar wektora i wymaga ponownej indeksacji; wymiar trzeba ustalić przed pierwszą migracją indeksu.
- **Status:** proposed

### S-06: Zwrot z zatwierdzeniem

- **Outcome:** osoba zatwierdzająca widzi zwrot zaproponowany przez agenta powyżej limitu i akceptuje go albo odrzuca, a bieg agenta wznawia się po decyzji.
- **Change ID:** refund-with-approval
- **PRD refs:** MS-08
- **Prerequisites:** S-04
- **Parallel with:** S-05, S-07, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Najważniejsze nowe API przy celu „nauka” (HITL, przerwanie i wznowienie); zależy tylko od pamięci rozmowy, więc może iść równolegle z RAG.
- **Status:** proposed

### S-07: Triage ticketu

- **Outcome:** pracownik uruchamia triage ticketu i dostaje szkic odpowiedzi albo eskalację do człowieka z przerwaniem grafu.
- **Change ID:** ticket-triage
- **PRD refs:** MS-09
- **Prerequisites:** S-05
- **Parallel with:** S-06, S-08, S-09, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Jedyny jawny graf `StateSchema`; szkic odpowiedzi korzysta z retrievera z S-05, więc idzie po nim.
- **Status:** proposed

### S-08: Trace'y w LangSmith

- **Outcome:** zespół ogląda biegi agenta w LangSmith, a dane osobowe i identyfikatory użytkownika są w nich zanonimizowane.
- **Change ID:** langsmith-tracing
- **PRD refs:** MS-10
- **Prerequisites:** S-02, klucz LangSmith
- **Parallel with:** S-03, S-04, S-05, S-06, S-07, S-09, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Bez testów trace'y są głównym narzędziem do zrozumienia biegu; można je włączyć zaraz po pierwszym agencie.
- **Status:** proposed

### S-09: Klucz API, limit żądań i idempotencja

- **Outcome:** żądanie bez klucza API dostaje `401`, zbyt częste żądania dostają odmowę, a ponowienie z tym samym `Idempotency-Key` nie wykonuje akcji drugi raz.
- **Change ID:** api-auth-and-limits
- **PRD refs:** MS-10
- **Prerequisites:** S-03
- **Parallel with:** S-04, S-05, S-06, S-07, S-08, S-10
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Ochrona endpointów rozmowy; idzie po strumieniu, bo guard i interceptor obejmują endpoint z S-03.
- **Status:** proposed

### S-10: Odporność i ochrona w biegu agenta

- **Outcome:** pracownik dostaje odpowiedź mimo chwilowej awarii modelu (ponowienia, opcjonalnie model zapasowy), a dane osobowe nie trafiają do modelu.
- **Change ID:** agent-guardrails
- **PRD refs:** MS-10
- **Prerequisites:** S-02, F-02
- **Parallel with:** S-03, S-04, S-05, S-06, S-07, S-08, S-09
- **Blockers:** —
- **Unknowns:** —
- **Risk:** Kolejność middleware decyduje o tym, czy fallback w ogóle się uruchamia (ustalenia 1–2 głównego planu); błąd jest cichy, więc sprawdzenie ręczne obejmuje zły klucz modelu.
- **Status:** proposed

## Backlog Handoff

| Roadmap ID | Change ID                      | Suggested issue title                                         | Ready for `/10x-plan` | Notes |
| ---------- | ------------------------------ | ------------------------------------------------------------- | --------------------- | ----- |
| F-01       | nest-app-skeleton              | Szkielet NestJS z health check, konfiguracją i filtrem błędów | yes                   | Run `/10x-plan nest-app-skeleton` |
| F-02       | swappable-model-provider       | Wymienny dostawca modelu czatu i embeddingów                  | yes                   | Run `/10x-plan swappable-model-provider` |
| S-01       | first-model-reply              | `POST /v1/chat` z odpowiedzią modelu                          | no                    | Czeka na F-01 i F-02 |
| S-02       | agent-ticket-lookup            | Agent z narzędziem `get_ticket`                               | no                    | Czeka na S-01 |
| S-03       | streamed-conversation          | Rozmowa ze strumieniem SSE i przerwaniem                      | no                    | Czeka na S-02 |
| S-04       | persistent-conversation-memory | Pamięć rozmowy w Postgresie                                   | no                    | Czeka na S-03 |
| S-05       | knowledge-base-answers         | RAG z bazy wiedzy z cytowaniami                               | no                    | Czeka na S-04 |
| S-06       | refund-with-approval           | Zwrot z zatwierdzeniem przez człowieka                        | no                    | Czeka na S-04 |
| S-07       | ticket-triage                  | Graf triage z eskalacją                                       | no                    | Czeka na S-05 |
| S-08       | langsmith-tracing              | Trace'y w LangSmith z anonimizacją                            | no                    | Czeka na S-02 |
| S-09       | api-auth-and-limits            | Klucz API, limit żądań i idempotencja                         | no                    | Czeka na S-03 |
| S-10       | agent-guardrails               | PII, limity, ponawianie i model zapasowy                      | no                    | Czeka na S-02 i F-02 |

## Open Roadmap Questions

1. ~~**Który model embeddingów jest domyślny?** Od tego zależy wymiar wektora w migracji indeksu. — Owner: user. Block: S-05.~~ Rozstrzygnięte 2026-12-03 (F-02): wartości domyślnej nie ma. `EMBEDDING_MODEL` i `EMBEDDING_DIMENSIONS` są wymagane, a `.env.example` podaje `openai:text-embedding-3-small` i 1536.

## Parked

- **Odporność na awarie dostawcy: circuit breaker i budżety tokenów (etap 11)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Ewaluacje i porównanie dostawców (etap 12)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Wersje promptów i indeksu, `/v1/ready` (etap 13)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Lepszy retrieval: podział po nagłówkach, hybryda, rerank (etap 14)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Bezpieczeństwo treści: dokumenty jako dane, zwrot tylko na polecenie pracownika (etap 15)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Subagent badawczy, serwer i klient MCP (etap 16)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Metryki, zdarzenie `usage`, feedback, dashboard (etap 17)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Retencja danych, Docker, CI/CD, Studio, dokumentacja (etap 18)** — Why parked: zakres M-2, szkic w `context/foundation/roadmap-m2-draft.md`.
- **Testy automatyczne** — Why parked: decyzja z 2026-12-03; przy pracy według tej mapy nie piszemy ani nie uruchamiamy testów, bramka to `npm run typecheck && npm run lint`.
- **Sprawdzanie na drugim dostawcy modelu** — Why parked: decyzja z 2026-12-03; wymienność zapewnia format `MODEL=<dostawca>:<model>`, sprawdzamy jednego dostawcę.
- **Frontend** — Why parked: szablon udostępnia tylko API.

## Milestone History

## Done

- **F-01: (foundation) aplikacja Nest startuje z `npm run build && npm start`, odpowiada na `GET /v1/health`, czyta konfigurację przez `loadEnv` i zamienia błędy na odpowiedzi przez `AppError`.** — Archived 2026-12-03 → `context/archive/2026-12-03-nest-app-skeleton/`. Lesson: —.
- **F-02: (foundation) model czatu i embeddingów wybiera `.env` w formacie `<dostawca>:<model>`; `loadEnv` wymaga klucza tylko użytego dostawcy, a pakiety dostawców importuje wyłącznie `src/models/`.** — Archived 2026-12-03 → `context/archive/2026-12-03-swappable-model-provider/`. Lesson: —.
