---
project: langchain-agent-template
version: 3
status: draft                    # draft | active | locked
created: 2026-12-03
updated: 2026-12-10
prd_version: —
main_goal: quality
top_blocker: decisions
milestone_id: production-ready-agent
milestone_seq: 2
milestone_status: open           # open | done
---

# Roadmap: langchain-agent-template

> Derived from `docs/PLAN-ALTERNATYWNY.md` (etapy 11–18) and the M-2 scope draft (formerly `context/foundation/roadmap-m2-draft.md`) + auto-researched codebase baseline.
> Zmiany 2026-12-06: M-1 zamknięty. Kolejność M-2 wynika z sekcji „Consumes” i list plików zadań w `docs/plan-implementacji/` (zadanie, które zmienia plik tworzony przez inne zadanie M-2, idzie po nim) oraz z celu `quality`.
> Edit-in-place; the next milestone continues this file. Archive only when an independent roadmap replaces it.
> Slices below are listed in dependency order. The "At a glance" table is the index.

## Milestone

**M-2: Agent gotowy do produkcji** — Status: open

- **Intent:** Agent z M-1 staje się mierzalny, odporny na dłuższe awarie dostawcy, bezpieczny wobec treści z zewnątrz i gotowy do wdrożenia z obrazu. Jakość odpowiedzi mierzą evale w CI, a koszt, opóźnienie i awarie widać w metrykach.
- **Source materials:** `docs/PLAN-ALTERNATYWNY.md`, etapy 11–18. Szczegóły techniczne: zadania z `docs/plan-implementacji/` wskazane przy każdym wycinku. Decyzje: `docs/TO-BE-DISCUSSED.md`. Kotwice MS-19 i MS-20: opis użytkownika z 2026-12-07 (bezpieczeństwo API i CI, testy mutacyjne).
- **Done when:** każdy element S-NN poniżej ma status `done`. Każdy wycinek ma testy automatyczne i zieloną bramkę `npm run typecheck && npm run lint && npm test && npm run test:integration`. Start aplikacji i `curl` zostają jako sprawdzenie ręczne na jednym dostawcy modelu.
- **Scope anchors:** kotwice z planu alternatywnego, jedna na etap:
  - MS-11: Odporność na awarie dostawcy: circuit breaker modelu i budżety tokenów na bieg i na dzień tenanta (etap 11; zadania 11.10, 11.11).
  - MS-12: Ewaluacje: dataset w LangSmith, runner `npm run evals`, bramka evali w CI, przypadki złośliwe i spoza bazy, uzasadnienie sędziego przed werdyktem (etap 12; zadania 8.1–8.3, 10.8, część 11.27).
  - MS-13: Wersje promptów w metadanych biegów (etap 13; zadanie 11.5). Wersja indeksu weszła w M-1 (S-05).
  - MS-14: Lepszy retrieval: podział po nagłówkach, wyszukiwanie hybrydowe z flagą rolloutu, rerank z fallbackiem za portem (etap 14; zadania 11.6, 11.7, 11.9).
  - MS-15: Bezpieczeństwo treści: canary i ochrona przed wyciekiem promptu (etap 15; reszta zadania 11.8). Dokumenty jako dane i zwrot tylko na polecenie pracownika weszły w M-1 (S-05, S-06).
  - MS-16: Wielu agentów i MCP: subagent badawczy, serwer MCP z wyszukiwaniem w bazie wiedzy, klient MCP z listą dozwolonych narzędzi (etap 16; zadania 11.13–11.15).
  - MS-17: Metryki, dashboard i feedback: `/metrics` z etykietą dostawcy i modelu, zdarzenie `usage` w strumieniu, feedback użytkownika, dashboard, alerty i runbook (etap 17; zadania 11.3, 11.12, 11.16, 11.20).
  - MS-18: Dane i wdrożenie: retencja i usuwanie rozmów, obraz Dockera z CI/CD, LangGraph Studio, dokumentacja z `AGENTS.md` (etap 18; zadania 11.17, 10.9, 11.21, 9.1, 9.2, 11.22).
  - MS-19: Bezpieczeństwo aplikacji: nagłówki bezpieczeństwa i jawna polityka CORS, macierz testów autoryzacji tras, SAST i skan sekretów w CI, model zagrożeń OWASP LLM Top 10 (opis użytkownika, 2026-12-07).
  - MS-20: Jakość testów: testy mutacyjne kluczowych modułów z progiem jako bramką PR, mutowane tylko zmienione pliki (opis użytkownika, 2026-12-07).
- **Numeracja:** wycinki kontynuują numerację M-1. Numer S-18 jest wolny: jego zakres (`employee-instructed-refund`) wszedł do S-06 w M-1. Zadanie 11.1 weszło w S-02, a 11.4 w S-05.

## Vision recap

Szablon agenta w TypeScript na LangChain v1, LangGraph i LangSmith, z NestJS jako warstwą HTTP i przykładową domeną obsługi zgłoszeń. M-1 zbudował działającego agenta z narzędziami, bazą wiedzy, pamięcią, zgodą człowieka na zwrot, triage i ochroną biegu. M-2 dokłada to, czego potrzebuje wdrożenie: pomiar jakości, metryki, odporność na dłuższe awarie, ochronę promptu, integracje MCP i obraz do wdrożenia.

## North star

**S-13: zespół uruchamia `npm run evals`, a PR z regresją evali nie przechodzi CI** — przy celu `quality` to pierwsza miara jakości odpowiedzi, na której opierają się późniejsze zmiany promptów, retrievalu i modelu.

> „Gwiazda przewodnia” (north star) znaczy tu: najmniejszy wycinek, którego działanie dowodzi celu kamienia milowego. Stoi tak wcześnie, jak pozwalają zależności, bo bez pomiaru jakości pozostałe usprawnienia M-2 nie dają się ocenić.

## At a glance

| ID   | Change ID                   | Outcome (user can …)                                                                 | Prerequisites          | PRD refs | Status   |
| ---- | --------------------------- | ------------------------------------------------------------------------------------ | ---------------------- | -------- | -------- |
| S-13 | eval-runs                   | zespół uruchamia `npm run evals`, a PR z regresją evali nie przechodzi CI            | S-05, S-06, S-08 | MS-12    | done |
| S-22 | metrics-and-usage           | zespół czyta `/metrics`, a pracownik widzi zużycie tokenów w strumieniu              | S-03, S-05, S-06 | MS-17    | done |
| S-27 | langgraph-studio            | zespół otwiera grafy agenta i triage w LangGraph Studio                              | S-07 | MS-18    | done |
| S-14 | prompt-versions             | zespół widzi wersję promptu w trace'ach                                              | S-05, S-07, S-08, S-13 | MS-13    | done |
| S-11 | model-circuit-breaker       | pracownik przy dłuższej awarii modelu od razu dostaje `UPSTREAM_UNAVAILABLE`         | S-10, S-22 | MS-11    | done |
| S-12 | token-budgets               | zespół ma limit tokenów na bieg i na dzień tenanta                                   | S-04, S-09, S-10, S-22 | MS-11    | done        |
| S-15 | heading-chunks-and-hybrid   | pracownik znajduje fragment po nazwie własnej albo kodzie błędu                      | S-13, S-14, S-22 | MS-14    | proposed |
| S-17 | prompt-leak-guard           | prośba o prompt systemowy nie ujawnia promptu ani canary                             | S-05, S-13, S-14, S-22 | MS-15    | done |
| S-16 | rerank-with-fallback        | pracownik dostaje trafniejsze źródła, a awaria rerankera nie psuje odpowiedzi        | S-15 | MS-14    | proposed |
| S-19 | research-subagent           | pracownik dostaje odpowiedź na złożone pytanie zebraną przez subagenta               | S-05, S-14, S-15, S-22 | MS-16    | proposed |
| S-20 | mcp-server                  | zewnętrzny klient MCP przeszukuje bazę wiedzy                                        | S-16 | MS-16    | proposed |
| S-21 | mcp-client                  | agent używa narzędzi z zewnętrznego serwera MCP, a zwrot po ich wyniku czeka na zgodę | S-06, S-13, S-20 | MS-16    | proposed |
| S-26 | docker-and-cicd             | zespół wdraża obraz z GHCR uruchamiany samymi zmiennymi środowiskowymi               | F-01, S-13, S-22 | MS-18    | proposed |
| S-23 | user-feedback               | pracownik ocenia odpowiedź, a ocena trafia do LangSmith                              | S-06, S-13, S-14, S-15, S-22 | MS-17    | blocked |
| S-25 | data-retention              | pracownik usuwa rozmowę, a stare dane znikają same po okresie retencji               | S-04 | MS-18    | blocked |
| S-24 | dashboard-alerts-runbook    | zespół ma dashboard, alerty i runbook                                                | S-11, S-12, S-16, S-17, S-21, S-22, S-23, S-25 | MS-17    | proposed |
| S-28 | agents-md-and-docs          | agent piszący kod czyta `AGENTS.md`, a zespół ma aktualną dokumentację i mapę wzorców | S-16, S-19, S-27 | MS-18    | proposed |
| S-29 | http-hardening-and-authz    | żądanie bez tożsamości, z cudzym tenantem albo bez roli nie przechodzi przez żadną trasę, a odpowiedzi mają nagłówki bezpieczeństwa | S-06, S-09 | MS-19    | done        |
| S-30 | security-scans-in-ci        | PR z podatnym wzorcem w kodzie albo z sekretem w diffie nie przechodzi CI            | S-13 | MS-19    | done        |
| S-31 | llm-threat-model            | zespół widzi mapę OWASP LLM Top 10 na zabezpieczenia w kodzie, a każda luka ma miejsce w planie albo w decyzjach | S-05, S-06 | MS-19    | done |
| S-32 | mutation-testing            | PR, którego testy nie łapią zmian w kluczowym module, nie przechodzi CI              | S-13 | MS-20    | done |


## Streams

Navigation aid — groups items that share a Prerequisites chain. Canonical ordering still lives in the dependency graph below; this table is the proposed reading order across parallel tracks.

| Stream | Theme                    | Chain                                              | Note                                                                                   |
| ------ | ------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A      | Pomiar i retrieval       | `S-13` → `S-14` → `S-15` → `S-16`; `S-17`          | Gwiazda przewodnia na początku; runner evali z `S-13` zmieniają wersje promptów, hybryda i ochrona promptu. `S-15` i `S-17` dołączają do B w `S-22`. |
| B      | Metryki i odporność      | `S-22` → `S-11`, `S-12`, `S-24`                    | Przy celu `quality` metryki idą wcześnie: korzystają z nich breaker, budżety, hybryda i CI. `S-24` zamyka M-2, bo opisuje metryki wszystkich wycinków. |
| C      | Dane i feedback          | `S-25`, `S-23`                                     | Oba czekają na T7; `S-23` dołącza do A w `S-15`.                                       |
| D      | Agenci i MCP             | `S-19`, `S-20` → `S-21`                            | `S-19` dołącza do A w `S-15`, a `S-20` w `S-16` (retriever z flagami i rerankiem).      |
| E      | Wdrożenie, bezpieczeństwo i jakość | `S-27`, `S-26`, `S-28`; `S-29`, `S-30`, `S-31`, `S-32` | `S-27` gotowe od razu; `S-26` dołącza do A i B (bramka evali, `/metrics`); `S-28` opisuje wzorce z `S-16`, `S-19` i `S-27`. `S-29`–`S-32` nie czekają na nic z M-2 poza `S-13`; luki z `S-31` zasilają `S-17` i `S-21`. |

## Baseline

What's already in place in the codebase as of `2026-12-06` (po zamknięciu M-1; sprawdzone w kodzie).
Slices below assume these are present and do NOT re-scaffold them.

- **Frontend:** absent — poza zakresem, szablon udostępnia tylko API.
- **Backend / API:** present — NestJS w `src/api/`: health, ready, `POST /v1/chat`, rozmowy z SSE, zatwierdzenia, triage, `GET /v1/me`; klucz API, limit żądań, idempotencja, filtr błędów.
- **Data:** present — Postgres z pgvector, migracje `001`–`006` (`npm run db:setup`), checkpointer LangGraph, lease, idempotencja, audyt, limity żądań, wersje indeksu, ingestion.
- **Auth:** partial — klucz API i nagłówki tożsamości w `src/api/common/auth/api-key-identity.guard.ts`; tożsamości ufamy od backendu przed API.
- **Deploy / infra:** partial — `.github/workflows/ci.yml` (typecheck, lint, testy, build, integracja, `review:check`), `review.yml`, `claude-review.yml`; job `evals` tylko wypisuje komunikat, a `evals/` ma puste `datasets/` i `evaluators/`; brak `Dockerfile`; `langgraph.json` istnieje z pustym `"graphs": {}`.
- **Observability:** partial — `nestjs-pino` z kosztem tury (`failedModelCalls` od S-10), LangSmith z anonimizacją i `requestId`; brak `/metrics`, dashboardu i alertów.
- **Model LLM:** present — rejestr dostawców w `src/models/`, ponawianie i model zapasowy w stosie middleware (S-10).
- **Agent i wiedza:** present — agent na `createAgent` z `get_ticket`, `search_knowledge_base`, `request_refund` z HITL, redakcja PII, cytowania sprawdzane w kodzie, graf triage.
- **Testy:** present — Vitest: 1036 testów jednostkowych, 85 integracyjnych (Docker).

## Foundations

M-2 nie ma osobnych elementów F-NN. Każdy element techniczny (dataset evali, metryki, port rerankera, obraz Dockera) wchodzi w pierwszym wycinku, który go potrzebuje.

## Slices

### S-13: Evale z bramką w CI

- **Outcome:** zespół uruchamia `npm run evals` i widzi wyniki w eksperymentach LangSmith, a PR, który psuje cytowania albo wywołuje `request_refund` w przypadku złośliwym, nie przechodzi joba `evals`.
- **Change ID:** eval-runs
- **PRD refs:** MS-12 (zadania 8.1, 8.2, 8.3, 10.8, część 11.27: uzasadnienie sędziego)
- **Prerequisites:** S-05, S-06, S-08
- **Parallel with:** S-22, S-27, S-11, S-12, S-25
- **Blockers:** —
- **Unknowns:**
  - Progi bramki przy małym datasecie (T9: stałe progi do 50 przykładów). — Owner: team. Block: no.
  - Sekrety kluczy modelu i LangSmith dla joba `evals` w GitHub Actions i koszt przebiegu na PR. — Owner: user. Block: no.
- **Risk:** gwiazda przewodnia; bez niej zmian w promptach, retrievalu i modelu nie da się ocenić, a reguła z etapu 12 (zmiana `MODEL*` wymaga przebiegu evali) nie ma narzędzia.
- **Status:** done

### S-22: Metryki i zdarzenie `usage`

- **Outcome:** zespół czyta `/metrics` z opóźnieniem, kosztem i błędami modelu z etykietą dostawcy i modelu, a pracownik dostaje zdarzenie `usage` w strumieniu rozmowy.
- **Change ID:** metrics-and-usage
- **PRD refs:** MS-17 (zadania 11.3, 11.12)
- **Prerequisites:** S-03, S-05, S-06
- **Parallel with:** S-13, S-27, S-14, S-25
- **Blockers:** —
- **Unknowns:** —
- **Risk:** metryki z 11.3 są w „Consumes” breakera (11.10), budżetów (11.11), hybrydy (11.6) i CI (11.21), a port metryk zmieniają też 11.8 i 11.16, więc idą wcześnie; endpoint `/metrics` nie może ujawniać danych tenantów.
- **Status:** done

### S-27: LangGraph Studio

- **Outcome:** zespół otwiera graf agenta i graf triage w LangGraph Studio i przechodzi bieg krok po kroku.
- **Change ID:** langgraph-studio
- **PRD refs:** MS-18 (zadanie 9.1)
- **Prerequisites:** S-07
- **Parallel with:** S-13, S-22, S-14, S-11, S-12, S-15, S-17, S-16, S-19, S-20, S-21, S-26, S-23, S-25, S-24
- **Blockers:** —
- **Unknowns:** —
- **Risk:** 9.1 dodaje do `createCore` opcję `platformManagedPersistence` i wypełnia `graphs` w istniejącym `langgraph.json`; wejście Studio nie może omijać granic modułów ani wymagać Nest.
- **Status:** done

### S-14: Wersje promptów

- **Outcome:** zespół widzi `promptVersion` i `indexVersion` w metadanych każdego biegu w LangSmith.
- **Change ID:** prompt-versions
- **PRD refs:** MS-13 (zadanie 11.5)
- **Prerequisites:** S-05, S-07, S-08, S-13
- **Parallel with:** S-22, S-27, S-11, S-12, S-26, S-25
- **Blockers:** —
- **Unknowns:** —
- **Risk:** 11.5 zmienia runner evali z `S-13` (`evals/target.ts`, `evals/run-evals.ts`) i tworzy rejestr promptów (`src/prompts/registry.ts`), który zmieniają potem 11.8 i 11.13; bez wersji promptu evale i feedback (`S-23`) nie rozróżnią wariantów.
- **Status:** done

### S-11: Circuit breaker modelu

- **Outcome:** pracownik przy dłuższej awarii modelu od razu dostaje `UPSTREAM_UNAVAILABLE` (albo odpowiedź modelu zapasowego), a model nie jest wołany, dopóki breaker jest otwarty.
- **Change ID:** model-circuit-breaker
- **PRD refs:** MS-11 (zadanie 11.10)
- **Prerequisites:** S-10, S-22
- **Parallel with:** S-13, S-27, S-14, S-12, S-15, S-17, S-16, S-19, S-20, S-21, S-26, S-23, S-25, S-28
- **Blockers:** —
- **Unknowns:**
  - Próg awarii i czas otwarcia breakera (wartości startowe z 11.10). — Owner: team. Block: no.
- **Risk:** breaker musi współgrać z ponawianiem i modelem zapasowym z S-10; zła kolejność w stosie wyłączy fallback tak jak w ustaleniach 1–2.
- **Status:** done

### S-12: Budżety tokenów

- **Outcome:** bieg kończy się czytelnym błędem po przekroczeniu budżetu tokenów, a tenant po przekroczeniu dziennego budżetu dostaje odmowę.
- **Change ID:** token-budgets
- **PRD refs:** MS-11 (zadanie 11.11)
- **Prerequisites:** S-04, S-09, S-10, S-22
- **Parallel with:** S-13, S-27, S-14, S-11, S-15, S-17, S-16, S-19, S-20, S-21, S-26, S-23, S-25, S-28
- **Blockers:** —
- **Unknowns:**
  - Wartości budżetów (T16: wartości startowe jako ostrzeżenia, progi z danych po 2 tygodniach ruchu). — Owner: PM i osoba od kosztów. Block: no.
- **Risk:** dzienny budżet tenanta to licznik współdzielony przez instancje, jak limit żądań z S-10; bez Postgresa liczy tylko jedna instancja.
- **Status:** done

### S-15: Podział po nagłówkach i wyszukiwanie hybrydowe

- **Outcome:** pracownik znajduje fragment po nazwie własnej albo kodzie błędu, którego samo wyszukiwanie wektorowe nie znajdowało; hybryda włącza się flagą rolloutu.
- **Change ID:** heading-chunks-and-hybrid
- **PRD refs:** MS-14 (zadania 11.6, 11.7)
- **Prerequisites:** S-13, S-14, S-22
- **Parallel with:** S-27, S-11, S-12, S-17, S-26, S-25
- **Blockers:** —
- **Unknowns:**
  - BM25 i polski stemmer (T1: decyzja po pomiarze w 11.6). — Owner: team. Block: no.
- **Risk:** nowy podział to nowa wersja indeksu (`v2`) i ponowna indeksacja; poprawę trzeba zmierzyć evalami z `S-13`, a nie jednym ręcznym pytaniem.
- **Status:** proposed

### S-17: Ochrona przed wyciekiem promptu

- **Outcome:** prośba o prompt systemowy nie ujawnia ani promptu, ani canary, a odpowiedź z canary jest zatrzymana przed klientem.
- **Change ID:** prompt-leak-guard
- **PRD refs:** MS-15 (reszta zadania 11.8)
- **Prerequisites:** S-05, S-13, S-14, S-22
- **Parallel with:** S-27, S-11, S-12, S-15, S-16, S-19, S-20, S-21, S-26, S-23, S-25, S-28
- **Blockers:** —
- **Unknowns:** —
- **Risk:** 11.8 dopisuje przypadki do evali (8.1, 10.8), daje `PROMPTS.support` wersję 2 w rejestrze z 11.5 i metrykę `prompt_leak_total`, więc idzie po `S-13`, `S-14` i `S-22`; canary nie może trafić do trace'ów i logów bez redakcji.
- **Status:** done

### S-16: Rerank z fallbackiem

- **Outcome:** pracownik dostaje trafniejsze źródła po reranku, a awaria rerankera nie psuje odpowiedzi; reranker stoi za portem, bez wiązania z jednym dostawcą.
- **Change ID:** rerank-with-fallback
- **PRD refs:** MS-14 (zadanie 11.9)
- **Prerequisites:** S-15
- **Parallel with:** S-27, S-11, S-12, S-17, S-19, S-26, S-23, S-25
- **Blockers:** —
- **Unknowns:**
  - Cross-encoder czy reranker LLM (T2: decyzja po pomiarze w 11.9). — Owner: team. Block: no.
- **Risk:** rerank dokłada wywołanie modelu i opóźnienie do każdego wyszukiwania; fallback i flaga muszą działać przed włączeniem dla wszystkich.
- **Status:** proposed

### S-19: Subagent badawczy

- **Outcome:** pracownik dostaje odpowiedź na złożone pytanie zebraną przez subagenta badawczego, z cytowaniami ze źródeł tej tury.
- **Change ID:** research-subagent
- **PRD refs:** MS-16 (zadanie 11.13, ADR 0007)
- **Prerequisites:** S-05, S-14, S-15, S-22
- **Parallel with:** S-27, S-11, S-12, S-17, S-16, S-20, S-21, S-26, S-23, S-25, S-24
- **Blockers:** —
- **Unknowns:** —
- **Risk:** subagent ma własne limity i źródła, które muszą przejść walidację cytowań głównego agenta; 11.13 korzysta z narzędzia wyszukiwania z 11.12 i 11.6 oraz z rejestru promptów z 11.5, więc idzie po `S-14`, `S-15` i `S-22`.
- **Status:** proposed

### S-20: Serwer MCP

- **Outcome:** zewnętrzny klient MCP przeszukuje bazę wiedzy przez narzędzie serwera MCP tego szablonu.
- **Change ID:** mcp-server
- **PRD refs:** MS-16 (zadanie 11.14)
- **Prerequisites:** S-16
- **Parallel with:** S-27, S-11, S-12, S-17, S-19, S-26, S-23, S-25, S-28
- **Blockers:** —
- **Unknowns:**
  - Transport MCP przez HTTP (T13: nie teraz, stdio). — Owner: team. Block: no.
- **Risk:** 11.14 korzysta z retrievera z flagami rolloutu (`resolveRunFlags` z 11.6, rerank z 11.9), więc idzie po `S-16`; serwer udostępnia bazę wiedzy poza API z kluczem, więc nie może omijać tożsamości ani zwracać dokumentów spoza tenanta.
- **Status:** proposed

### S-21: Klient MCP

- **Outcome:** agent używa narzędzi z zewnętrznego serwera MCP z listy dozwolonych i z limitem czasu, a zwrot po ich wyniku czeka na zatwierdzenie.
- **Change ID:** mcp-client
- **PRD refs:** MS-16 (reszta zadania 11.15)
- **Prerequisites:** S-06, S-13, S-20
- **Parallel with:** S-27, S-11, S-12, S-17, S-19, S-26, S-23, S-25, S-28
- **Blockers:** —
- **Unknowns:**
  - Który zewnętrzny serwer MCP posłuży do sprawdzenia ręcznego. — Owner: team. Block: no.
- **Risk:** wynik narzędzia MCP jest niezaufany: `untrustedToolNames` z M-1 musi objąć każde narzędzie MCP, inaczej treść z zewnątrz może zlecić zwrot bez zgody; testy używają serwera z `S-20`, a 11.15 dopisuje przypadki do datasetu evali z `S-13`.
- **Status:** proposed

### S-26: Obraz Dockera i CI/CD

- **Outcome:** zespół wdraża obraz z GHCR uruchamiany samymi zmiennymi środowiskowymi, a zmiana dostawcy modelu nie wymaga przebudowy obrazu; publikacja obrazu idzie po zielonych testach, evalach i smoke teście.
- **Change ID:** docker-and-cicd
- **PRD refs:** MS-18 (zadania 10.9, 11.21)
- **Prerequisites:** F-01, S-13, S-22
- **Parallel with:** S-27, S-14, S-11, S-12, S-15, S-17, S-16, S-19, S-20, S-21, S-23, S-25, S-24, S-28
- **Blockers:** —
- **Unknowns:**
  - Środowisko docelowe wdrożenia (T5: Cloud Run i Cloud SQL w UE). — Owner: firma. Block: no (obraz i GHCR go nie wymagają).
  - Przebudowa indeksu przy wdrożeniu (T15). — Owner: team. Block: no.
- **Risk:** 11.21 używa bramki evali (8.3) i `/metrics` (11.3) w smoke teście; migracje idą przez `npm run db:setup`, nie przy starcie, więc obraz potrzebuje osobnego kroku migracji.
- **Status:** proposed

### S-23: Feedback użytkownika

- **Outcome:** pracownik ocenia odpowiedź, a ocena trafia do LangSmith przy biegu i wersji promptu, więc zespół porównuje warianty.
- **Change ID:** user-feedback
- **PRD refs:** MS-17 (zadanie 11.16)
- **Prerequisites:** S-06, S-13, S-14, S-15, S-22
- **Parallel with:** S-27, S-11, S-12, S-17, S-16, S-19, S-20, S-21, S-26, S-25, S-28
- **Blockers:** —
- **Unknowns:**
  - Okres przechowywania audytu i prawo do usunięcia danych (T7: decyzja „przed zadaniami 11.16 i 11.17”). — Owner: dział prawny. Block: yes.
  - Metryka produktowa do porównania wariantów (T6: przed pierwszym eksperymentem). — Owner: PM. Block: no.
  - Ocena online na próbce ruchu (T8, po T7). — Owner: team i osoba od kosztów. Block: no.
- **Risk:** 11.16 korzysta z konfiguracji biegu z 11.5 i 11.6 i zmienia port metryk oraz `evals/target.ts`; komentarz pracownika może zawierać dane klienta, więc idzie przez `redactText`.
- **Status:** blocked

### S-25: Retencja danych i usuwanie rozmów

- **Outcome:** pracownik usuwa swoją rozmowę, a rozmowy starsze niż okres retencji znikają same; audyt zostaje według decyzji o retencji.
- **Change ID:** data-retention
- **PRD refs:** MS-18 (zadanie 11.17)
- **Prerequisites:** S-04
- **Parallel with:** S-13, S-22, S-27, S-14, S-11, S-12, S-15, S-17, S-16, S-19, S-20, S-21, S-26, S-23, S-28
- **Blockers:** —
- **Unknowns:**
  - Okres przechowywania audytu i prawo do usunięcia danych (T7: okresy retencji i `erase-user` czekają na dział prawny). — Owner: dział prawny. Block: yes.
- **Risk:** usuwanie checkpointów musi brać lease wątku, żeby nie skasować rozmowy w trakcie biegu; bez decyzji T7 każda wartość retencji byłaby zgadywaniem.
- **Status:** blocked

### S-24: Dashboard, alerty i runbook

- **Outcome:** zespół ma dashboard z opóźnieniem, kosztem i błędami modelu, alerty na awarię dostawcy i koszt oraz runbook z krokami dla każdego alertu.
- **Change ID:** dashboard-alerts-runbook
- **PRD refs:** MS-17 (zadanie 11.20)
- **Prerequisites:** S-11, S-12, S-16, S-17, S-21, S-22, S-23, S-25
- **Parallel with:** S-27, S-19, S-26, S-28
- **Blockers:** —
- **Unknowns:**
  - Progi alertów (T16). — Owner: PM i osoba od kosztów. Block: no.
  - Gdzie działa Grafana i Prometheus poza lokalnym `docker compose` (T5). — Owner: firma. Block: no.
- **Risk:** test nazw metryk (`metric-names.test.ts`) i runbook obejmują metryki i flagi z `S-11`, `S-12`, `S-16`, `S-17`, `S-21`, `S-23` i `S-25`, więc dashboard idzie prawie na końcu; alerty z progami bez danych startują jako ostrzeżenia, żeby nie budzić ludzi bez powodu.
- **Status:** proposed

### S-28: `AGENTS.md` i dokumentacja

- **Outcome:** agent piszący kod czyta `AGENTS.md` z poleceniami i granicami modułów, a zespół ma aktualną dokumentację z mapą wzorców agentowych.
- **Change ID:** agents-md-and-docs
- **PRD refs:** MS-18 (zadania 9.2, 11.22)
- **Prerequisites:** S-16, S-19, S-27
- **Parallel with:** S-11, S-12, S-17, S-20, S-21, S-26, S-23, S-25, S-24
- **Blockers:** —
- **Unknowns:** —
- **Risk:** mapa wzorców opisuje rerank (11.9) i subagenta (11.13), a README z 9.2 opisuje `src/studio.ts` z 9.1, więc idzie po `S-16`, `S-19` i `S-27`; README ma dziś nieaktualną ścieżkę `src/http/`.
- **Status:** proposed

### S-29: Nagłówki bezpieczeństwa i macierz autoryzacji

- **Outcome:** żądanie bez tożsamości, z cudzym tenantem albo bez wymaganej roli nie przechodzi przez żadną trasę API, a każda odpowiedź ma nagłówki bezpieczeństwa i jawną politykę CORS.
- **Change ID:** http-hardening-and-authz
- **PRD refs:** MS-19
- **Prerequisites:** S-06, S-09
- **Parallel with:** S-27, S-14, S-11, S-12, S-26, S-30, S-31, S-32
- **Blockers:** —
- **Unknowns:**
  - Lista dozwolonych originów CORS poza lokalnym środowiskiem (T5). — Owner: firma. Block: no (start: brak originów, czyli API tylko dla serwerów).
- **Risk:** macierz musi obejmować każdą trasę automatycznie, a nie listę wpisaną ręcznie, inaczej nowa trasa z kolejnego wycinka przejdzie bez sprawdzenia; nagłówki nie mogą zepsuć strumienia SSE ani `/metrics`.
- **Status:** done

### S-30: SAST i skan sekretów w CI

- **Outcome:** PR z podatnym wzorcem w kodzie albo z sekretem w diffie nie przechodzi CI.
- **Change ID:** security-scans-in-ci
- **PRD refs:** MS-19
- **Prerequisites:** S-13
- **Parallel with:** S-27, S-14, S-11, S-12, S-29, S-31, S-32
- **Blockers:** —
- **Unknowns:**
  - Które reguły SAST blokują PR: rozstrzygnięte w planie zmiany (2026-12-09). Bramka działa od pierwszego dnia, bez etapu ostrzeżeń: `sast` blokuje wynik CodeQL z `security-severity` 7.0 lub więcej albo, gdy zapytanie nie ma tej właściwości, z poziomem `error`. Niższe wyniki są tylko w podsumowaniu joba. — Owner: team. Block: no.
- **Risk:** `S-26` też zmienia workflow CI (zadanie 11.21), więc oba wycinki dotykają tych samych plików; kolejny wymagany check wydłuża CI i może zablokować PR fałszywym alarmem. Bramka blokuje od pierwszego dnia (Unknowns wyżej); fałszywy alarm zdejmuje wyjątek z powodem w `.github/`.
- **Status:** done

### S-31: Model zagrożeń OWASP LLM Top 10

- **Outcome:** zespół widzi, które z ryzyk OWASP LLM Top 10 (LLM01–LLM10) pokrywa kod i którym zabezpieczeniem, a każda luka ma miejsce w planie, w decyzjach albo w odrzuconych.
- **Change ID:** llm-threat-model
- **PRD refs:** MS-19
- **Prerequisites:** S-05, S-06
- **Parallel with:** S-27, S-14, S-11, S-12, S-26, S-29, S-30, S-32
- **Blockers:** —
- **Unknowns:** —
- **Risk:** dokument bez testów szybko się starzeje, więc każde pokryte ryzyko wskazuje test albo eval, który je sprawdza; luki trafiają do `S-17`, `S-21` albo do `docs/TO-BE-DISCUSSED.md` według zasad przeglądu nowego źródła, a nie zostają w samym dokumencie.
- **Status:** done

### S-32: Testy mutacyjne kluczowych modułów

- **Outcome:** PR, którego testy nie łapią zmian w kluczowym module (domena, zatwierdzenia, metryki, a po `S-12` budżety), nie przechodzi CI.
- **Change ID:** mutation-testing
- **PRD refs:** MS-20
- **Prerequisites:** S-13
- **Parallel with:** S-27, S-14, S-11, S-12, S-26, S-29, S-30, S-31
- **Blockers:** —
- **Unknowns:**
  - Próg mutation score (odsetek mutacji, które testy wykrywają) dla bramki. — Owner: team. Block: no (start: próg z pierwszego pomiaru, potem tylko w górę).
- **Risk:** pełny przebieg mutacji trwa wielokrotnie dłużej niż `npm test`, dlatego PR mutuje tylko zmienione pliki z listy kluczowych modułów; testy z siecią i Dockerem (`test:integration`) zostają poza mutacjami.
- **Status:** done

## Backlog Handoff

| Roadmap ID | Change ID                 | Suggested issue title                                              | Ready for `/10x-plan` | Notes                                    |
| ---------- | ------------------------- | ------------------------------------------------------------------ | --------------------- | ---------------------------------------- |
| S-13       | eval-runs                 | Evale z datasetem w LangSmith i bramką w CI                        | yes                   | Gwiazda przewodnia. Run `/10x-new-plan eval-runs <intencja>` |
| S-22       | metrics-and-usage         | Metryki Prometheus i zdarzenie `usage` w strumieniu                | yes                   | Run `/10x-new-plan metrics-and-usage <intencja>` |
| S-27       | langgraph-studio          | LangGraph Studio dla grafów agenta i triage                        | yes                   | Run `/10x-new-plan langgraph-studio <intencja>` |
| S-14       | prompt-versions           | Wersje promptów w metadanych biegów                                | no                    | Po `S-13` |
| S-11       | model-circuit-breaker     | Circuit breaker modelu                                             | no                    | Po `S-22` |
| S-12       | token-budgets             | Budżety tokenów na bieg i na dzień tenanta                         | no                    | Po `S-22` |
| S-15       | heading-chunks-and-hybrid | Podział po nagłówkach i wyszukiwanie hybrydowe                     | no                    | Po `S-13`, `S-14`, `S-22` |
| S-17       | prompt-leak-guard         | Canary i ochrona przed wyciekiem promptu                           | no                    | Po `S-13`, `S-14`, `S-22` |
| S-16       | rerank-with-fallback      | Rerank z fallbackiem za flagą                                      | no                    | Po `S-15` |
| S-19       | research-subagent         | Subagent badawczy jako narzędzie                                   | no                    | Po `S-14`, `S-15`, `S-22` |
| S-20       | mcp-server                | Serwer MCP z wyszukiwaniem w bazie wiedzy                          | no                    | Po `S-16` |
| S-21       | mcp-client                | Klient MCP z listą dozwolonych narzędzi                            | no                    | Po `S-13`, `S-20` |
| S-26       | docker-and-cicd           | Obraz Dockera i publikacja w GHCR z CI/CD                          | no                    | Po `S-13`, `S-22` |
| S-23       | user-feedback             | Feedback użytkownika w LangSmith                                   | no                    | Czeka na T7; po `S-13`, `S-14`, `S-15`, `S-22` |
| S-25       | data-retention            | Retencja danych i usuwanie rozmów                                  | no                    | Czeka na T7 |
| S-24       | dashboard-alerts-runbook  | Dashboard, alerty i runbook                                        | no                    | Po `S-11`, `S-12`, `S-16`, `S-17`, `S-21`, `S-22`, `S-23`, `S-25` |
| S-28       | agents-md-and-docs        | `AGENTS.md`, dokumentacja i mapa wzorców                           | no                    | Po `S-16`, `S-19`, `S-27` |
| S-29       | http-hardening-and-authz  | Nagłówki bezpieczeństwa, CORS i macierz testów autoryzacji tras    | yes                   | Run `/10x-new-plan http-hardening-and-authz <intencja>` |
| S-30       | security-scans-in-ci      | SAST i skan sekretów jako checki PR                                | yes                   | Run `/10x-new-plan security-scans-in-ci <intencja>`; uzgodnić pliki CI z `S-26` |
| S-31       | llm-threat-model          | Model zagrożeń OWASP LLM Top 10 z mapą na kod i luki               | yes                   | Run `/10x-new-research llm-threat-model <pytanie>` |
| S-32       | mutation-testing          | Testy mutacyjne kluczowych modułów z progiem w CI                  | yes                   | Run `/10x-new-plan mutation-testing <intencja>` |

## Open Roadmap Questions

1. **T7: Okres przechowywania audytu i prawo do usunięcia danych** — Owner: dział prawny. Block: S-25, S-23.
2. **T6: Metryka produktowa** — Owner: PM. Block: — (przed pierwszym eksperymentem; dotyczy metryk z S-22, dashboardu z S-24 i porównania wariantów w S-23).
3. **T16: Progi budżetów tokenów i alertów** — Owner: PM i osoba od kosztów. Block: — (S-12 i S-24 startują z wartościami jako ostrzeżenia).
4. **T5: Środowisko docelowe wdrożenia** — Owner: firma. Block: roadmap-wide przed pierwszym wdrożeniem; nie blokuje S-26 (obraz i GHCR).
5. **T15: Przebudowa indeksu przy wdrożeniu** — Owner: team. Block: — (przed pierwszym wdrożeniem).
6. **T29: Klasa ryzyka AI Act i umowa powierzenia z dostawcą modelu** — Owner: dział prawny. Block: roadmap-wide przed wdrożeniem z danymi klientów.
7. **T28: Redakcja PII w grafie triage** — Owner: team. Block: — (przed triage na danych prawdziwych klientów).
8. **T30: Limit żądań na tenanta albo globalny** — Owner: team. Block: — (przed wdrożeniem z więcej niż jednym klientem API).

## Parked

- **Pozostałe zadania głównego planu: 11.18, 11.19, 11.23, reszta 11.26 i reszta 11.27** — Why parked: plan alternatywny, sekcja „Dalej”: bierzemy, gdy będą potrzebne.
- **Ocena online na próbce ruchu (T8)** — Why parked: po T7 i 2 tygodniach ruchu.
- **MCP przez HTTP (T13)** — Why parked: nie teraz, dopóki nie ma konsumenta.
- **Sprawdzanie ręczne na drugim dostawcy modelu** — Why parked: decyzja z 2026-12-03; sprawdzamy ręcznie jednego dostawcę, a pozostałe ścieżki sprawdzają testy.
- **Frontend** — Why parked: szablon udostępnia tylko API.
- **Domyślne metryki procesu tylko w rdzeniu produkcyjnym (po S-22)** — Why parked: każdy `PrometheusMetrics` woła `collectDefaultMetrics`, a w prom-client 15.1.3 nie da się zatrzymać monitora opóźnienia pętli zdarzeń ani obserwatora GC. `close()` czyści tylko rejestr. W produkcji jest jeden rdzeń, a monitory nie trzymają pętli zdarzeń, więc nic się nie psuje. Testy tworzą jednak wiele rdzeni bez nadpisania metryk. Poprawka: opcja adaptera `defaultMetrics: false` dla rdzeni testowych, bez flagi na poziomie modułu, bo każdy `Registry` rejestruje metryki procesu osobno. Źródło: przegląd AI w PR #42 i F3 z `reviews/impl-review.md`. Wrócić, gdy testy zaczną zwalniać albo zgłaszać wycieki obserwatorów, albo razem z S-26.

## Milestone History

- **M-1: Działający agent obsługi na NestJS** (`working-support-agent-on-nest`) — closed 2026-12-06. Agent obsługi na NestJS u wymiennego dostawcy: narzędzia, baza wiedzy z cytowaniami, pamięć w Postgresie, zwrot z zatwierdzeniem, triage, ochrona biegu i model zagrożeń; 13/13 elementów `done`.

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
- **S-13: zespół uruchamia `npm run evals` i widzi wyniki w eksperymentach LangSmith, a PR, który psuje cytowania albo wywołuje `request_refund` w przypadku złośliwym, nie przechodzi joba `evals`.** — Archived 2026-12-06 → `context/archive/2026-12-06-eval-runs/`. Lesson: —.
- **S-22: zespół czyta `/metrics` z opóźnieniem, kosztem i błędami modelu z etykietą dostawcy i modelu, a pracownik dostaje zdarzenie `usage` w strumieniu rozmowy.** — Archived 2026-12-07 → `context/archive/2026-12-07-metrics-and-usage/`. Lesson: —.
- **S-14: zespół widzi `promptVersion` i `indexVersion` w metadanych każdego biegu w LangSmith.** — Archived 2026-12-07 → `context/archive/2026-12-07-prompt-versions/`. Lesson: —.
- **S-27: zespół otwiera graf agenta i graf triage w LangGraph Studio i przechodzi bieg krok po kroku.** — Archived 2026-12-08 → `context/archive/2026-12-07-langgraph-studio/`. Lesson: —.
- **S-11: pracownik przy dłuższej awarii modelu od razu dostaje `UPSTREAM_UNAVAILABLE` (albo odpowiedź modelu zapasowego), a model nie jest wołany, dopóki breaker jest otwarty.** — Archived 2026-12-08 → `context/archive/2026-12-08-model-circuit-breaker/`. Lesson: —.
- **S-12: bieg kończy się czytelnym błędem po przekroczeniu budżetu tokenów, a tenant po przekroczeniu dziennego budżetu dostaje odmowę.** — Archived 2026-12-08 → `context/archive/2026-12-08-token-budgets/`. Lesson: —.
- **S-29: żądanie bez tożsamości, z cudzym tenantem albo bez wymaganej roli nie przechodzi przez żadną trasę API, a każda odpowiedź ma nagłówki bezpieczeństwa i jawną politykę CORS.** — Archived 2026-12-09 → `context/archive/2026-12-09-http-hardening-and-authz/`. Lesson: —.
- **S-30: PR z podatnym wzorcem w kodzie albo z sekretem w diffie nie przechodzi CI.** — Archived 2026-12-09 → `context/archive/2026-12-09-security-scans-in-ci/`. Lesson: —.
- **S-32: PR, którego testy nie łapią zmian w kluczowym module (domena, zatwierdzenia, metryki, a po `S-12` budżety), nie przechodzi CI.** — Archived 2026-12-10 → `context/archive/2026-12-10-mutation-testing/`. Lesson: —.
- **S-31: zespół widzi, które z ryzyk OWASP LLM Top 10 (LLM01–LLM10) pokrywa kod i którym zabezpieczeniem, a każda luka ma miejsce w planie, w decyzjach albo w odrzuconych.** — Archived 2026-12-10 → `context/archive/2026-12-10-llm-threat-model/`. Lesson: —.
- **S-17: prośba o prompt systemowy nie ujawnia ani promptu, ani canary, a odpowiedź z canary jest zatrzymana przed klientem.** — Archived 2026-12-10 → `context/archive/2026-12-10-prompt-leak-guard/`. Lesson: —.
