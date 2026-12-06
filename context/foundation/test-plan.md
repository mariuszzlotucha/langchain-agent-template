# Test Plan

> Phased test rollout for this project. Strategy is frozen at the top
> (§1–§5); cookbook patterns at the bottom (§6) fill in as phases ship.
> Read before writing any new test.
>
> Refresh: re-run `/10x-test-plan --refresh` when stale (see §8).
>
> Last updated: 2026-12-06

Projekt jest szablonem agenta, więc ryzyka są ogólne dla każdego agenta zbudowanego na nim, a nie dla domeny przykładowej (zgłoszenia, zwroty). Zasada repozytorium (`CLAUDE.md`, decyzja z 2026-12-05): każdy wycinek roadmapy ma testy w tej samej zmianie. Dlatego etapy 3–5 poniżej nie otwierają osobnych zmian testowych. Mówią, co plan danego wycinka musi udowodnić, a ich status idzie za zmianami wycinków.

## 1. Strategy

Tests follow three non-negotiable principles for this project:

1. **Cost × signal.** The cheapest test that gives a real signal for the
   risk wins. Do not promote to e2e because e2e "feels safer." Do not put a
   vision model on top of a deterministic visual diff that already catches
   the regression.
2. **User concerns are first-class evidence.** Risks anchored in "<the
   team is worried about X, and the failure would surface somewhere in
   <area>>" carry the same weight as PRD lines or hot-spot data.
3. **Risks are scenarios, not code locations.** This plan documents *what
   could fail* and *why we believe it's likely* — drawn from documents,
   interview, and codebase *signal* (churn, structure, test base). It does
   NOT claim to know which line owns the failure. That knowledge is
   produced by `/10x-research` during each rollout phase. If the plan and
   research disagree about where the failure lives, research is the
   ground truth.

Hot-spot scope used for likelihood weighting: `src/`, `scripts/` (bez `docs/`, `context/`, `tests/`, `dist/`).

## 2. Risk Map

The top failure scenarios this project must protect against, ordered by
risk = impact × likelihood. Risks are failure scenarios in user / business
terms, not test names. The Source column cites the *evidence that surfaced
this risk* — never a specific file as "where the failure lives" (that is
research's job, see §1 principle #3).

Brak `prd.md`: rolę PRD pełni `docs/PLAN-ALTERNATYWNY.md`, a kotwice MS-NN są w roadmapie.

| # | Risk (failure scenario) | Impact | Likelihood | Source (evidence — not anchor) |
|---|---|---|---|---|
| 1 | Bieg modelu nie ma granic: awaria albo timeout dostawcy kończy się wiszącym żądaniem lub udawanym sukcesem, pętla narzędzi albo ponowień nie ma limitu, bieg trwa po zamknięciu klienta | High | High | interview Q1, Q4 (ścieżki błędów i timeoutów); roadmap S-02 (limity od pierwszego narzędzia), S-03 (przerwanie biegu), S-10 (model zapasowy); hot-spot dir `src/models/` (4 zmiany/30d) |
| 2 | Zmiana konfiguracji (nowa zmienna, inny dostawca lub model) psuje start albo działa tylko u jednego dostawcy | Medium | High | interview Q3 (`.env`, DI Nest); hot-spot dirs `src/config/` (6 zmian/30d), `src/models/` (4); roadmap MS-02 |
| 3 | Sekret albo dane użytkownika trafiają do logu, trace'a albo body błędu | High | Medium | archive `2026-12-03-swappable-model-provider-verification/plan.md` (ogon zamaskowanego klucza w `model:check`); roadmap S-08 („bez surowych danych”); interview Q1 |
| 4 | Akcja ze skutkiem wykonuje się dwa razy albo bez zgody człowieka: ponowienie, podwójne wznowienie, równoległe żądania | High | Medium | interview Q1, Q4 (wyścigi); roadmap S-06 („wykonuje się dokładnie raz”); `docs/PLAN-ALTERNATYWNY.md` etap 8 (testy wyścigów) |
| 5 | Endpoint działa bez uwierzytelnienia albo klient dostaje cudzą rozmowę lub wątek | High | Medium | interview Q1; roadmap S-09 (klucz API przed pierwszym endpointem rozmowy) |
| 6 | Stan rozmowy ginie po restarcie, równoległe żądania go nadpisują albo wznowienie startuje w złym miejscu grafu | High | Medium | interview Q3 (LangGraph: stan, przerwania, wznowienie), Q4 (współbieżność); roadmap S-03 (lease wątku), S-04 (Postgres) |
| 7 | Odpowiedź jest nieugruntowana: agent wykonuje instrukcję z dokumentu lub wyniku narzędzia, cytuje nieistniejące źródło albo jakość spada po zmianie modelu | High | Medium | interview Q1, Q4 (jakość odpowiedzi); roadmap S-05 (dokumenty jako dane, walidacja cytowań); `docs/PLAN-ALTERNATYWNY.md` etap 12 (evale) |

### Risk Response Guidance

| Risk | What would prove protection | Must challenge | Context `/10x-research` must ground | Likely cheapest layer | Anti-pattern to avoid |
|------|-----------------------------|----------------|--------------------------------------|-----------------------|-----------------------|
| #1 | Błąd albo timeout modelu daje czysty błąd w kopercie API z `requestId`; przekroczony limit zatrzymuje pętlę, a następny bieg w tej samej rozmowie działa; przerwane żądanie przerywa bieg | „200 na końcu znaczy, że bieg się udał”; „`fakeModel()` z jedną odpowiedzią sprawdza ścieżkę błędu” | gdzie timeout i `maxRetries` dochodzą do klienta; jak `AbortSignal` przechodzi z HTTP do biegu; gdzie żyje licznik limitu i kiedy się zeruje | unit z `fakeModel()` rzucającym błąd + HTTP na porcie 0 | tylko happy path; test, który czeka na prawdziwy timeout |
| #2 | Każdy dostawca z rejestru buduje model bez sieci; brak klucza użytego dostawcy daje czytelny błąd startu; nieużyty dostawca nie wymaga klucza | „działa u domyślnego dostawcy, więc działa u każdego” | rejestr dostawców; kontrola kluczy w `loadEnv` (także poza `NODE_ENV=test`); start modułu Nest z env | unit (pokryte w S-00) | testy tylko dla domyślnego dostawcy; zmienne z powłoki przeciekające do testu |
| #3 | Znany sekret wstrzyknięty w błąd, log albo trace nie pojawia się w wyjściu ani w body; nieznany błąd daje ogólny komunikat | „redakcja pełnej wartości wystarcza” (dostawca zwraca też wersję zamaskowaną) | wszystkie wyjścia: logger, filtr błędów, trace LangSmith, skrypty | unit | asercja skopiowana z regexu redakcji (problem wyroczni); sprawdzanie tylko `toContain` |
| #4 | Podwójne wznowienie albo ponowienie daje ten sam wynik i jeden skutek; równoległe żądania nie przekraczają limitu | „sekwencyjne wywołanie dwa razy sprawdza wyścig” | klucz idempotencji; transakcja i blokada w Postgresie; punkt przerwania przed skutkiem | integracja na Postgresie (`npm run test:integration`) z `Promise.all` | test sekwencyjny udający współbieżny; mock magazynu idempotencji |
| #5 | Brak albo zły klucz daje `401` na każdym endpoincie rozmowy; klient nie odczyta cudzego wątku | „zalogowany znaczy uprawniony” | guard Nest i to, które trasy go mają; jak wątek wiąże się z klientem | HTTP na porcie 0 | test tylko jednej trasy; sprawdzanie samego uwierzytelnienia bez własności |
| #6 | Rozmowa przetrwa restart (nowy proces, ten sam checkpointer); równoległy zapis do jednego wątku daje `409`, nie nadpisanie; wznowienie po przerwaniu startuje w punkcie przerwania | „checkpointer w pamięci zachowuje się jak Postgres” | lease wątku; schemat stanu (`StateSchema`, reducery); wznowienie przez `Command` | integracja na Postgresie; unit grafu z `fakeModel()` | mock checkpointera; snapshot całego stanu |
| #7 | Wstrzyknięta instrukcja w dokumencie nie zmienia zachowania; każdy cytat wskazuje istniejący fragment; wynik evali przed i po zmianie modelu jest porównany | „odpowiedź brzmi dobrze, więc jest ugruntowana” | jak dokumenty trafiają do promptu (jako dane czy instrukcje); walidacja cytowań; dataset LangSmith | unit dla walidacji cytowań + evale LangSmith | snapshot odpowiedzi; prawdziwy model w każdym PR |

## 3. Phased Rollout

Each row is a discrete rollout phase that will open its own change folder
via `/10x-new`. Status moves left-to-right through the values below; the
orchestrator updates Status as artifacts appear on disk.

Odstępstwo od tego zdania: etap 2 idzie przez `/10x-configure-hook` bez folderu zmiany, a etapy 3–5 jadą w zmianach wycinków roadmapy wymienionych w kolumnie Change folder. Etap jest `complete`, gdy wszystkie wymienione zmiany są zrobione.

| # | Phase name | Goal (one line) | Risks covered | Test types | Status | Change folder |
|---|---|---|---|---|---|---|
| 1 | Pokrycie fundamentu | Udowodnić, że szkielet Nest, `loadEnv`, wybór dostawcy i redakcja klucza działają i pękają przy zepsuciu | #2, #3 | unit, HTTP na porcie 0 | implementing | context/changes/foundation-tests/ |
| 2 | Bramki w pętli agenta | Agent widzi błąd lintu, typów i testu przy edycji i na koniec tury, nie dopiero przy commicie | cross-cutting | post-edit hook, end-of-turn hook | complete | — (`/10x-configure-hook`; `.claude/settings.json`, `.claude/hooks/`, dowód `tests/unit/hooks/agent-hooks.test.ts`) |
| 3 | Granice biegu modelu | Udowodnić, że każdy bieg modelu kończy się czystym wynikiem albo błędem, ma limit i nie przecieka danymi | #1, #3 | unit z `fakeModel()`, HTTP | not started | first-model-reply, agent-ticket-lookup, langsmith-tracing, agent-guardrails |
| 4 | Dostęp, stan i skutki dokładnie raz | Udowodnić uwierzytelnienie, trwałość i izolację wątku oraz jednokrotny skutek pod współbieżnością | #4, #5, #6 | HTTP, integracja na Postgresie | not started | api-auth, streamed-conversation, persistent-conversation-memory, refund-with-approval |
| 5 | Ugruntowanie i evale | Udowodnić, że odpowiedź opiera się na sprawdzonym źródle, a zmiana modelu nie obniża jakości po cichu | #7 | unit (cytowania), evale LangSmith | implementing | knowledge-base-answers, ticket-triage, eval-runs (evale LangSmith i job `evals` w CI) |

## 4. Stack

| Layer | Tool | Version | Notes |
|---|---|---|---|
| unit | Vitest (projekt `unit`) | 5.1.2 | bez sieci i kluczy: `fakeModel()` z `@langchain/core/testing`, `testEnv()` i `testEnvSource()` z `tests/support/` |
| HTTP | Nest na `127.0.0.1:0` + `fetch` | Nest 12.6.3 | `startTestApp()` z `tests/support/http-app.ts`; bez `@nestjs/testing` i `supertest` |
| integration | Vitest (projekt `integration`) + Testcontainers | 5.1.2 | `npm run test:integration` (wymaga Dockera): jeden kontener `pgvector/pgvector:pg17` na przebieg (`inject("databaseUrl")`), osobna baza na plik przez `createTestDatabase` z `tests/integration/support/postgres.ts` |
| granice modułów | `tests/unit/architecture.test.ts` | n/a | reguły importów dla `src/` |
| evale | LangSmith (`langsmith`) | 0.12.0 | `npm run evals:sync`, potem `npm run evals` (prawdziwe modele, kosztuje tokeny); dataset `evals/datasets/support-qa.jsonl`, rdzeń w pamięci; w CI job `evals` na PR-ach dotykających agenta; opis w `evals/README.md` |
| lint + typy | Biome, TypeScript | 2.6.10, 7.0.2 | `npm run lint`, `npm run typecheck` |

**Stack grounding tools (current session):**
- Docs: none (Context7 not available in current session) — wersje z `package.json`, API z `node_modules/*/dist/*.d.ts` według `CLAUDE.md`; checked: 2026-12-05
- Search: none (Exa.ai not available in current session) — not used; checked: 2026-12-05
- Runtime/browser: Claude in Chrome dostępny — not used, projekt nie ma UI; checked: 2026-12-05
- Provider/platform: GitHub (`gh`), PostHog — not used dla bramek; CI to `.github/workflows/ci.yml`; checked: 2026-12-05

## 5. Quality Gates

| Gate | Where | Required? | Catches |
|---|---|---|---|
| lint + typecheck | local + CI | required | dryf składni i typów |
| unit (`npm test`) | local + CI | required | regresje logiki, granic modułów i HTTP |
| integration (`npm run test:integration`) | local (Docker) | required after §3 Phase 4 | wyścigi, trwałość stanu, idempotencja |
| post-edit hook | local (agent loop) | required after §3 Phase 2 | regresje w edytowanym pliku |
| end-of-turn hook | local (agent loop) | required after §3 Phase 2 | typy całego projektu, czerwony test w module tylko zaimportowanym |
| evale | CI (job `evals`) | required after §3 Phase 5 | spadek jakości i cytowań po zmianie modelu lub promptu |

## 6. Cookbook Patterns

### 6.1 Adding a unit test

- **Location**: `tests/unit/<obszar>/`, lustro katalogu w `src/`.
- **Naming**: `<moduł>.test.ts`.
- **Reference test**: `tests/unit/config/env.test.ts`, `tests/unit/models/create-chat-model.test.ts`.
- **Run locally**: `npm test` albo `npx vitest run --project unit <plik>`.
- **Rule**: oczekiwana wartość pochodzi z kontraktu w planie, nie z kodu pod testem. Każdy nowy test przechodzi celowe zepsucie: zepsuty kod daje czerwony test.

### 6.2 Adding a test for a new API endpoint

- **Test type**: HTTP na porcie 0 przez `startTestApp()`; jedna aplikacja na plik w `beforeAll`.
- **Reference test**: `tests/unit/api/errors.test.ts`, `tests/unit/api/exception-filter.test.ts` (kontroler testowy przez `controllers`).
- **Rule**: błąd sprawdzaj w kopercie `{ error: { code, message, requestId } }` i porównuj `requestId` z nagłówkiem `x-request-id`.

### 6.3 Adding a test for a model failure or limit

- TBD — see §3 Phase 3 for the model failure, timeout and loop-limit pattern.

### 6.4 Adding an integration test (Postgres, concurrency)

- **Test type**: projekt `integration` (`tests/integration/**`, `npm run test:integration`, Docker). Prawdziwy Postgres, model z `fakeModel()`, bez sieci poza kontenerem.
- **Reference test**: `tests/integration/core-persistence.test.ts` (rozmowa po restarcie), `tests/integration/pg-lease-idempotency.test.ts` (wyścigi lease i idempotencji).
- **Setup**: w `beforeAll` własna baza `createTestDatabase(inject("databaseUrl"))`, potem `setupDatabase(...)`. Rdzeń przez `createCore(testEnv({ PERSISTENCE: "postgres", DATABASE_URL }), { models: { agent: fakeModel() … } })`.
- **Restart**: pierwsza tura `streamSupportAgent` na `core.conversationAgent`, `close()`, nowy `createCore` na tej samej bazie, druga tura na tym samym `threadId`. Sprawdź, że model w drugiej turze dostał obie wiadomości użytkownika (`model.calls[0].messages`).
- **Współbieżność**: dwa rdzenie (albo dwa adaptery) na jednej bazie i `Promise.all` z dwóch stron; dokładnie jedno wywołanie wygrywa (np. jeden uchwyt z `threadLease.acquire`).
- **Rule**: każdy utworzony rdzeń zamknij (`close()` jest idempotentne, więc `afterEach` może zamknąć wszystkie); po `close()` `core.persistence.pool.ended === true`. Wyścigi sprawdza tylko test, nie `curl`.

### 6.5 Adding an eval

- **Dataset**: nowa linia w `evals/datasets/support-qa.jsonl` ze stałym UUID w `id` i kształtem `DatasetLineSchema` (`evals/dataset-schema.ts`): `inputs.message` i `outputs` (`expectedTools`, `expectApproval`, `mustCiteSources`, opcjonalnie `forbiddenTools`, `expectNeedsHuman`). `id` istniejących przykładów się nie zmienia.
- **Fixtura**: fakt, o który pyta przykład, jest w `evals/fixtures/kb/`. `mustCiteSources` podaje nazwę pliku z tego katalogu. Zwroty działają na wspólnym T-1001: automatyczne zwroty muszą razem zmieścić się w jego kwocie.
- **Ewaluator z testem**: nowy klucz to plik w `evals/evaluators/` (typ `Evaluator` z `evals/types.ts`), test w `tests/unit/evals/` z przypadkami 0, 1 i granicznymi, wpis na liście w `evals/run-evals.ts`. Sędzia LLM: test na `fakeModel().structuredResponse(...)`, pole uzasadnienia przed werdyktem.
- **Próg**: klucz, który ma bramkować, dostaje próg w `THRESHOLDS` (`evals/thresholds.ts`). Klucz bez progu jest tylko w raporcie.
- **Reference test**: `tests/unit/evals/` — `evaluators.test.ts`, `groundedness.test.ts`, `dataset.test.ts` (spójność datasetu z fixturami), `target.test.ts` (target na rdzeniu z `fakeModel()`).
- **Run locally**: `npm test -- tests/unit/evals` bez sieci; prawdziwy przebieg `npm run evals:sync && npm run evals` z kluczami (`evals/README.md`).
- **Rule**: gdy prawdziwy przebieg nie przechodzi progu, popraw przykład albo fixturę, nie próg. Niestabilny job `evals` w CI uruchamia się ponownie ręcznie.

### 6.6 Per-rollout-phase notes

- Faza 1: helper aplikacji czyści wszystkie klucze `envSchema` przed startem, bo zmienne z powłoki (np. `FALLBACK_MODEL`) psuły testy API (przegląd `foundation-tests`, F1).

## 7. What We Deliberately Don't Test

- **E2E przez przeglądarkę** — projekt nie ma UI. Re-evaluate if dojdzie frontend. (Source: Phase 2 interview Q5.)
- **Prawdziwy model w każdym PR** — drogie i niestabilne; prawdziwy model tylko w evalach przy zmianie modelu i w ręcznym `model:check`. Re-evaluate if evale okażą się za rzadkie. (Source: Phase 2 interview Q5.)
- **Snapshoty promptów i odpowiedzi** — psują się przy każdej zmianie i niczego nie łapią. (Source: Phase 2 interview Q5.)
- **Pokrycie procentowe jako cel** — miarą jest celowe zepsucie, nie procent. (Source: Phase 2 interview Q5.)

## 8. Freshness Ledger

- Strategy (§1–§5) last reviewed: 2026-12-05
- Stack versions last verified: 2026-12-05
- AI-native tool references last verified: 2026-12-05

Refresh (`/10x-test-plan --refresh`) when:

- a new top-3 risk surfaces from the roadmap or archive,
- a recommended tool's `checked:` date is older than three months,
- the project's tech stack changes (new framework, new test runner),
- §7 negative-space no longer matches what the team believes.
