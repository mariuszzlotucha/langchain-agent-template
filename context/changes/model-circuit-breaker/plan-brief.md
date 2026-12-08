# Wyłącznik obwodu modelu przy dłuższej awarii dostawcy — Plan Brief

> Full plan: `context/changes/model-circuit-breaker/plan.md`

## What & Why

Agent obsługi dostaje wyłącznik obwodu (circuit breaker) na wywołaniach modelu. Dziś przy awarii dostawcy każdy pracownik czeka na 3 próby głównego modelu: ok. 2 s przy błędach 5xx, a gdy dostawca wisi: 30 s (OpenAI, OpenRouter, 1 próba) albo ok. 92 s (Anthropic, 3 próby). Po zmianie agent pamięta awarię między biegami i przez ustalony czas odpowiada od razu `UPSTREAM_UNAVAILABLE` albo modelem zapasowym. Wycinek S-11 z roadmapy, zadanie 11.10.

## Starting Point

Stos agenta ma model zapasowy i 3 próby z przerwami (`src/middleware/stack.ts`), ale nie pamięta nic między biegami. Timeout próby modelu kończy się kodem `RUN_TIMEOUT`, a błąd 5xx kodem `UPSTREAM_UNAVAILABLE`. Oba agenty (`/v1/chat` i rozmowy) używają tej samej instancji modelu.

## Desired End State

Po 3 kolejnych nieudanych wywołaniach modelu obwód się otwiera na 30 s. W tym czasie model nie jest wołany: odpowiada model zapasowy, a bez niego klient od razu dostaje `UPSTREAM_UNAVAILABLE` (503 w `/v1/chat`, zdarzenie SSE `error` w rozmowie). Po 30 s jedno wywołanie próbne sprawdza dostawcę: sukces zamyka obwód, porażka otwiera go ponownie. Przejścia widać w `/metrics` i w logu.

## Key Decisions Made

| Decyzja | Wybór | Dlaczego |
| --- | --- | --- |
| Timeout próby modelu | Liczy się jako porażka, gdy sygnał biegu nie jest przerwany | Wiszący dostawca to najdroższa awaria; bez tego obwód nigdy by się nie otworzył. Zmiana względem 11.10. |
| Zły klucz (401, 403) | Nie otwiera obwodu; 4xx poza 429 są neutralne | Błąd konfiguracji ma zostać głośnym `INTERNAL`, a 401 jest szybkie, więc breaker nic nie oszczędza. |
| Wartości domyślne | `CIRCUIT_FAILURE_THRESHOLD=3`, `CIRCUIT_OPEN_MS=30000` | Jedno pechowe wywołanie nie odcina modelu; 30 s to krótka przerwa. Próg liczy wywołania po wszystkich próbach, nie pojedyncze próby. |
| Zakres | Tylko agent obsługi (`/v1/chat` i rozmowy) | Jedno miejsce w stosie; triage i multi-query mają ponowienia SDK. |
| Wskazówka dla klienta | Brak `Retry-After` i nowych pól w SSE | Kontrakt HTTP i SSE bez zmian; stan jest osobny na instancję, więc czas byłby przybliżony. |
| Miejsce w stosie | Między `modelFallbackMiddleware` a `modelRetryMiddleware` | Jedna porażka to wywołanie po wszystkich próbach, a otwarty obwód od razu oddaje wywołanie modelowi zapasowemu (ustalenie 37). |
| Gdzie powstaje obwód | Raz w `createCore`, wspólny dla obu agentów | Awaria zauważona w `/v1/chat` chroni też rozmowy. Zmiana względem 11.10. |
| Błąd bez porażki | Neutralny: nie zmienia licznika, w `half_open` zwalnia próbę | Próba przerwana przez klienta nie może zablokować obwodu. |
| Sprawdzenie ręczne | Lokalna atrapa dostawcy (503 i zawieszenie) pod `OPENAI_BASE_URL` | Zły klucz nie otwiera obwodu, a przełącznik awarii w kodzie produkcyjnym odrzuca R38. |
| Próg w testach | `CIRCUIT_FAILURE_THRESHOLD=20` w `testEnvSource()`, testy breakera z własną aplikacją i progiem | Zestawy ze wspólną aplikacją nie mogą zależeć od liczby porażek modelu z rzędu (przegląd planu, F2). |

## Scope

**In scope:**

- `createCircuit`, `CircuitOpenError` i middleware `CircuitBreaker` w `src/middleware/circuit-breaker.ts`
- Reguła `CircuitOpenError` → `UPSTREAM_UNAVAILABLE` w `toAppError`
- Breaker w stosie agenta, jeden obwód w `createCore`
- Zmienne `CIRCUIT_FAILURE_THRESHOLD` i `CIRCUIT_OPEN_MS`
- Metryka `circuit_breaker_transitions_total{label,to}` i log przejść
- Testy jednostkowe, agenta, kompozycji i API; sprawdzenie ręczne atrapą dostawcy
- Dokumenty: README, `THREAT-MODEL.md`, zadanie 11.10, `ustalenia.md`, `PLAN-ALTERNATYWNY.md`

**Out of scope:**

- Breaker dla triage, multi-query, embeddingów, narzędzi i bazy
- `Retry-After` i zmiany w zdarzeniu SSE `error`
- Stan obwodu wspólny dla instancji aplikacji
- Wpływ obwodu na `/v1/ready`
- Alert `CircuitOpened` i dashboard (S-24)

## Architecture / Approach

Dwie warstwy. Maszyna stanów `createCircuit` trzyma stan (`closed`, `open`, `half_open`) na instancję modelu w `WeakMap` i czyta czas z portu `Clock`. Cienkie middleware w `wrapModelCall` owija wywołanie modelu w `circuit.run` z kluczem `request.model` i sygnałem biegu. `createCore` tworzy jeden obwód, podłącza do niego metryki i log, i przekazuje go obu agentom. Model zapasowy ma własny obwód pod własnym kluczem.

## Phases at a Glance

| Faza | Co dostarcza | Główne ryzyko |
| --- | --- | --- |
| 1. Obwód i middleware | Maszyna stanów, błąd, middleware i kod błędu, przetestowane bez agenta | Wyścig w `half_open` i spóźnione wyniki wywołań zmieniające stan |
| 2. Podłączenie do agenta i rdzenia | Zachowanie widoczne dla klienta, zmienne, metryka, log | Zła kolejność w stosie wyłączyłaby fallback albo liczyła każdą próbę osobno |
| 3. Dokumenty | README, model zagrożeń i zadanie 11.10 zgodne z kodem | Dokumenty opisujące starą wersję 11.10 (timeouty, miejsce tworzenia obwodu) |

**Prerequisites:** S-10 (ponawianie i fallback) i S-22 (metryki) są w `main`. Docker do `npm run test:integration`.
**Estimated effort:** ok. 1–2 sesje, 3 fazy.

## Open Risks & Assumptions

- Bardzo wolne, ale poprawne odpowiedzi modelu (timeout próby) mogą otworzyć obwód; przy częstych fałszywych otwarciach trzeba podnieść `MODEL_TIMEOUT_MS` albo próg.
- Przy wiszącym dostawcy trzy pierwsze biegi i tak czekają na timeout modelu (30 s u OpenAI i OpenRoutera, ok. 92 s u Anthropic), zanim obwód się otworzy.
- Evale i Studio też dostają breaker: po awarii dostawcy kolejne przykłady evali przez 30 s kończą się od razu błędem.
- Stan jest na proces: przy wielu instancjach każda otwiera obwód osobno.
- Założenie: `request.model` w middleware to ta sama instancja, którą dostał agent (ustalenie 37); potwierdza to test agenta z modelem zapasowym.

## Success Criteria (Summary)

- Przy awarii dostawcy trzeci i kolejne biegi kończą się od razu `UPSTREAM_UNAVAILABLE` albo odpowiedzią modelu zapasowego, bez wywołania głównego modelu.
- Po powrocie dostawcy pierwsze wywołanie po `CIRCUIT_OPEN_MS` zamyka obwód i agent działa jak wcześniej.
- Zespół widzi otwarcia obwodu w `/metrics` i w logu.
