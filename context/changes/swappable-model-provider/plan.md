# Wymienny dostawca modelu (F-02, etap 2 planu alternatywnego) Implementation Plan

## Overview

Model czatu i model embeddingów wybiera `.env` w formacie `<dostawca>:<model>`. Kod tego nie zakłada. Obsługiwani dostawcy to `openai`, `anthropic` i `openrouter`. `loadEnv` wymaga klucza tylko dla dostawców użytych w zmiennych modeli. Pakiety dostawców importuje wyłącznie `src/models/`. `createCore` buduje modele i embeddingi. Skrypt `npm run model:check` sprawdza je na prawdziwym dostawcy, zanim w S-01 pojawi się endpoint czatu.

## Current State Analysis

- `src/config/env.ts:30-33` daje `MODEL`, `SUMMARY_MODEL` i `JUDGE_MODEL` domyślne wartości `openai:…`. `src/config/env.ts:47-53` wymaga `OPENAI_API_KEY` zawsze poza `NODE_ENV=test`.
- `EMBEDDING_MODEL` (`src/config/env.ts:38`) to goła nazwa `text-embedding-3-small`, bez dostawcy. `EMBEDDING_DIMENSIONS` ma domyślną wartość `1536`.
- `MODEL_PATTERN` (`src/config/env.ts:4`) sprawdza tylko kształt `provider:model`, nie dostawcę.
- `src/models/` jest pusty (`.gitkeep`). `Core` (`src/composition.ts:9-13`) ma tylko `env`, `logger` i `close()`.
- Zainstalowany jest tylko pakiet dostawcy `@langchain/openai` (1.8.6 po podbiciu wersji 2026-12-03, razem z `@langchain/core` 1.5.2 i `langchain` 1.6.10).
- `SECRET_KEYS` w `src/config/startup-summary.ts:3-8` zna tylko `OPENAI_API_KEY` spośród kluczy modeli.
- `ARCHITECTURE_RULES` (`tests/support/import-graph.ts:15-32`) nie ogranicza importów pakietów dostawców.
- Zadanie 1.1 głównego planu (`docs/PLAN-IMPLEMENTACJI.md:430-462`) opisuje `createChatModel` na `initChatModel`, a `createEmbeddings` na sztywno jako `OpenAIEmbeddings`. Zadanie 1.3 (`docs/PLAN-IMPLEMENTACJI.md:521-533`) opisuje `CoreModels`.

## Desired End State

- `.env` z `MODEL=anthropic:<model>`, `EMBEDDING_MODEL=openai:text-embedding-3-small`, `ANTHROPIC_API_KEY` i `OPENAI_API_KEY` startuje aplikację. Brak `OPENROUTER_API_KEY` nie przeszkadza.
- Ten sam `.env` bez `ANTHROPIC_API_KEY` kończy start błędem `ANTHROPIC_API_KEY: is required for provider anthropic`.
- `MODEL=foo:bar` daje błąd o nieznanym dostawcy. `EMBEDDING_MODEL=anthropic:x` daje błąd, że dostawca nie ma embeddingów. Brak `MODEL`, `EMBEDDING_MODEL` albo `EMBEDDING_DIMENSIONS` daje `is required`.
- Puste `SUMMARY_MODEL` i `JUDGE_MODEL` przyjmują wartość `MODEL`. Podsumowanie konfiguracji przy starcie pokazuje już rozwiązane wartości.
- `npm run model:check` wypisuje odpowiedź modelu `MODEL` i długość wektora embeddingu. Kończy się kodem 0, gdy długość równa się `EMBEDDING_DIMENSIONS`.
- Poza `src/models/` w `src/` nie ma importu `@langchain/openai`, `@langchain/anthropic` ani `@langchain/openrouter`.
- `npm run typecheck && npm run lint` przechodzi.

### Key Discoveries:

- `initChatModel` sam dynamicznie importuje pakiet dostawcy według `MODEL_PROVIDER_CONFIG` (`node_modules/langchain/dist/chat_models/universal.d.ts:16-103`). Zna `openai` i `anthropic`, **nie zna `openrouter`**.
- Peer dependencies sprawdzone przez `npm view` 2026-12-03, po podbiciu `@langchain/core` do 1.5.2:
  - `@langchain/anthropic` 1.6.7 (najnowsza) wymaga `@langchain/core ^1.5.1`, więc pasuje.
  - `@langchain/openrouter@0.4.27` (najnowsza) zależy dokładnie od `@langchain/openai` 1.8.6, czyli od przypiętej wersji. Peer to `@langchain/core ^1.0.0`.
- `ChatOpenRouter` (sprawdzone na `@langchain/openrouter@0.4.25`, `dist/chat_models/types.d.ts`; po instalacji 0.4.27 potwierdź w d.ts):
  - ma pola `model`, `apiKey`, `baseURL`, `siteUrl` i `siteName`, a `maxRetries` dziedziczy z `BaseChatModelParams`;
  - **nie ma pola `timeout`** w konstruktorze;
  - pakiet nie ma klasy embeddingów.
- OpenRouter udostępnia embeddingi przez API zgodne z OpenAI. `GET https://openrouter.ai/api/v1/embeddings/models` zwraca między innymi `openai/text-embedding-3-small` (sprawdzone 2026-12-03). `OpenAIEmbeddings` z `configuration.baseURL` wystarczy.
- Anthropic nie ma API embeddingów.
- `buildStartupSummary` przechodzi po `envSchema.shape` (`src/config/startup-summary.ts:23`). Schemat musi zostać `ZodObject`: `.transform()` na całym obiekcie zgubiłby `.shape`. Domyślne `SUMMARY_MODEL` i `JUDGE_MODEL` trzeba więc rozwiązać w `loadEnv` po parsowaniu.

## What We're NOT Doing

- Brak testów. Nie piszemy ich i nie uruchamiamy (decyzja z 2026-12-03, M-1). Istniejące `tests/unit/config/*.test.ts` przestaną odpowiadać nowemu schematowi, np. wymagany `MODEL`. Nie poprawiamy ich. Aktualizujemy tylko `tests/support/test-env.ts`, bo typecheck obejmuje `tests/`.
- Nie sprawdzamy drugiego dostawcy (decyzja z 2026-12-03). `model:check` przechodzi na jednym, wybranym w `.env`.
- Bez Google, Ollamy i innych dostawców. Kolejny dostawca to jeden wpis w rejestrze plus pakiet.
- Bez `FALLBACK_MODEL` w stosie middleware (S-10). Pole `models.fallback` tylko powstaje.
- Bez endpointu czatu (S-01) i bez migracji wektorów (S-05).
- Bez funkcji OpenRoutera ponad podstawowe: routing, `provider`, `siteUrl` i `siteName` zostają na domyślnych wartościach.
- Bez zmian w strukturze `docs/PLAN-IMPLEMENTACJI.md` poza Tech Stack i zadaniem 1.1 (patrz Phase 1, punkt 7).

## Implementation Approach

Rejestr dostawców w `src/models/providers.ts` jest jedynym miejscem, które zna listę dostawców. To czyste dane bez importów pakietów. Dla każdego dostawcy podaje nazwę zmiennej z kluczem i to, czy dostawca ma embeddingi. `env.ts` korzysta z rejestru przy walidacji, a fabryki przy tworzeniu klas. Pakiety dostawców importują tylko fabryki w `src/models/`. Pilnuje tego nowa reguła w `ARCHITECTURE_RULES`.

Czat: `openai` i `anthropic` idą przez `initChatModel`. Ma on już mapowanie dostawca → pakiet. `openrouter` idzie przez `new ChatOpenRouter`. Embeddingi: `openai` i `openrouter` idą przez `OpenAIEmbeddings`, a OpenRouter dostaje dodatkowo `baseURL`.

## Critical Implementation Details

- **Timeout u OpenRoutera.** `ChatOpenRouter` nie przyjmuje `timeout` w konstruktorze. Po instalacji sprawdź `node_modules/@langchain/openrouter/dist/chat_models/*.d.ts`. Jeśli nadal nie ma pola, `createChatModel` nie ustawia timeoutu dla tego dostawcy. Opisz to w komentarzu przy gałęzi i w tabeli ustaleń planu głównego. Do czasu S-10 bieg ogranicza `RUN_TIMEOUT_MS` przez `signal`. Nie owijaj modelu w `withConfig`: zwraca `RunnableBinding`, a nie `BaseChatModel`.
- **Timeout u Anthropic.** Po instalacji sprawdź w `node_modules/@langchain/anthropic/dist/chat_models.d.ts`, czy `ChatAnthropic` przyjmuje `timeout` z `initChatModel` (milisekundy, jak u OpenAI) czy przez `clientOptions.timeout`. Fabryka ma przekazać `timeoutMs` właściwą drogą. Wynik wpisz do tabeli „Ustalenia z weryfikacji” w `docs/PLAN-IMPLEMENTACJI.md`.
- **Kolejność instalacji.** Instaluj z `--save-exact` w podanych wersjach. Po instalacji `npm ls @langchain/openai @langchain/core` ma pokazać po jednej wersji. Druga kopia zepsuje `instanceof` między pakietami.

## Phase 1: Konfiguracja, fabryki modeli i core

### Overview

Wszystko, co sprawia, że dostawcę wybiera `.env`: rejestr, walidacja, fabryki, pola w `Core`, reguła architektury i dopiski w dokumentacji.

### Changes Required:

#### 1. Pakiety dostawców

**File**: `package.json`, `package-lock.json`

**Intent**: Dodaj pakiety dla Anthropic i OpenRouter w wersjach zgodnych z przypiętym `@langchain/core` 1.5.2 i `@langchain/openai` 1.8.6.

**Contract**: `npm install --save-exact @langchain/anthropic@1.6.7 @langchain/openrouter@0.4.27`. Bez `npm audit fix --force`.

#### 2. Rejestr dostawców

**File**: `src/models/providers.ts` (nowy)

**Intent**: Jedno miejsce z listą dostawców, z którego korzystają walidacja `.env` i fabryki. Plik bez importów pakietów LangChain, żeby `src/config/` mógł go importować.

**Contract**:
- `MODEL_PROVIDERS` to obiekt `as const` z kluczami `openai`, `anthropic` i `openrouter`. Każdy wpis to `{ apiKeyVar: "OPENAI_API_KEY" | "ANTHROPIC_API_KEY" | "OPENROUTER_API_KEY"; embeddings: boolean }`. `anthropic.embeddings` ma wartość `false`.
- `type ModelProvider = keyof typeof MODEL_PROVIDERS`.
- `parseModelSpec(spec: string): { provider: ModelProvider; model: string }` dzieli spec na pierwszym `:`, więc `openrouter:anthropic/claude-sonnet-4.5` daje `model: "anthropic/claude-sonnet-4.5"`. Dla nieznanego dostawcy rzuca `Error`.
- `isModelProvider(name: string): name is ModelProvider`.
- `OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"`.

#### 3. Walidacja `.env`

**File**: `src/config/env.ts`

**Intent**: Usuń założenie o OpenAI. `MODEL` staje się wymagany, a pozostałe modele domyślnie przejmują jego wartość. Klucz jest wymagany tylko dla dostawców, których naprawdę używamy.

**Contract**:
- `MODEL`: `model()` bez `.default`, czyli wymagany.
- `SUMMARY_MODEL`, `JUDGE_MODEL`: `model().optional()`. `loadEnv` po udanym parsowaniu wstawia `MODEL` w miejsce brakujących.
- Eksportowany typ `Env` ma `SUMMARY_MODEL: string` i `JUDGE_MODEL: string`, nie opcjonalne. Wyprowadź go jako `Omit<z.output<typeof envSchema>, "SUMMARY_MODEL" | "JUDGE_MODEL"> & { SUMMARY_MODEL: string; JUDGE_MODEL: string }`.
- `FALLBACK_MODEL` bez zmian, opcjonalny.
- `EMBEDDING_MODEL`: `model()` bez `.default`, wymagany, w formacie `<dostawca>:<model>`.
- `EMBEDDING_DIMENSIONS`: `int(256, 3072)` bez `.default`, wymagany.
- Nowe pola `ANTHROPIC_API_KEY` i `OPENROUTER_API_KEY`: `variable(z.string().optional())`, tak jak `OPENAI_API_KEY`.
- `superRefine` zastępuje regułę `OPENAI_API_KEY` trzema sprawdzeniami:
  1. Dla każdej ustawionej zmiennej z listy `MODEL`, `SUMMARY_MODEL`, `FALLBACK_MODEL`, `JUDGE_MODEL`, `EMBEDDING_MODEL`: prefiks spoza rejestru daje issue na tej zmiennej z komunikatem `has unknown provider; use one of openai, anthropic, openrouter`. Listę zbuduj z `Object.keys(MODEL_PROVIDERS)`.
  2. Dostawca `EMBEDDING_MODEL` z `embeddings: false` daje issue `provider has no embeddings; use one of openai, openrouter`.
  3. Poza `NODE_ENV=test`: dla każdego użytego dostawcy brak `env[apiKeyVar]` daje issue na ścieżce `apiKeyVar` z komunikatem `is required for provider <dostawca>`. Jeden komunikat na zmienną klucza, bez powtórzeń.
- Pusty `SUMMARY_MODEL` liczy się jako `MODEL`. Sprawdzenia 1 i 3 wystarczy więc zrobić na ustawionych zmiennych.
- Nazwa dostawcy w komunikacie pochodzi z rejestru, nie z wejścia. Nieznany prefiks nie trafia do komunikatu, zgodnie z zasadą z `describeIssue`.
- Komentarz przy `MODEL_PATTERN` mówi o formacie `<dostawca>:<model>`, nie o `initChatModel`.

#### 4. Podsumowanie startu

**File**: `src/config/startup-summary.ts`

**Intent**: Nowe klucze to sekrety. Podsumowanie pokazuje `set` albo `missing`, nigdy wartość.

**Contract**: `SECRET_KEYS` zawiera dodatkowo `ANTHROPIC_API_KEY` i `OPENROUTER_API_KEY`. `SUMMARY_MODEL` i `JUDGE_MODEL` pokazują wartość rozwiązaną przez `loadEnv`.

#### 5. Fabryki modeli

**File**: `src/models/create-chat-model.ts`, `src/models/create-embeddings.ts` (nowe)

**Intent**: Jedyne miejsce, które tworzy klasy dostawców. Reszta kodu dostaje `BaseChatModel` i `EmbeddingsInterface` z `@langchain/core`.

**Contract**:
- `interface ChatModelOptions { timeoutMs: number; maxRetries: number; apiKey?: string; temperature?: number }`.
- `createChatModel(spec: string, options: ChatModelOptions): Promise<BaseChatModel>`:
  - `openai`, `anthropic`: `initChatModel(spec, { timeout, maxRetries, temperature, apiKey })`. Jednostkę i drogę timeoutu sprawdź według Critical Implementation Details.
  - `openrouter`: `new ChatOpenRouter({ model, apiKey, maxRetries, temperature })`.
- `createEmbeddings(spec: string, options: { dimensions: number; apiKey?: string }): EmbeddingsInterface`:
  - `openai`: `new OpenAIEmbeddings({ model, dimensions, apiKey })`.
  - `openrouter`: to samo z `configuration: { baseURL: OPENROUTER_BASE_URL }`.
  - Dostawca bez embeddingów: `Error`. Nie powinno się zdarzyć, bo pilnuje tego `loadEnv`.
- Klucz bierze wywołujący z `env[MODEL_PROVIDERS[provider].apiKeyVar]`. Fabryki nie czytają `process.env`.
- Pomocnik `apiKeyFor(env: Env, spec: string): string | undefined` w `src/models/providers.ts` albo w `src/models/index.ts`. Jest to jedno wywołanie, więc nie trzeba osobnego pliku.

#### 6. Modele w core

**File**: `src/composition.ts`

**Intent**: `createCore` buduje modele i embeddingi z `env`, tak jak w zadaniu 1.3 głównego planu. Kolejne wycinki biorą je z `core`, a nie tworzą własnych.

**Contract**:
- `interface CoreModels { agent: BaseChatModel; utility: BaseChatModel; summary: BaseChatModel; fallback: BaseChatModel | null }`.
- `Core` dostaje pola `models: CoreModels` i `embeddings: EmbeddingsInterface`.
- `CoreOverrides` dostaje pola `models?: Partial<CoreModels>` i `embeddings?: EmbeddingsInterface`.
- `agent` = `MODEL` z `maxRetries: 0`, bo ponowienia robi middleware w S-10. `utility` = `MODEL` z `maxRetries: env.MODEL_MAX_RETRIES`.
- `summary` = `SUMMARY_MODEL` jak `utility`. `fallback` = `FALLBACK_MODEL` z `maxRetries: 0` albo `null`.
- Wszystkie modele dostają `timeoutMs: env.MODEL_TIMEOUT_MS`.
- Embeddingi = `createEmbeddings(env.EMBEDDING_MODEL, { dimensions: env.EMBEDDING_DIMENSIONS, apiKey })`.
- Tworzenie modeli nie łączy się z siecią, więc start aplikacji nie zależy od dostępności dostawcy.

#### 7. Reguła architektury i dokumentacja

**File**: `tests/support/import-graph.ts`, `tests/support/test-env.ts`, `.env.example`, `docs/PLAN-IMPLEMENTACJI.md`, `docs/PLAN-ALTERNATYWNY.md`, `context/foundation/roadmap.md`

**Intent**: Utrwal granicę i nowy kontrakt `.env` tam, gdzie czytają je ludzie i agenci.

**Contract**:
- `ARCHITECTURE_RULES` dostaje wpis `{ files: /^src\/(?!models\/)/, forbiddenImport: /^@langchain\/(openai|anthropic|openrouter|google[\w-]*|ollama|mistralai|groq|aws|deepseek|xai|cohere)(\/|$)/, reason: "pakiety dostawców tylko w src/models" }`. Bez nowego testu.
- `testEnvSource()` dostaje `MODEL: "openai:gpt-4.1-mini"`, `EMBEDDING_MODEL: "openai:text-embedding-3-small"` i `EMBEDDING_DIMENSIONS: "1536"`.
- `.env.example`:
  - `MODEL` jest wymagany, z przykładami trzech dostawców w komentarzu, np. `openrouter:anthropic/claude-sonnet-4.5`. `SUMMARY_MODEL=` i `JUDGE_MODEL=` są puste, z komentarzem „puste = MODEL”.
  - `EMBEDDING_MODEL=openai:text-embedding-3-small` i `EMBEDDING_DIMENSIONS=1536` z komentarzem, że wymiar musi pasować do modelu, a zmiana wymaga ponownej indeksacji.
  - Klucze `OPENAI_API_KEY=`, `ANTHROPIC_API_KEY=` i `OPENROUTER_API_KEY=` z komentarzem „wymagany tylko dla dostawcy użytego w MODEL* albo EMBEDDING_MODEL”.
- `docs/PLAN-IMPLEMENTACJI.md`:
  - Tech Stack (wiersz 9) dostaje `@langchain/anthropic` 1.6.7 i `@langchain/openrouter` 0.4.27.
  - Zadanie 1.1: `createEmbeddings` przyjmuje spec z prefiksem dostawcy.
  - Tabela „Ustalenia z weryfikacji”: nowe wiersze o timeoucie Anthropic i OpenRoutera oraz o peer dependencies.
- `docs/PLAN-ALTERNATYWNY.md`, etap 2: lista dostawców to `openai`, `anthropic` i `openrouter`. OpenRouter idzie przez `@langchain/openrouter`, a jego embeddingi przez `OpenAIEmbeddings` z `baseURL`.
- `context/foundation/roadmap.md`: w Open Roadmap Questions pytanie 1 (domyślny model embeddingów) dostaje odpowiedź. Wartości domyślnej nie ma, `.env.example` podaje `openai:text-embedding-3-small` / 1536. Ta sama odpowiedź trafia do Unknowns w S-05.

### Success Criteria:

#### Automated Verification:

- Pakiety bez drugiej kopii: `npm ls @langchain/core @langchain/openai` pokazuje po jednej wersji (1.5.2, 1.8.6)
- Type checking i lint: `npm run typecheck && npm run lint`
- Brak importu pakietów dostawców poza `src/models/`: `grep -rnE "@langchain/(openai|anthropic|openrouter)" src --include=*.ts | grep -v "^src/models/"` nic nie zwraca

#### Manual Verification:

- `npm run build && npm start` z `.env` dla jednego dostawcy startuje, a podsumowanie startu pokazuje `SUMMARY_MODEL` równe `MODEL` i klucze jako `set`/`missing`
- Usunięcie klucza użytego dostawcy kończy start błędem `<KLUCZ>: is required for provider <dostawca>`, a brak klucza nieużytego dostawcy nie przeszkadza
- `MODEL=foo:bar` i `EMBEDDING_MODEL=anthropic:x` kończą start czytelnym błędem o dostawcy

**Implementation Note**: Po fazie 1 zaktualizuj własny `.env`: `MODEL` jest wymagany, a `EMBEDDING_MODEL` potrzebuje prefiksu dostawcy. Bez tego aplikacja nie wystartuje.

---

## Phase 2: Sprawdzenie na prawdziwym dostawcy

### Overview

Skrypt, który wywołuje model i embeddingi z `core`. Jest sprawdzeniem ręcznym tej zmiany i narzędziem przy każdej późniejszej zmianie dostawcy.

### Changes Required:

#### 1. Skrypt sprawdzający

**File**: `scripts/model-check.ts` (nowy), `package.json`

**Intent**: Jedno wywołanie modelu `MODEL` i jedno osadzenie tekstu. Wynik da się przeczytać w terminalu i wkleić do planu.

**Contract**:
- `npm run model:check` = `tsx --env-file=.env scripts/model-check.ts`.
- Skrypt: `loadEnv(process.env)`, potem `createCore(env)`, potem `core.models.utility.invoke("Odpowiedz jednym słowem: ping")`, potem `core.embeddings.embedQuery("test")`.
- Wypisuje `MODEL`, treść odpowiedzi, `usage_metadata`, `EMBEDDING_MODEL` i długość wektora.
- Kod wyjścia 1, gdy długość wektora różni się od `EMBEDDING_DIMENSIONS` albo gdy wywołanie rzuci błąd. Komunikat błędu bez klucza.
- Na końcu zawsze `core.close()`.
- Skrypt woła tylko `core`. Nie importuje pakietów dostawców.

#### 2. Wyniki w planie

**File**: `context/changes/swappable-model-provider/plan.md`

**Intent**: Zapisz wynik przebiegu ręcznego w sekcji „Wyniki sprawdzenia ręcznego”, tak jak w `nest-app-skeleton`.

**Contract**: Wpis zawiera datę, dostawcę z `MODEL`, skróconą odpowiedź, długość wektora oraz wynik prób z brakującym kluczem, błędnym kluczem i złym dostawcą.

### Success Criteria:

#### Automated Verification:

- Type checking i lint: `npm run typecheck && npm run lint`

#### Manual Verification:

- `npm run model:check` z prawdziwym kluczem wypisuje odpowiedź modelu i długość wektora równą `EMBEDDING_DIMENSIONS`, kod wyjścia 0
- `npm run model:check` z błędnym kluczem użytego dostawcy kończy się kodem 1, a komunikat nie zawiera wartości klucza
- Wyniki zapisane w sekcji „Wyniki sprawdzenia ręcznego” tego planu

---

## Testing Strategy

### Unit Tests:

- Brak (decyzja z 2026-12-03, M-1).

### Integration Tests:

- Brak.

### Manual Testing Steps:

1. Ustaw `.env`: `MODEL=<dostawca>:<model>`, `EMBEDDING_MODEL=openai:text-embedding-3-small`, `EMBEDDING_DIMENSIONS=1536`, klucze użytych dostawców.
2. `npm run build && npm start` → start, podsumowanie konfiguracji w logu. `curl localhost:3000/v1/health` → `200`.
3. Usuń klucz użytego dostawcy → start kończy się błędem `is required for provider …`.
4. `MODEL=foo:bar` → błąd o nieznanym dostawcy. `EMBEDDING_MODEL=anthropic:x` → błąd o braku embeddingów.
5. `npm run model:check` → odpowiedź modelu i długość wektora 1536, kod 0.
6. Błędny klucz użytego dostawcy → `npm run model:check` kończy się kodem 1, a komunikat nie zawiera wartości klucza. Sprawdzenie wymiaru (kod 1 przy niezgodności) chroni przed modelem, który ignoruje `dimensions`. Przy `text-embedding-3-small` nie da się go łatwo wywołać, bo `dimensions` skraca wektor.

### Wyniki sprawdzenia ręcznego

<!-- Uzupełnij po fazie 2. -->

## Performance Considerations

Brak. Tworzenie modeli nie łączy się z siecią, a `initChatModel` importuje pakiet dostawcy raz przy starcie.

## Migration Notes

- Istniejące `.env` przestają działać bez `MODEL`, `EMBEDDING_MODEL` z prefiksem i `EMBEDDING_DIMENSIONS`. Komunikat `loadEnv` wskazuje brakujące zmienne.
- Danych wektorowych jeszcze nie ma (S-05), więc zmiana formatu `EMBEDDING_MODEL` nie wymaga reindeksacji.

## References

- Roadmapa: `context/foundation/roadmap.md` (F-02, MS-02)
- Plan alternatywny, etap 2: `docs/PLAN-ALTERNATYWNY.md`
- Główny plan, zadania 1.1 i 1.3: `docs/PLAN-IMPLEMENTACJI.md:430`, `docs/PLAN-IMPLEMENTACJI.md:521`
- Obecna walidacja: `src/config/env.ts:47`
- Lista dostawców `initChatModel`: `node_modules/langchain/dist/chat_models/universal.d.ts:16`
- Poprzednia zmiana (styl sprawdzenia ręcznego): `context/archive/2026-12-03-nest-app-skeleton/plan.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Konfiguracja, fabryki modeli i core

#### Automated

- [x] 1.1 Pakiety bez drugiej kopii: `npm ls @langchain/core @langchain/openai` pokazuje po jednej wersji (1.5.2, 1.8.6) — fc0ea24
- [x] 1.2 Type checking i lint: `npm run typecheck && npm run lint` — fc0ea24
- [x] 1.3 Brak importu pakietów dostawców poza `src/models/` — fc0ea24

#### Manual

- [ ] 1.4 Start z `.env` dla jednego dostawcy, `SUMMARY_MODEL` równe `MODEL` w podsumowaniu
- [ ] 1.5 Brak klucza użytego dostawcy blokuje start, brak klucza nieużytego nie
- [ ] 1.6 `MODEL=foo:bar` i `EMBEDDING_MODEL=anthropic:x` dają czytelny błąd

### Phase 2: Sprawdzenie na prawdziwym dostawcy

#### Automated

- [x] 2.1 Type checking i lint: `npm run typecheck && npm run lint` — b152173

#### Manual

- [ ] 2.2 `npm run model:check` wypisuje odpowiedź i długość wektora równą `EMBEDDING_DIMENSIONS`, kod 0
- [ ] 2.3 `npm run model:check` z błędnym kluczem kończy się kodem 1 bez wartości klucza w komunikacie
- [ ] 2.4 Wyniki zapisane w sekcji „Wyniki sprawdzenia ręcznego”
