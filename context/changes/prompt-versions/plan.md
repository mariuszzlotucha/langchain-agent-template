# Wersje promptów i metadane biegów — plan implementacji

## Overview

Zespół widzi w LangSmith, z jakim modelem, wersją promptu i wersją indeksu szedł każdy bieg agenta obsługi i triage. Eksperyment evali niesie wersje wszystkich promptów, model, wersję indeksu i skrót datasetu. Dzięki temu evale i feedback (S-23) rozróżniają warianty promptu. Rejestr promptów z plikiem blokady pilnuje, żeby zmiana tekstu zawsze podnosiła wersję. Zadanie 11.5 (`docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:501`), wycinek S-14 roadmapy.

## Current State Analysis

- Brak `src/prompts/`. Teksty promptów leżą w swoich modułach i nie mają wersji:
  - agent obsługi: `SUPPORT_SYSTEM_PROMPT` (`src/agents/support/support.prompt.ts:5`), a nie `SUPPORT_BASE_PROMPT` z opisu 11.5;
  - triage: `CLASSIFY_SYSTEM_PROMPT` i `DRAFT_SYSTEM_PROMPT` (`src/graphs/ticket-triage/prompts.ts:30,46`), nieeksportowane, ze wspólnym zdaniem `TICKET_IS_DATA`;
  - multi-query: funkcja `multiQueryPrompt(variants)` (`src/retrieval/query-transforms.ts:12`), tekst zależy od liczby wariantów (`variants: 2` w `src/composition.ts:407`);
  - sędzia evali: `JUDGE_PROMPT` (`evals/evaluators/groundedness.ts:13`).
- `buildSupportRunConfig` (`src/agents/support/run-config.ts:31`) daje `tags: ["agent:support", "tenant:<id>"]` i `metadata: { requestId, tenantId, userIdHash }`. Wywołują go `src/agents/support/stream.ts:70`, `src/agents/support/ask.ts:78`, `src/api/conversations/approvals.service.ts:242` i `evals/target.ts:65`. `stream.ts` i `ask.ts` dostają `spec: env.MODEL` w `deps` od `conversations.service.ts:119` i `chat.service.ts:35`.
- `buildTriageRunConfig` (`src/graphs/ticket-triage/run-config.ts:19`) wywołuje tylko `src/api/tickets/triage.service.ts:178`.
- Multi-query działa w `core.retriever` (`src/retrieval/retriever.ts:37`). Wołają go narzędzie `search_knowledge_base` agenta (`src/tools/search-knowledge-base.tool.ts:45`) i węzeł `draft_reply` triage (`src/graphs/ticket-triage/nodes/draft-reply.ts:40`).
- Agent, oba węzły triage i multi-query używają `MODEL`. Agent ma dodatkowo `FALLBACK_MODEL` (`modelFallbackMiddleware`, `src/middleware/stack.ts:257`). Sędzia evali używa `JUDGE_MODEL`, a `loadEnv` wstawia tam `MODEL`, gdy zmienna jest pusta (`src/config/env.ts:330`).
- `evaluate` w `evals/run-evals.ts:139` nie dostaje `metadata`. Przyjmuje je: `metadata?: KVMap` (`node_modules/langsmith/lib/evaluation/_runner.d.ts:87`; ustalenie 44 w `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:40`).
- `INDEX_VERSION` jest już w `envSchema` (`src/config/env.ts:111`, domyślnie `"v1"`).
- `tests/unit/architecture.test.ts:76` zabrania importu `evals/` i `scripts/` z `src/`.

## Desired End State

- `src/prompts/registry.ts` eksportuje `PROMPTS` (`support`, `multiQuery`, `triageClassify`, `triageDraft`, każdy w wersji 1), `promptTag`, `checkPromptLock`, `buildPromptLock`, typy `PromptDefinition`, `PromptLockEntry`, `RunVersions` oraz `supportRunVersions(env)` i `triageRunVersions(env)`.
- `evals/judge-prompt.ts` eksportuje `JUDGE_PROMPT_DEFINITION` (`id: "groundedness_judge"`, wersja 1).
- `src/prompts/prompts.lock.json` ma pięć wpisów `{ version, sha256 }`. `npm run prompts:lock` go zapisuje. Test jednostkowy kończy się błędem, gdy tekst zmieni się bez podniesienia wersji.
- Każdy bieg agenta obsługi ma `metadata.model`, `metadata.promptVersion = "support@1,multi_query@1"`, `metadata.indexVersion` i tag `prompt:support@1,multi_query@1`. Każdy bieg triage ma `promptVersion = "triage_classify@1,triage_draft@1,multi_query@1"`.
- Eksperyment `npm run evals` ma w LangSmith `metadata: { model, judgeModel, prompts, indexVersion, datasetSha256 }`, gdzie `prompts` zawiera wszystkie pięć tagów.

Weryfikacja: `npm run typecheck && npm run lint && npm test`. Ręcznie: bieg z `LANGSMITH_TRACING=true` i odczyt metadanych z LangSmith.

### Key Discoveries:

- Zmienione metadane i tagi przechodzą do wszystkich biegów potomnych przez config: model, narzędzia i multi-query w retrieverze dziedziczą je po biegu agenta.
- Tagi nie przechodzą przez anonimizator trace'ów (ustalenie 65). `support@1,multi_query@1` to identyfikator, nie dane, więc może być w tagu.
- Metadane przechodzą przez `redactText` poza kluczami z `METADATA_ID_KEYS` (`src/observability/langsmith.ts:24`). Obecne wartości przechodzą bez zmian. `INDEX_VERSION` z samych cyfr (9 albo 13–19) stałoby się `[PHONE]` albo `[CARD]`.
- Próba z `LangChainTracer` potwierdza dziedziczenie: bieg LLM multi-query dostaje metadane i tag. Bieg `retrieve` (`traceable`, `src/retrieval/retriever.ts:54`) dostaje metadane bez tagów. Test jednostkowy tego nie pokryje: `fakeModel().structuredResponse()` nie wywołuje `handleChatModelStart`, a przy `tracingClient` zwykły handler nie widzi biegu multi-query. Zostaje sprawdzenie ręczne.
- Bieg `refund-workflow` (`src/tools/request-refund.tool.ts:113`) ma własny config bez promptu. Zostaje bez zmian.

## What We're NOT Doing

- Nie wersjonujemy promptów 11.8, 11.9, 11.13 i 11.23 (`rerank`, `research`, `summary`, canary). Dopiszą się do rejestru w swoich zadaniach.
- Nie zmieniamy treści żadnego promptu. Wszystkie wersje startują od 1.
- Nie dodajemy metadanych wersji do biegu `refund-workflow`: ten bieg nie używa promptu.
- Nie pobieramy promptów z LangSmith Hub. Teksty zostają w repozytorium.
- Nie dodajemy osobnego kroku CI. Blokadę pilnuje test jednostkowy w `npm test`.
- Skrót obejmuje tylko tekst promptu systemowego. Poza nim zostają: szablon wiadomości sędziego (`judgeInput`), opisy `.describe()` w schematach, opisy narzędzi i stałe komunikaty middleware. Zmiana tych tekstów nie wymusza nowej wersji. `SUPPORT_SYSTEM_PROMPT` wstawia nazwy narzędzi, więc zmiana nazwy narzędzia zmienia skrót.
- Nie sprawdzamy, czy indeks faktycznie używa `INDEX_VERSION`. Przy `PERSISTENCE=memory` (zawsze w evalach, `evals/run-evals.ts:97`) indeks w pamięci ignoruje tę zmienną. `indexVersion` opisuje konfigurację, a nie stan indeksu.
- Flagi rolloutu w metadanych (`metadata.flags`) dochodzą w 11.6 i 11.9.

## Implementation Approach

Faza 1 buduje rejestr bez zmiany zachowania. Teksty zostają w swoich modułach, a rejestr tylko je eksportuje z id i wersją. Prompt sędziego ma definicję po stronie `evals/`, bo `src/` nie importuje `evals/`. Skrypt i test łączą obie listy. Faza 2 wpina wersje w konfiguracje biegów i w eksperyment evali.

Ustalenia z planowania, które zmieniają literę 11.5:
- `promptVersion` wymienia każdy prompt, który może działać w biegu. Bieg agenta i bieg triage wołają ten sam retriever z multi-query, więc oba mają `multi_query`. Bez tego zmiana promptu multi-query nie byłaby widoczna w metadanych biegu. Wartość opisuje konfigurację biegu: bieg bez wyszukiwania albo triage eskalowany regułą też ją dostaje.
- Metadane eksperymentu evali mają `judgeModel`. Model sędziego przesuwa wyniki groundedness tak samo jak jego prompt.
- Prompt sędziego ma wersję i wpis w blokadzie. Zmiana sędziego przesuwa wyniki groundedness, więc musi być widoczna w metadanych eksperymentu.

## Critical Implementation Details

- **Szablon multi-query.** Skrót liczymy z tekstu w rejestrze. Tekst multi-query staje się więc stałą `MULTI_QUERY_PROMPT` z placeholderem `{variants}`, a `createMultiQueryTransform` podstawia liczbę wariantów przy wywołaniu. Wynik dla `variants: 2` musi być identyczny jak dziś. Test porównuje go z obecnym tekstem.
- **Znaczenie pola `model`.** `metadata.model` to model skonfigurowany w `MODEL`, a nie model, który odpowiedział. Gdy odpowiada `FALLBACK_MODEL`, faktyczny model widać w `ls_model_name` biegu LLM. `RunVersions` nie dostaje pola na fallback: kontrakt z 11.5 i 11.16 zostaje.
- **Kolejność komunikatów `checkPromptLock`** jest kontraktem z 11.5: brak wpisu, potem zmieniony skrót przy tej samej wersji, potem inna wersja, a na końcu wpis bez promptu. Wpis bez promptu idzie po promptach, w kolejności kluczy pliku.
- **Odmowa przy niższej wersji.** `buildPromptLock` odmawia, gdy wersja w rejestrze jest niższa niż w pliku, komunikatem `${id}: wersja ${version} jest niższa niż ${lockVersion} w prompts.lock.json. Wersja może tylko rosnąć`. `checkPromptLock` zgłasza ten przypadek komunikatem 3 (kontrakt 11.5 zostaje). Dokładną przyczynę podaje `npm run prompts:lock`.

## Faza 1: Rejestr promptów i blokada

### Overview

Rejestr z wersjami, tag `id@version`, sprawdzenie blokady, skrypt `prompts:lock` i plik blokady. Zachowanie aplikacji się nie zmienia.

### Changes Required:

#### 1. Teksty promptów eksportowane ze swoich modułów

**File**: `src/graphs/ticket-triage/prompts.ts`, `src/retrieval/query-transforms.ts`, `evals/evaluators/groundedness.ts`

**Intent**: Rejestr potrzebuje dostępu do każdego tekstu. Triage eksportuje `TRIAGE_CLASSIFY_PROMPT` i `TRIAGE_DRAFT_PROMPT` (zmiana nazw z `CLASSIFY_SYSTEM_PROMPT` i `DRAFT_SYSTEM_PROMPT`). Multi-query dostaje stałą `MULTI_QUERY_PROMPT` z placeholderem `{variants}`. Sędzia eksportuje `JUDGE_PROMPT`.

**Contract**: `export const TRIAGE_CLASSIFY_PROMPT: string`, `export const TRIAGE_DRAFT_PROMPT: string`, `export const MULTI_QUERY_PROMPT: string` (zawiera `{variants}` dokładnie raz), `export const JUDGE_PROMPT: string`. Wiadomości wysyłane do modelu się nie zmieniają.

#### 2. Rejestr

**File**: `src/prompts/registry.ts` (nowy)

**Intent**: Jedno miejsce z id i wersją każdego promptu produkcyjnego, tag do metadanych i porównanie z blokadą.

**Contract**:

```ts
interface PromptDefinition { id: string; version: number; text: string }
const PROMPTS: Readonly<{ support; multiQuery; triageClassify; triageDraft }>; // ids: "support", "multi_query", "triage_classify", "triage_draft"; version 1
function promptTag(prompt: Pick<PromptDefinition, "id" | "version">): string; // `${id}@${version}`
interface PromptLockEntry { version: number; sha256: string }
function promptSha256(text: string): string; // SHA-256 hex of UTF-8 text
function checkPromptLock(prompts: readonly PromptDefinition[], lock: Readonly<Record<string, PromptLockEntry>>): string[];
type PromptLockResult = { ok: true; content: string } | { ok: false; errors: string[] };
function buildPromptLock(prompts: readonly PromptDefinition[], lock: Readonly<Record<string, PromptLockEntry>>): PromptLockResult;
```

`support.text` to `SUPPORT_SYSTEM_PROMPT`. `checkPromptLock` zwraca komunikaty z 11.5 w kolejności opisanej w Critical Implementation Details. Pusta lista oznacza zgodność.

`buildPromptLock` zwraca treść nowego pliku blokady albo listę odmów. Odmawia, gdy tekst zmienił się przy tej samej wersji (komunikat 2 z 11.5) albo gdy wersja jest niższa niż w pliku. Treść ma klucze posortowane alfabetycznie, wcięcie 2 spacji i nową linię na końcu. Wpis bez promptu nie trafia do nowej treści. Pusta blokada (`{}`) to pierwszy zapis.

#### 3. Definicja sędziego

**File**: `evals/judge-prompt.ts` (nowy)

**Intent**: Wersja promptu sędziego poza `src/`, bo `src/` nie importuje `evals/`.

**Contract**: `export const JUDGE_PROMPT_DEFINITION: PromptDefinition` (`id: "groundedness_judge"`, `version: 1`, `text: JUDGE_PROMPT`) i `export const ALL_PROMPTS: readonly PromptDefinition[]`, czyli `[...Object.values(PROMPTS), JUDGE_PROMPT_DEFINITION]`.

#### 4. Skrypt i plik blokady

**File**: `scripts/prompts-lock.ts` (nowy), `src/prompts/prompts.lock.json` (nowy, generowany), `package.json`

**Intent**: `npm run prompts:lock` zapisuje blokadę z `ALL_PROMPTS`. Odmawia, gdy tekst zmienił się bez nowej wersji albo gdy wersja jest niższa niż w pliku.

**Contract**: skrypt `"prompts:lock": "tsx scripts/prompts-lock.ts"`. Skrypt jest tylko runnerem, tak jak pozostałe skrypty repozytorium nad czystymi modułami (`evals/sync-plan.ts`, `scripts/redact-keys.ts`). Czyta plik blokady (brak pliku to `{}`), woła `buildPromptLock(ALL_PROMPTS, lock)`, zapisuje `content` albo wypisuje `errors` na stderr z kodem wyjścia 1. Kończy się `await main()`, bez strażnika `import.meta.url`. Żaden test nie importuje skryptu.

#### 5. Testy

**File**: `tests/unit/prompts/registry.test.ts` (nowy), `tests/unit/retrieval/query-transforms.test.ts` (istniejący albo nowy)

**Intent**: Najpierw FAIL, potem PASS. Plik blokady generujemy `npm run prompts:lock` po napisaniu rejestru, przed etapem PASS: test zgodności repozytorium przechodzi dopiero z plikiem. Wiersz 1.2 sprawdza potem pięć wpisów i brak zmian przy drugim uruchomieniu.

**Contract**: przypadki testowe:
- repozytorium: `checkPromptLock(ALL_PROMPTS, lock)` daje `[]`, gdzie `lock` to `src/prompts/prompts.lock.json`;
- każdy z czterech komunikatów na danych z testu i ich kolejność przy kilku błędach naraz;
- `promptTag({ id: "support", version: 1 })` daje `"support@1"`;
- id w `ALL_PROMPTS` są unikalne;
- `buildPromptLock`: odmowa przy zmianie tekstu bez wersji i przy wersji niższej niż w pliku; pusta blokada daje pięć wpisów; wpis bez promptu znika z nowej treści; klucze posortowane, wcięcie 2 spacji, nowa linia na końcu; blokada zbudowana z własnego wyniku daje identyczną treść;
- prompt systemowy multi-query dla `variants: 2` jest identyczny jak dziś.

### Success Criteria:

#### Automated Verification:

- Testy rejestru i blokady najpierw nie przechodzą, potem przechodzą: `npm test -- tests/unit/prompts`
- `npm run prompts:lock` tworzy `src/prompts/prompts.lock.json` z pięcioma wpisami, a drugie uruchomienie nie zmienia pliku
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Zmiana jednego słowa w `TRIAGE_DRAFT_PROMPT` bez podniesienia wersji: `npm test` i `npm run prompts:lock` kończą się błędem z komunikatem `triage_draft: tekst się zmienił, a wersja nadal 1. Podnieś wersję`. Po cofnięciu zmiany oba przechodzą.

---

## Faza 2: Wersje w metadanych biegów

### Overview

Konfiguracje biegów agenta i triage dostają wersje. Eksperyment evali dostaje metadane z wersjami i skrótem datasetu.

### Changes Required:

#### 1. Wersje biegu z env

**File**: `src/prompts/registry.ts`

**Intent**: Jedna funkcja na rodzaj biegu, żeby wszystkie miejsca wywołania podawały to samo.

**Contract**:

```ts
interface RunVersions { model: string; prompt: string; index: string }
function supportRunVersions(env: Pick<Env, "MODEL" | "INDEX_VERSION">): RunVersions; // prompt "support@1,multi_query@1"
function triageRunVersions(env: Pick<Env, "MODEL" | "INDEX_VERSION">): RunVersions;  // prompt "triage_classify@1,triage_draft@1,multi_query@1"
```

#### 2. Konfiguracje biegów

**File**: `src/agents/support/run-config.ts`, `src/graphs/ticket-triage/run-config.ts`

**Intent**: Wersje trafiają do metadanych i tagów biegu, a stąd do każdego biegu potomnego w LangSmith.

**Contract**: oba inputy dostają `versions: RunVersions`. Dochodzi tag `prompt:${versions.prompt}`, a do metadanych `{ model: versions.model, promptVersion: versions.prompt, indexVersion: versions.index }`. Istniejące pola zostają. Komentarze opisujące zawartość metadanych i tagów trzeba uzupełnić. Komentarz przy `model` mówi, że to model skonfigurowany, a faktyczny jest w `ls_model_name` biegu LLM.

#### 3. Miejsca wywołania

**File**: `src/agents/support/stream.ts`, `src/agents/support/ask.ts`, `src/api/conversations/conversations.service.ts`, `src/api/chat/chat.service.ts`, `src/api/conversations/approvals.service.ts`, `src/api/tickets/triage.service.ts`, `evals/target.ts`

**Intent**: Każdy bieg dostaje wersje z env.

**Contract**: `AskSupportAgentDeps` i zależności `streamSupportAgent` dostają `versions: RunVersions`. Serwisy podają `supportRunVersions(env)` albo `triageRunVersions(env)`, tak jak dziś podają `spec: env.MODEL`. `createEvalTarget` podaje `supportRunVersions(core.env)`.

#### 4. Metadane eksperymentu evali

**File**: `evals/dataset-version.ts` (nowy), `evals/run-evals.ts`

**Intent**: Eksperyment w LangSmith mówi, z jakim modelem, promptami, indeksem i datasetem był liczony.

**Contract**: `datasetSha256(path: string | URL): Promise<string>` zwraca SHA-256 hex bajtów pliku (`DATASET_FILE` to `URL`, `evals/run-evals.ts:41`). `evaluate` dostaje `metadata: { model: env.MODEL, judgeModel: env.JUDGE_MODEL, prompts: ALL_PROMPTS.map(promptTag), indexVersion: env.INDEX_VERSION, datasetSha256 }`, gdzie skrót liczymy z `DATASET_FILE`. Budowę obiektu metadanych trzymamy w czystej funkcji `experimentMetadata(env, datasetSha256)` w `evals/dataset-version.ts`, którą sprawdza test.

#### 5. Testy

**File**: `tests/unit/agents/run-config.test.ts`, `tests/unit/graphs/triage-run-config.test.ts`, `tests/unit/prompts/registry.test.ts`, `tests/unit/evals/dataset-version.test.ts` (nowy: `datasetSha256` i `experimentMetadata`) oraz testy z literałami `deps`, które dostają pole `versions`: `tests/unit/agents/ask.test.ts` (`:129,329,410,435,454,672,721`), `tests/unit/agents/support-stream.test.ts:104`, `tests/unit/models/provider-timeouts.test.ts:83`, `tests/graph/support-agent.test.ts:566`, `tests/integration/core-persistence.test.ts:35`, `tests/integration/refund-approval-postgres.test.ts:85`

**Intent**: Najpierw FAIL, potem PASS. Polecenie z wiersza 2.1 uruchamia dwa pliki run-config. Pozostałe nowe i zmienione testy sprawdza bramka z wiersza 2.2.

**Contract**: przypadki testowe:
- `buildSupportRunConfig(…).metadata` pasuje do `{ model: "openai:gpt-4.1-mini", promptVersion: "support@1,multi_query@1", indexVersion: "v1" }`, a `tags` zawiera `"prompt:support@1,multi_query@1"`. Istniejący test kluczy `ls_*` i `langgraph_*` nadal przechodzi.
- `buildTriageRunConfig(…)` ma `promptVersion: "triage_classify@1,triage_draft@1,multi_query@1"` i tag `prompt:triage_classify@1,triage_draft@1,multi_query@1`.
- Asercje dokładne do zmiany: `run-config.test.ts:17` (`toEqual` metadanych) i `:35-37` (tablica `tags`), `triage-run-config.test.ts:10-26` (`toEqual` całego configu). `tests/unit/tools/request-refund.test.ts:107-114` zostaje bez zmian, bo bieg `refund-workflow` nie dostaje wersji.
- `supportRunVersions` i `triageRunVersions` dla `testEnv()`.
- `datasetSha256` na pliku tymczasowym daje znany skrót.
- metadane eksperymentu zawierają pięć tagów promptów, `model`, `judgeModel`, `indexVersion` i `datasetSha256`. Przy ustawionym `JUDGE_MODEL` pole `judgeModel` różni się od `model`.
- Test agenta z `RecordingCallbackHandler` sprawdza, że bieg modelu w biegu agenta dostaje w `metadata` pole `promptVersion` (rozszerzenie asercji z `tests/unit/agents/ask.test.ts:318-349`). Biegu multi-query ten test nie obejmuje: sprawdza go krok ręczny.

#### 6. Opis zadania 11.5

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` (zadanie 11.5, `:501-547`, i zadanie 11.16, `:1310`)

**Intent**: Opis zadania zgadza się z kodem po tej zmianie, żeby kolejne zadania etapu 11 budowały na prawdziwym kontrakcie.

**Contract**: edycje:
- `SUPPORT_BASE_PROMPT` zmienia się w `SUPPORT_SYSTEM_PROMPT`;
- lista plików: dochodzą `src/api/chat/chat.service.ts`, `src/agents/support/ask.ts`, `src/agents/support/stream.ts`, `evals/judge-prompt.ts` i `evals/evaluators/groundedness.ts`, a `classify.ts` i `draft-reply.ts` zastępuje `src/graphs/ticket-triage/prompts.ts`;
- `MULTI_QUERY_PROMPT` to stała z placeholderem `{variants}`;
- `promptVersion` agenta to `support@N,multi_query@N`, a triage `triage_classify@N,triage_draft@N,multi_query@N`, także w oczekiwanych wartościach testów i w tagu `prompt:…`;
- serwisy i target evali podają `supportRunVersions(env)` albo `triageRunVersions(env)` zamiast `promptTag(PROMPTS.support)`;
- blokada ma pięć wpisów: dochodzi sędzia `groundedness_judge` i lista `ALL_PROMPTS`;
- `buildPromptLock` w rejestrze i komunikat odmowy przy niższej wersji;
- metadane `evaluate`: `ALL_PROMPTS.map(promptTag)` i `judgeModel`;
- `datasetSha256(path: string | URL)`;
- `metadata.model` to model skonfigurowany, faktyczny jest w `ls_model_name`;
- 11.16: filtr po `metadata.promptVersion` używa operatora „zawiera”, bo wartość wymienia kilka promptów.

#### 7. Anonimizator metadanych

**File**: `src/observability/langsmith.ts`, `tests/unit/observability/langsmith.test.ts`

**Intent**: Pola wersji trafiają do LangSmith bez maskowania, żeby filtr po nich zawsze działał. To etykiety z konfiguracji, bez danych osobowych.

**Contract**: `METADATA_ID_KEYS` dostaje `model`, `promptVersion` i `indexVersion`. Komentarz przy stałej opisuje obie grupy kluczy: identyfikatory i etykiety wersji. Test: `anonymizeTraceMetadata` zostawia `indexVersion: "202612071"` bez zmian, a ten sam ciąg pod innym kluczem nadal zamienia na `[PHONE]`. Test najpierw nie przechodzi, potem przechodzi.

### Success Criteria:

#### Automated Verification:

- Nowe i zmienione testy najpierw nie przechodzą, potem przechodzą: `npm test -- tests/unit/agents/run-config.test.ts tests/unit/graphs/triage-run-config.test.ts`
- Bramka: `npm run typecheck && npm run lint && npm test`
- `npm run test:integration` przechodzi, bo serwisy z Postgresem dostają nowe pole konfiguracji

#### Manual Verification:

- Aplikacja z `LANGSMITH_TRACING=true` i prawdziwym modelem: jedno żądanie `curl` do `/chat` z pytaniem, które uruchamia wyszukiwanie, i jedno do triage ze szkicem odpowiedzi. W LangSmith bieg `support-agent`, jego bieg modelu i bieg `ticket-triage` mają `model`, `promptVersion` i `indexVersion` oraz tag `prompt:…`. To samo ma bieg LLM multi-query pod biegiem `retrieve`, w agencie i w triage. Sam bieg `retrieve` ma metadane bez tagu.
- `npm run evals`: eksperyment w LangSmith ma `metadata` z `model`, `judgeModel`, `prompts` (5 tagów), `indexVersion` i `datasetSha256`.
- Opis zadania 11.5 w `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` uwzględnia ustalenia: `SUPPORT_SYSTEM_PROMPT`, `promptVersion` agenta i triage z `multi_query`, sędzia `groundedness_judge`, `judgeModel` w metadanych evali, `supportRunVersions` i `triageRunVersions`.

---

## Testing Strategy

### Unit Tests:

- Rejestr: tag, unikalność id, zgodność repozytorium z blokadą, cztery komunikaty i ich kolejność.
- `buildPromptLock`: odmowy i format pliku, bez uruchamiania procesu.
- Multi-query: tekst dla `variants: 2` bez zmian.
- Konfiguracje biegów agenta i triage: metadane i tagi z wersjami.
- Anonimizator metadanych: pola wersji bez maskowania.
- Evale: `datasetSha256` i obiekt metadanych eksperymentu.
- Wszystko bez sieci i kluczy (`fakeModel()`, `testEnv()`).

### Integration Tests:

- Istniejące `npm run test:integration` przechodzą po dodaniu `versions` do zależności serwisów.

### Manual Testing Steps:

1. W `TRIAGE_DRAFT_PROMPT` zmień jedno słowo. Uruchom `npm test` i `npm run prompts:lock`. Oczekiwany wynik: oba kończą się błędem z komunikatem o niezmienionej wersji. Cofnij zmianę.
2. Uruchom aplikację z `LANGSMITH_TRACING=true`. Wyślij `curl` na `POST /chat` i na trasę triage. Pytanie do `/chat` ma uruchomić wyszukiwanie, a zgłoszenie triage ma dojść do szkicu odpowiedzi. W LangSmith sprawdź metadane i tagi biegów `support-agent`, ich biegu modelu i `ticket-triage` oraz biegu LLM multi-query pod `retrieve` w obu trace'ach. Bieg `retrieve` ma mieć metadane bez tagu.
3. Uruchom `npm run evals` i sprawdź metadane eksperymentu w LangSmith.
4. Wyniki zapisz w `context/changes/prompt-versions/reviews/manual-checks.md`.

## Performance Considerations

Skróty SHA-256 liczy tylko skrypt, test i runner evali. Aplikacja ich nie liczy. Metadane biegu rosną o trzy krótkie pola.

## Migration Notes

Bez migracji danych. Biegi sprzed zmiany nie mają `promptVersion`, więc filtr w LangSmith je pomija.

## References

- Zadanie: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:501` (11.5); ustalenie 44 w tym samym pliku, `:40` (`evaluate` z `metadata`); ustalenie 65 w `docs/plan-implementacji/ustalenia.md:42` (tagi poza anonimizatorem)
- Roadmapa: `context/foundation/roadmap.md`, S-14
- Następne użycia rejestru: zadania 11.8, 11.9, 11.13, 11.16 (filtr `metadata.promptVersion`) i 11.23
- Wzorzec konfiguracji biegu: `src/agents/support/run-config.ts:31`, `src/graphs/ticket-triage/run-config.ts:19`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Rejestr promptów i blokada

#### Automated

- [x] 1.1 Testy rejestru i blokady najpierw nie przechodzą, potem przechodzą: `npm test -- tests/unit/prompts` — 967c6b9
- [x] 1.2 `npm run prompts:lock` tworzy `src/prompts/prompts.lock.json` z pięcioma wpisami, a drugie uruchomienie nie zmienia pliku — 967c6b9
- [x] 1.3 Bramka: `npm run typecheck && npm run lint && npm test` — 967c6b9

#### Manual

- [x] 1.4 Zmiana tekstu `TRIAGE_DRAFT_PROMPT` bez wersji: `npm test` i `npm run prompts:lock` kończą się błędem z komunikatem o niezmienionej wersji — `reviews/manual-checks.md`

### Phase 2: Wersje w metadanych biegów

#### Automated

- [x] 2.1 Nowe i zmienione testy najpierw nie przechodzą, potem przechodzą: `npm test -- tests/unit/agents/run-config.test.ts tests/unit/graphs/triage-run-config.test.ts` — e298344
- [x] 2.2 Bramka: `npm run typecheck && npm run lint && npm test` — e298344
- [x] 2.3 `npm run test:integration` przechodzi — e298344

#### Manual

- [ ] 2.4 Biegi `support-agent`, ich bieg modelu i `ticket-triage` w LangSmith mają `model`, `promptVersion`, `indexVersion` i tag `prompt:…`
- [ ] 2.5 Eksperyment `npm run evals` ma `metadata` z `model`, `judgeModel`, `prompts` (5 tagów), `indexVersion` i `datasetSha256`
- [x] 2.6 Opis zadania 11.5 uwzględnia ustalenia z planowania — `reviews/manual-checks.md`
