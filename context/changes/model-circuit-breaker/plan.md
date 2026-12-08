# Wyłącznik obwodu modelu przy dłuższej awarii dostawcy — plan implementacji

## Overview

Agent obsługi dostaje wyłącznik obwodu (circuit breaker) na wywołaniach modelu. Po serii nieudanych wywołań przestaje wołać dostawcę na ustalony czas: pracownik od razu dostaje `UPSTREAM_UNAVAILABLE` albo odpowiedź modelu zapasowego. Po tym czasie jedno wywołanie próbne sprawdza, czy dostawca wrócił. Wycinek S-11 z roadmapy, zadanie 11.10.

## Current State Analysis

- Stos agenta (`src/middleware/stack.ts:246-262`) ma `modelFallbackMiddleware` (gdy jest model zapasowy), `modelRetryMiddleware` (3 próby, `onFailure: "error"`) i `ModelAttemptReset`. Nie ma pamięci między biegami: każdy bieg od nowa wykonuje 3 próby głównego modelu, potem 3 próby zapasowego.
- Przy awarii 5xx każdy pracownik czeka na 3 próby z przerwami (do ok. 1,9 s). Przy dostawcy, który wisi, czeka na timeout modelu i dostaje `RUN_TIMEOUT`. U OpenAI i OpenRoutera to 1 próba (domyślnie 30 s), bo błąd o nazwie `TimeoutError` nie jest ponawiany (`isAbortError`, `src/middleware/stack.ts:105-107`). U Anthropic to 3 próby `APIConnectionTimeoutError` (ok. 92 s).
- `toAppError` (`src/errors/app-error.ts:108-142`) mapuje 429, 5xx i `APIConnection*` na `UPSTREAM_UNAVAILABLE`, a `TimeoutError` i `APIConnectionTimeoutError` na `RUN_TIMEOUT`. Timeout próby modelu ma więc inny kod niż błąd 5xx.
- `supportAgent` (`POST /v1/chat`) i `conversationAgent` (rozmowy) powstają w `createCore` z tej samej instancji `models.agent` i tego samego `models.fallback` (`src/composition.ts:379-382, 449-465`).
- Port metryk (`src/ports/metrics.ts:18-43`) i adapter Prometheus (`src/adapters/prometheus-metrics.ts`) nie mają zdarzenia dla obwodu.
- Zadanie 11.10 (`docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:879-937`) opisuje stany, miejsce w stosie, zmienne i testy. Dwa jego punkty ten plan zmienia (decyzje z planowania): timeout próby modelu liczy się jako porażka, a obwód powstaje raz w `createCore`, nie w stosie.
- `docs/PLAN-ALTERNATYWNY.md:150` sprawdza breaker złym kluczem. To sprzeczne z 11.10 (4xx nie są porażką) i z kodem (401 daje `INTERNAL`, bez ponowień).

## Desired End State

Po `CIRCUIT_FAILURE_THRESHOLD` (domyślnie 3) kolejnych nieudanych wywołaniach modelu obwód tego modelu się otwiera. Przez `CIRCUIT_OPEN_MS` (domyślnie 30 000 ms) model nie jest wołany: wywołanie od razu przechodzi do modelu zapasowego, a bez niego kończy się `UPSTREAM_UNAVAILABLE` (HTTP 503 w `/v1/chat`, zdarzenie SSE `error` w rozmowie). Po tym czasie jedno wywołanie próbne idzie do dostawcy: sukces zamyka obwód, porażka otwiera go na kolejny okres. Obwód jest wspólny dla `/v1/chat` i rozmów. Każde przejście stanu trafia do metryki `circuit_breaker_transitions_total{label,to}` i do logu.

Weryfikacja: testy w `tests/unit/middleware/circuit-breaker.test.ts` i `tests/graph/support-agent.test.ts`, test API na dwóch ścieżkach oraz ręczne uruchomienie aplikacji z lokalną atrapą dostawcy.

### Key Discoveries:

- W `wrapModelCall` pierwsze middleware jest najbardziej zewnętrzne. Middleware między fallbackiem a ponawianiem widzi `request.model === primary`, potem `request.model === fallback`, i są to te same instancje, które dostał agent (ustalenie 37 w `etap-11-uzupelnienia-ogloszenia.md:33`). Stan obwodu można kluczować instancją modelu.
- `modelFallbackMiddleware` łapie każdy błąd głównego modelu i woła zapasowy (`node_modules/langchain/dist/agents/middleware/modelFallback.js`), więc `CircuitOpenError` z obwodu głównego modelu od razu uruchamia model zapasowy.
- `MiddlewareError.wrap` zachowuje `name` oryginału i wkłada go do `cause` (`node_modules/langchain/dist/agents/errors.js:68-89`), a `toAppError` rozwija `cause` (`src/errors/app-error.ts:92-96`). Reguła po nazwie `CircuitOpenError` w `classify` wystarczy.
- Timeout próby modelu u trzech dostawców kończy się kodem `RUN_TIMEOUT` (`tests/unit/models/provider-timeouts.test.ts:117`). Od timeoutu całego biegu odróżnia go tylko sygnał biegu: `request.runtime.signal` jest wtedy nieprzerwany (ten sam sygnał czyta `src/middleware/model-attempt-reset.ts:23`). To sygnał pochodny LangGraph, a nie ten sam obiekt co sygnał z `invoke`: czytamy tylko `aborted`, nigdy nie porównujemy tożsamości.
- Błąd o nazwie `TimeoutError` nie jest ponawiany (`isAbortError` w `src/middleware/stack.ts:105-107`), a przy nieprzerwanym biegu jest porażką obwodu. Testy kompozycji i API mogą nim otworzyć obwód bez czekania na przerwy między próbami.
- `fakeModel().respond(entry)` przyjmuje `Error` (`node_modules/@langchain/core/dist/testing/fake_model_builder.d.ts:51`), więc jedna instancja modelu może najpierw zawodzić, a potem odpowiedzieć: tak testujemy powrót dostawcy.
- `wrapModelCall` nie dodaje węzła grafu, więc `RECURSION_LIMIT` zostaje bez zmian (ustalenie 87 dotyczy tylko `beforeModel` i `afterModel`).
- `buildStartupSummary` iteruje po kluczach schematu (`src/config/startup-summary.ts:28`), więc nowe zmienne trafiają do logu startu bez zmian w tym pliku.

## What We're NOT Doing

- Breaker dla `models.utility`: triage ticketów i multi-query zostają z ponowieniami SDK (`MODEL_MAX_RETRIES`). Decyzja z planowania.
- Wskazówka dla klienta, kiedy ponowić: bez nagłówka `Retry-After` i bez nowego pola w zdarzeniu SSE `error`. Otwarty obwód wygląda dla klienta tak samo jak zwykły błąd dostawcy.
- 401, 403 i inne 4xx poza 429 nie otwierają obwodu. Zły klucz zostaje błędem `INTERNAL` (albo odpowiedzią modelu zapasowego).
- Stan obwodu wspólny dla instancji aplikacji (Postgres, Redis). Każdy proces ma własny stan w pamięci.
- `/v1/ready` nie zależy od stanu obwodu: wyjęcie instancji z ruchu nie naprawi dostawcy.
- Breaker dla embeddingów, narzędzi i bazy.
- Alert `CircuitOpened`, dashboard i test spójności nazw metryk: to wycinek S-24.
- Zmiana liczby prób, przerw i reguły czasu w `loadEnv` (`worstCaseModelCallMs`).
- Przełącznik wyłączający breaker. Najmniej czuły wariant to `CIRCUIT_FAILURE_THRESHOLD=20`.

## Implementation Approach

Dwie warstwy. Pierwsza to czysta maszyna stanów `createCircuit` bez zależności od LangChain poza typami: stan na klucz w `WeakMap`, czas z portu `Clock`, przejścia zgłaszane przez `onTransition`. Druga to cienkie middleware `CircuitBreaker`, które w `wrapModelCall` owija `handler(request)` w `circuit.run` z kluczem `request.model`.

Obwód powstaje raz w `createCore` i trafia do obu agentów przez `SupportAgentDeps`, dzięki czemu awaria zauważona w `/v1/chat` chroni też rozmowy. W stosie breaker stoi między `modelFallbackMiddleware` a `modelRetryMiddleware`: jedna porażka obwodu to wywołanie, które przegrało wszystkie próby, a otwarty obwód głównego modelu od razu oddaje wywołanie zapasowemu. Model zapasowy ma własny obwód pod własnym kluczem.

Zależność `circuit` w agencie jest opcjonalna. Bez niej stos nie ma breakera, więc dotychczasowe testy agenta nie zmieniają zachowania, a podłączenie w rdzeniu sprawdza test kompozycji i test API.

## Critical Implementation Details

### Kolejność zmian stanu

Każde przejście stanu zwiększa numer okresu obwodu. Wynik wywołania zmienia stan tylko wtedy, gdy numer okresu jest ten sam co przy starcie wywołania; samo porównanie nazwy stanu nie wystarcza. Wywołanie rozpoczęte w `closed`, które kończy się po otwarciu obwodu, nie zamyka go sukcesem ani nie przesuwa czasu otwarcia porażką. Gdy kończy się po pełnym cyklu (`closed` → `open` → `half_open` → `closed`), jego porażka nie liczy się w nowym okresie `closed`. Zamknąć obwód może tylko wywołanie próbne.

### Wynik neutralny

Błąd, który nie jest porażką (przerwany sygnał biegu, 4xx poza 429, każdy inny kod niż `UPSTREAM_UNAVAILABLE` i `RUN_TIMEOUT`), nie zmienia licznika i idzie dalej bez zmian. W `half_open` zwalnia miejsce próby bez przejścia: następne wywołanie staje się próbą. Bez tego próba przerwana przez klienta zablokowałaby obwód w `half_open` na stałe.

## Faza 1: Obwód i middleware

### Overview

Maszyna stanów obwodu, błąd `CircuitOpenError`, middleware `CircuitBreaker` i reguła w `toAppError`. Nic nie jest jeszcze podłączone do agenta.

### Changes Required:

#### 1. Obwód i middleware

**File**: `src/middleware/circuit-breaker.ts` (nowy)

**Intent**: Pamięta stan dostawcy między biegami i odcina wywołania modelu, gdy dostawca nie działa. Maszyna stanów jest osobną funkcją, żeby dało się ją testować bez agenta.

**Contract**:

```ts
type CircuitState = "closed" | "open" | "half_open";
class CircuitOpenError extends Error {} // name "CircuitOpenError"
interface CircuitOptions {
  failureThreshold: number;
  openMs: number;
  clock: Clock;
  isFailure?: (error: unknown) => boolean; // default: isModelFailure
  onTransition?: (event: { label: string; to: CircuitState }) => void;
}
interface Circuit {
  run<T>(key: object, label: string, call: () => Promise<T>, options?: { signal?: AbortSignal | undefined }): Promise<T>;
  state(key: object): CircuitState;
}
function isModelFailure(error: unknown): boolean;
function createCircuit(options: CircuitOptions): Circuit;
function circuitBreakerMiddleware(options: { circuit: Circuit; labels: ReadonlyMap<object, string> });
```

- `isModelFailure`: `toAppError(error).code` równe `UPSTREAM_UNAVAILABLE` albo `RUN_TIMEOUT`.
- `run`: błąd złapany przy `options.signal?.aborted === true` jest neutralny, bez pytania `isFailure`.
- `closed`: sukces zeruje licznik; porażka go zwiększa; licznik równy `failureThreshold` → `open`, zapis czasu z `clock`, `onTransition`. Błąd idzie dalej bez zmian.
- `open`: gdy od otwarcia minęło mniej niż `openMs`, `run` rzuca `CircuitOpenError` i nie woła `call`. Gdy minęło `openMs` albo więcej → `half_open` z `onTransition`, a to wywołanie jest próbą.
- `half_open`: jedna próba naraz; inne wywołania dostają `CircuitOpenError`. Sukces → `closed` z wyzerowanym licznikiem; porażka → `open` z nowym czasem; wynik neutralny zwalnia próbę.
- `state(key)` zwraca zapisany stan (`closed` dla nieznanego klucza); nie przelicza upływu czasu.
- Stan na klucz w `WeakMap`. `onTransition` nie może przerwać wywołania: jego wyjątek jest połykany.
- Middleware: `name: "CircuitBreaker"`, tylko `wrapModelCall`; klucz `request.model`, etykieta `labels.get(request.model) ?? "unknown"`, sygnał `request.runtime.signal`.

#### 2. Kod błędu dla otwartego obwodu

**File**: `src/errors/app-error.ts`

**Intent**: Otwarty obwód ma dla klienta ten sam kod co awaria dostawcy.

**Contract**: Reguła 7 w `classify` obejmuje też `name === "CircuitOpenError"` → `UPSTREAM_UNAVAILABLE` ze stałym komunikatem. Dopasowanie po nazwie, bez importu z `src/middleware/`. Komentarz nad `classify` wymienia nową nazwę.

#### 3. Testy

**File**: `tests/unit/middleware/circuit-breaker.test.ts` (nowy), `tests/unit/errors/app-error.test.ts`

**Intent**: Najpierw testy, które nie przechodzą, potem implementacja. Każdy stan i każda granica ma własny przypadek na `FixedClock`.

**Contract**: przypadki z `failureThreshold: 2`, `openMs: 1000`:

- dwie porażki → `state(key) === "open"`, jedno zdarzenie `{ label, to: "open" }`; trzecie wywołanie rzuca `CircuitOpenError`, a `call` nie jest wołane;
- sukces między porażkami zeruje licznik: porażka, sukces, porażka → `closed`;
- granica czasu: 999 ms po otwarciu → `CircuitOpenError`; 1000 ms → próba się wykonuje i jest zdarzenie `half_open`;
- w `half_open` równoległe drugie wywołanie → `CircuitOpenError`; sukces próby → `closed` i zdarzenie; porażka próby → `open` z nowym czasem (kolejne 999 ms nadal odcina);
- **timeout próby modelu**: błędy o nazwie `APIConnectionTimeoutError` i `TimeoutError` bez przerwanego sygnału liczą się jako porażka;
- **przerwany bieg**: ten sam błąd przy `signal.aborted` nie zmienia licznika; `AbortError` też nie;
- błędy ze `status` 400, 401 i 403 nie zmieniają licznika; `status: 429` i `status: 503` zmieniają;
- próba zakończona wynikiem neutralnym zostawia `half_open`, a następne wywołanie jest próbą;
- wywołanie rozpoczęte w `closed`, które kończy się sukcesem po otwarciu obwodu, zostawia `open`;
- wywołanie rozpoczęte w `closed`, które kończy się porażką po pełnym cyklu i powrocie do `closed`, nie zmienia licznika nowego okresu (próg 1: obwód zostaje `closed`);
- dwa klucze mają osobny stan;
- wyjątek z `onTransition` nie zmienia wyniku `run`;
- middleware: przekazuje `request.model` jako klucz i etykietę z `labels`, dla nieznanego modelu `"unknown"`;
- `toAppError(new CircuitOpenError("x")).code` → `UPSTREAM_UNAVAILABLE`, także po `MiddlewareError.wrap`.

### Success Criteria:

#### Automated Verification:

- Testy obwodu i błędów przechodzą: `npm test -- tests/unit/middleware/circuit-breaker.test.ts tests/unit/errors`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test`

---

## Faza 2: Podłączenie do agenta i rdzenia

### Overview

Breaker wchodzi do stosu agenta, rdzeń tworzy jeden obwód dla obu agentów, a przejścia stanu trafiają do metryk i logu. Po tej fazie zachowanie jest widoczne dla klienta.

### Changes Required:

#### 1. Stos middleware

**File**: `src/middleware/stack.ts`

**Intent**: Breaker stoi między fallbackiem a ponawianiem, żeby liczył całe wywołania (po 3 próbach) i żeby otwarty obwód głównego modelu od razu oddawał wywołanie zapasowemu.

**Contract**: `createSupportMiddlewareStack` dostaje opcjonalne `breaker?: { circuit: Circuit; primaryModel: BaseChatModel } | undefined`. Gdy jest: `circuitBreakerMiddleware` zaraz przed `modelRetryMiddleware`, po `modelFallbackMiddleware`; etykiety `primaryModel → "primary"`, `fallbackModel → "fallback"` (gdy nie `null`). Gdy go nie ma: stos jak dziś. Komentarz nad funkcją opisuje nową kolejność i powód.

#### 2. Agent

**File**: `src/agents/support/support.agent.ts`

**Intent**: Agent przyjmuje gotowy obwód z zewnątrz, żeby dwa agenty mogły dzielić jeden.

**Contract**: `SupportAgentDeps.circuit?: Circuit | undefined`; do stosu idzie `breaker: { circuit, primaryModel: deps.model }`, gdy `circuit` jest ustawiony.

#### 3. Zmienne środowiskowe

**File**: `src/config/env.ts`, `.env.example`

**Intent**: Próg i czas otwarcia da się zmienić bez wdrożenia kodu.

**Contract**: `CIRCUIT_FAILURE_THRESHOLD`: `int(1, 20).default(3)`; `CIRCUIT_OPEN_MS`: `int(1000).default(30000)`. W `.env.example` obie zmienne przy `RUN_TIMEOUT_MS`, z komentarzem: próg liczy wywołania modelu po wszystkich próbach, nie pojedyncze próby (przy 429 i 5xx jedno wywołanie to 3 próby; timeout u OpenAI i OpenRoutera to 1 próba); timeout modelu też jest porażką; 4xx poza 429 nie.

#### 4. Metryka przejść

**File**: `src/ports/metrics.ts`, `src/adapters/prometheus-metrics.ts`

**Intent**: Zespół widzi w `/metrics`, kiedy i dla którego modelu obwód się otworzył.

**Contract**: `MetricEvent += { type: "circuit_transition"; label: string; to: "closed" | "open" | "half_open" }`. Adapter: licznik `circuit_breaker_transitions_total{label,to}`, nazwa dopisana do `METRIC_NAMES`. Etykieta `label` ma tylko wartości `primary`, `fallback`, `unknown`.

#### 5. Rdzeń

**File**: `src/composition.ts`

**Intent**: Jeden obwód na proces dla obu agentów, z czasem z `ports.clock` i progami z env.

**Contract**: po `createPersistence` powstaje `createCircuit({ failureThreshold: env.CIRCUIT_FAILURE_THRESHOLD, openMs: env.CIRCUIT_OPEN_MS, clock: ports.clock, onTransition })` i trafia do `supportAgent` oraz `conversationAgent`. `onTransition` zapisuje `ports.metrics.record({ type: "circuit_transition", label, to })` i loguje `{ label, to }` z komunikatem `model circuit transition`: `warn` dla `open`, `info` dla pozostałych. Log nie zawiera treści błędu.

#### 6. Testy

**File**: `tests/unit/middleware/stack.test.ts`, `tests/graph/support-agent.test.ts`, `tests/unit/composition.test.ts`, `tests/unit/api/chat.test.ts`, `tests/unit/api/conversations.test.ts`, `tests/unit/adapters/prometheus-metrics.test.ts`, `tests/unit/config/env.test.ts`, `tests/support/test-env.ts`

**Intent**: Testy najpierw (FAIL), potem podłączenie. Pokrywają zachowanie widoczne dla klienta, kolejność stosu i wspólny obwód.

**Contract**:

- Stos: z `breaker` i fallbackiem `"CircuitBreaker"` stoi między `"modelFallbackMiddleware"` a `"modelRetryMiddleware"`; bez fallbacku zaraz przed `"modelRetryMiddleware"`; bez `breaker` nie ma go w stosie.
- Agent, nowy `describe` z `FAST_RETRY`, `FixedClock` i `createCircuit({ failureThreshold: 2, openMs: 60_000 })`:
  - **[RF13]** bez modelu zapasowego: dwa biegi kończą się błędem, `primary.callCount === 6`; trzeci → `toAppError(error).code === "UPSTREAM_UNAVAILABLE"`, a `primary.callCount` nadal 6;
  - z modelem zapasowym: po otwarciu obwodu odpowiada model zapasowy, a `primary.callCount` się nie zmienia;
  - oba obwody otwarte: `UPSTREAM_UNAVAILABLE`, a żaden model nie jest wołany;
  - powrót dostawcy: model z `respond(Error)` i odpowiedzią po nim; po przestawieniu zegara o 60 000 ms bieg odpowiada, obwód jest `closed`, a kolejny bieg też woła model;
  - timeouty: model rzuca błąd o nazwie `APIConnectionTimeoutError`; po dwóch biegach trzeci dostaje `UPSTREAM_UNAVAILABLE` bez wywołania modelu;
  - 401 nie otwiera obwodu: dwa biegi z `status: 401` przy progu 1, `state` nadal `closed`, model wołany w każdym biegu;
  - bieg przerwany w trakcie wywołania modelu nie otwiera obwodu przy progu 1.
- `testEnvSource()` dostaje `CIRCUIT_FAILURE_THRESHOLD: "20"`: zestawy spoza breakera dzielą jedną aplikację na `describe` i nie mogą zależeć od liczby porażek modelu z rzędu (dziś do 2 w `tests/unit/api/chat.test.ts`). Testy breakera ustawiają próg jawnie.
- Kompozycja (`testEnv({ CIRCUIT_FAILURE_THRESHOLD: 1 })`: liczba, bo nadpisania `testEnv` omijają walidację; model z błędem `TimeoutError`, `RecordingMetrics`): po nieudanym biegu `core.supportAgent` bieg `core.conversationAgent` kończy się `UPSTREAM_UNAVAILABLE` bez wywołania modelu; metryki mają `{ type: "circuit_transition", label: "primary", to: "open" }`; logger dostał `warn` z `{ label: "primary", to: "open" }`.
- API, osobny `startTestApp` z `env: { CIRCUIT_FAILURE_THRESHOLD: "1" }` (string, bo to źródło dla `loadEnv`) i tym samym modelem; nie wspólna aplikacja istniejącego `describe`: pierwsze `POST /v1/chat` kończy się błędem i woła model raz; drugie zwraca 503 z `code: "UPSTREAM_UNAVAILABLE"` bez nagłówka `Retry-After`; wiadomość w rozmowie daje zdarzenie SSE `error` z `code: "UPSTREAM_UNAVAILABLE"`, bez zdarzenia `retry`, a licznik wywołań modelu się nie zmienia.
- Adapter metryk: lista `METRIC_NAMES` ma `circuit_breaker_transitions_total`; zdarzenie renderuje `circuit_breaker_transitions_total{label="primary",to="open"} 1`.
- Env: domyślnie `3` i `30000`, czytane przez `loadEnv` ze źródła bez `CIRCUIT_FAILURE_THRESHOLD`; `CIRCUIT_FAILURE_THRESHOLD` równe `0` i `21` oraz `CIRCUIT_OPEN_MS=999` są odrzucane.

### Success Criteria:

#### Automated Verification:

- Testy stosu, agenta, kompozycji, API, metryk i env przechodzą: `npm test -- tests/unit/middleware tests/graph/support-agent.test.ts tests/unit/composition.test.ts tests/unit/api tests/unit/adapters tests/unit/config`
- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration`

#### Manual Verification:

- Atrapa dostawcy zwraca 503, `CIRCUIT_FAILURE_THRESHOLD=2`: dwa `POST /v1/chat` dają 503 po 3 trafieniach w atrapę każde; trzecie daje 503 bez nowego trafienia; `/metrics` ma `circuit_breaker_transitions_total{label="primary",to="open"} 1`, a log wpis `model circuit transition`
- Po `CIRCUIT_OPEN_MS` następne żądanie trafia w atrapę (próba), `/metrics` ma przejście `to="half_open"` i drugie `to="open"`
- Atrapa wisi, `MODEL_TIMEOUT_MS=1000`: po dwóch żądaniach z `RUN_TIMEOUT` trzecie dostaje od razu 503 `UPSTREAM_UNAVAILABLE`
- Rozmowa przez SSE przy otwartym obwodzie: `event: error` z `UPSTREAM_UNAVAILABLE`, bez `event: retry`

**Implementation Note**: sprawdzenia ręczne wykonuje Claude na gałęzi zmiany po fazach automatycznych, przed `/10x-impl-review` i PR; wyniki w `reviews/manual-checks.md` (`context/foundation/lessons.md`).

---

## Faza 3: Dokumenty

### Overview

Dokumenty opisują to, co robi kod: nowe miejsce w stosie, dwie zmiany względem zadania 11.10 i poprawione sprawdzenie etapu 11.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Zasada 4 („Bez własnego retry”) wymienia cały mechanizm odporności, więc dostaje breaker.

**Contract**: w punkcie 4 (okolice wiersza 378) zdanie o `CircuitBreaker` między fallbackiem a ponawianiem, zmiennych `CIRCUIT_FAILURE_THRESHOLD` i `CIRCUIT_OPEN_MS`, o tym, co jest porażką (429, 5xx, błąd połączenia, timeout modelu), i o stanie w pamięci procesu. W punkcie 5 („Kolejność middleware w `stack.ts`”, wiersze 379-388) `CircuitBreaker` między `modelFallbackMiddleware` a `modelRetryMiddleware`; to samo w akapicie „Stan w kodzie” (wiersz 394).

#### 2. Model zagrożeń

**File**: `docs/THREAT-MODEL.md`

**Intent**: Wiersz „Awaria dostawcy modelu” wskazuje zabezpieczenie i testy, które je dowodzą.

**Contract**: w wierszu z `docs/THREAT-MODEL.md:50` dopisany breaker z plikiem `src/middleware/circuit-breaker.ts`, zmiennymi `CIRCUIT_FAILURE_THRESHOLD` i `CIRCUIT_OPEN_MS` i nazwami testów z fazy 2 (RF13, fallback, timeouty). Ryzyko szczątkowe: stan na instancję aplikacji, triage i multi-query poza breakerem.

#### 3. Plan implementacji i plan alternatywny

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`, `docs/plan-implementacji/etap-05-agent.md`, `docs/plan-implementacji/ustalenia.md`, `docs/plan-implementacji/mapa-plikow.md`, `docs/PLAN-ALTERNATYWNY.md`

**Intent**: Zadanie 11.10 i sprawdzenie etapu 11 mają zgadzać się z decyzjami tej zmiany, żeby kolejne wycinki (S-12, S-24) czytały prawdę.

**Contract**:

- Zadanie 11.10: timeout próby modelu przy nieprzerwanym biegu jest porażką; wynik neutralny w `half_open`; obwód powstaje w `createCore` i trafia do agentów przez `SupportAgentDeps.circuit` (zamiast `primaryModel`, `clock`, `circuit`, `metrics` w `SupportMiddlewareDeps`); `run` przyjmuje `signal`.
- Review Focus 13 w tym samym pliku: dopisane „timeout próby modelu też jest porażką”.
- Lista kolejności middleware po etapie 11: bez zmian w kolejności, uwaga przy pozycji 12, że breaker jest wdrożony.
- `etap-05-agent.md`: tabela stosu (wiersze 167-168), lista nazw w teście kolejności (wiersz 201) i opis kolejności (wiersz 248) dostają `CircuitBreaker` między fallbackiem a ponawianiem, z dopiskiem „gdy agent ma `circuit`”.
- `ustalenia.md`: nowe ustalenie 113 — timeout modelu i timeout biegu dają ten sam kod `RUN_TIMEOUT`, a rozróżnia je `request.runtime.signal.aborted`; timeout modelu to u OpenAI i OpenRoutera `TimeoutError` (1 próba), u Anthropic `APIConnectionTimeoutError` (3 próby); źródło: próba z przeglądu planu i testy z fazy 1; skutek: predykat porażki obwodu.
- `mapa-plikow.md`: `circuit-breaker.ts` w wierszu `middleware/` i jego test przy S-11.
- `PLAN-ALTERNATYWNY.md:150`: sprawdzenie etapu 11 zamiast „zły klucz” mówi o dostawcy, który zwraca 5xx albo nie odpowiada; zły klucz zostaje w sprawdzeniu etapu z fallbackiem (wiersz 142).

#### 4. Evale

**File**: `evals/README.md`

**Intent**: Osoba uruchamiająca evale wie, skąd seria szybkich błędów po awarii dostawcy.

**Contract**: jedno zdanie w części o błędach przebiegu: po trzech nieudanych wywołaniach modelu z rzędu obwód odcina model na `CIRCUIT_OPEN_MS`, a przykłady w tym czasie kończą się `UPSTREAM_UNAVAILABLE`.

### Success Criteria:

#### Automated Verification:

- Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test`
- Dokumenty wymieniają zmienne i plik breakera: `grep -l "CIRCUIT_FAILURE_THRESHOLD" README.md .env.example docs/THREAT-MODEL.md` zwraca trzy pliki

#### Manual Verification:

- Zadanie 11.10, README i `THREAT-MODEL.md` zgadzają się z kodem po fazie 2: predykat porażki, miejsce w stosie, nazwy testów

---

## Testing Strategy

### Unit Tests:

- Maszyna stanów na `FixedClock`: każde przejście, granica `openMs` (999 i 1000 ms), jedna próba naraz, wynik neutralny, spóźniony wynik, osobny stan na klucz.
- Predykat porażki: 429 i 5xx tak; timeout próby tak; przerwany bieg, `AbortError`, 400, 401, 403 nie.
- `toAppError` dla `CircuitOpenError`, także opakowanego w `MiddlewareError`.
- Kolejność stosu z breakerem i bez niego.
- Adapter metryk i walidacja zmiennych.

### Integration Tests:

- Agent na `fakeModel()`: RF13, fallback, oba obwody otwarte, powrót dostawcy, timeouty, 401, przerwany bieg.
- Rdzeń: jeden obwód dla obu agentów, zdarzenie metryki i log.
- API: 503 w `/v1/chat` i zdarzenie SSE `error` w rozmowie przy otwartym obwodzie.
- Wyścig w `half_open` (dwie równoległe próby) sprawdza tylko test, nie `curl`.

### Manual Testing Steps:

1. Zapisz atrapę dostawcy poza repozytorium: mały serwer `node:http` na `127.0.0.1:<port>`, który liczy żądania, zwraca 503 albo wisi (tryb z argumentu) i podaje licznik pod `GET /hits`.
2. `npm run build`, start aplikacji z `PERSISTENCE=memory`, `MODEL=openai:gpt-4.1-mini-2025-04-14`, `OPENAI_BASE_URL=http://127.0.0.1:<port>/v1`, fikcyjnym `OPENAI_API_KEY`, `CIRCUIT_FAILURE_THRESHOLD=2`, `CIRCUIT_OPEN_MS=10000`. Dodatkowo `METRICS_TOKEN` (co najmniej 32 znaki, bez niego `/metrics` daje 404), `LANGSMITH_TRACING=false` (`npm start` ładuje `.env`, a ślady testu nie mają iść do LangSmith) i pusty `FALLBACK_MODEL`.
3. Trzy razy `curl -i -X POST /v1/chat`: dwa pierwsze 503 po 3 trafieniach każde (`/hits` = 6), trzecie 503 od razu (`/hits` = 6). Sprawdź `/metrics` i log.
4. Po 10 s kolejne żądanie: `/hits` = 9, `/metrics` ma `to="half_open"` 1 i `to="open"` 2.
5. Atrapa w trybie „wisi”, restart aplikacji z `MODEL_TIMEOUT_MS=1000` i `RUN_TIMEOUT_MS=10000` (zapas, żeby limit biegu nie przerwał wywołania modelu; u OpenAI timeout to jedno trafienie w atrapę na żądanie): dwa żądania kończą się `RUN_TIMEOUT`, trzecie od razu 503 `UPSTREAM_UNAVAILABLE`.
6. Przy otwartym obwodzie wyślij wiadomość w rozmowie z `curl -N`: `event: error` z `UPSTREAM_UNAVAILABLE`, bez `event: retry`.
7. Zapisz polecenia i odpowiedzi w `context/changes/model-circuit-breaker/reviews/manual-checks.md`.

## Performance Considerations

Breaker dodaje do wywołania modelu jeden odczyt z `WeakMap` i jeden odczyt zegara. Przy otwartym obwodzie bieg kończy się bez wywołania sieciowego i bez przerw między próbami. Stan w `WeakMap` znika razem z instancją modelu.

## Migration Notes

Bez migracji danych. Dwie nowe zmienne mają wartości domyślne, więc istniejące wdrożenia startują bez zmian w konfiguracji. Zmiana zachowania: po trzech kolejnych nieudanych wywołaniach modelu kolejne żądania przez 30 s dostają `UPSTREAM_UNAVAILABLE` od razu, także wtedy, gdy wcześniej dostałyby `RUN_TIMEOUT`. Evale (`evals/run-evals.ts`) i Studio (`src/studio.ts`) budują rdzeń przez `createCore`, więc też dostają breaker: po trzech nieudanych wywołaniach z rzędu kolejne przykłady evali przez 30 s kończą się od razu błędem. Wycofanie: revert commitów faz 1–2.

## References

- Zadanie 11.10: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:879-937`; Review Focus 13: ten sam plik, wiersze 113-115; ustalenie 37: wiersz 33
- Roadmapa, wycinek S-11: `context/foundation/roadmap.md:162-172`
- Stos i ponawianie: `src/middleware/stack.ts:178-263`, `src/config/model-retry.ts`
- Wzór middleware z `wrapModelCall` i sygnałem biegu: `src/middleware/model-attempt-reset.ts:19-33`
- Mapowanie błędów: `src/errors/app-error.ts:108-142`
- Port i adapter metryk: `src/ports/metrics.ts`, `src/adapters/prometheus-metrics.ts`
- Testy ponawiania i fallbacku: `tests/graph/support-agent.test.ts:879-1025`
- Wzór sprawdzeń ręcznych: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Obwód i middleware

#### Automated

- [x] 1.1 Testy obwodu i błędów przechodzą: `npm test -- tests/unit/middleware/circuit-breaker.test.ts tests/unit/errors` — c89f4f5
- [x] 1.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test` — c89f4f5

### Phase 2: Podłączenie do agenta i rdzenia

#### Automated

- [x] 2.1 Testy stosu, agenta, kompozycji, API, metryk i env przechodzą: `npm test -- tests/unit/middleware tests/graph/support-agent.test.ts tests/unit/composition.test.ts tests/unit/api tests/unit/adapters tests/unit/config` — 8cd22cb
- [x] 2.2 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test && npm run test:integration` — 8cd22cb

#### Manual

- [x] 2.3 Atrapa dostawcy zwraca 503, `CIRCUIT_FAILURE_THRESHOLD=2`: dwa `POST /v1/chat` dają 503 po 3 trafieniach w atrapę każde; trzecie daje 503 bez nowego trafienia; `/metrics` ma `circuit_breaker_transitions_total{label="primary",to="open"} 1`, a log wpis `model circuit transition` — reviews/manual-checks.md
- [x] 2.4 Po `CIRCUIT_OPEN_MS` następne żądanie trafia w atrapę (próba), `/metrics` ma przejście `to="half_open"` i drugie `to="open"` — reviews/manual-checks.md
- [x] 2.5 Atrapa wisi, `MODEL_TIMEOUT_MS=1000`: po dwóch żądaniach z `RUN_TIMEOUT` trzecie dostaje od razu 503 `UPSTREAM_UNAVAILABLE` — reviews/manual-checks.md
- [x] 2.6 Rozmowa przez SSE przy otwartym obwodzie: `event: error` z `UPSTREAM_UNAVAILABLE`, bez `event: retry` — reviews/manual-checks.md

### Phase 3: Dokumenty

#### Automated

- [x] 3.1 Bramka repozytorium przechodzi: `npm run typecheck && npm run lint && npm test` — 1b95658
- [x] 3.2 Dokumenty wymieniają zmienne i plik breakera: `grep -l "CIRCUIT_FAILURE_THRESHOLD" README.md .env.example docs/THREAT-MODEL.md` zwraca trzy pliki — 1b95658

#### Manual

- [x] 3.3 Zadanie 11.10, README i `THREAT-MODEL.md` zgadzają się z kodem po fazie 2: predykat porażki, miejsce w stosie, nazwy testów — reviews/manual-checks.md
