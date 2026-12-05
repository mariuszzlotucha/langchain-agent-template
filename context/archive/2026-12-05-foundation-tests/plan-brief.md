# Testy automatyczne dla F-01 i F-02 — Plan Brief

> Full plan: `context/changes/foundation-tests/plan.md`

## What & Why

Szkielet Nest (F-01) i wymienny dostawca modelu (F-02) powstały bez testów. Ten plan dopisuje do nich testy w Vitest (roadmap S-00, etap 2b planu alternatywnego). Dzięki temu S-01 i kolejne wycinki dopisują testy do działającej bramki `npm run typecheck && npm run lint && npm test`, zamiast budować ją same. Celowe zepsucie sprawdza, że testy naprawdę coś łapią.

## Starting Point

Są 3 pliki testów (architektura, `loadEnv`, `AppError`). `src/api/`, `src/models/` i `scripts/model-check.ts` nie mają żadnego testu. Redakcja klucza w `model:check` jest prywatna w skrypcie, który przy imporcie od razu woła model.

## Desired End State

Bramka jest zielona i obejmuje:
- endpointy health i ready;
- kopertę błędu z `requestId`, 404, 413 i 400;
- mapowanie każdego kodu `AppError`;
- `ZodValidationPipe`;
- wybór klasy modelu i embeddingów dla trzech dostawców z przekazaniem timeoutu i ponowień;
- klucze wymagane tylko dla użytych dostawców;
- redakcję zamaskowanego klucza;
- regułę pakietów dostawców.

Każde zepsucie z listy fazy daje czerwony test. Testy nie potrzebują sieci ani kluczy.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Test HTTP | Prawdziwy `AppModule` + `configureApp` na porcie 0 i `fetch`, bez `@nestjs/testing` | Próba pokazała, że Nest z dekoratorami działa pod Vitest. Zakres zabrania nowych pakietów. |
| Env w teście API | `vi.stubEnv` z `testEnvSource()` przed `NestFactory.create` | `CoreModule` czyta `process.env`, a kodu produkcyjnego nie zmieniamy. |
| Filtr i pipe | Kontroler testowy w `tests/` dołożony do `AppModule` | Sprawdza pełny łańcuch z globalnym filtrem. Dziś żaden endpoint nie rzuca `AppError`. |
| Redakcja klucza | Czysta `redactKeys(text, keys)` w `scripts/redact-keys.ts` | Najmniejsza zmiana i nic nowego w `src/`. Skrypt zachowuje się jak dotąd. |
| Odczyt pól modeli | `_getModelInstance()` (publiczne) i `Reflect.get` dla pól `protected` | `initChatModel` zwraca `ConfigurableModel`, a `maxRetries` siedzi w `caller`. |
| Kolejność pracy | Najpierw `/10x-test-plan` i `/10x-configure-hook`, potem `/goal` | Decyzja użytkownika, zgodna z `CLAUDE.md`. |

## Scope

**In scope:**

- testy `parseModelSpec`, `apiKeyFor`, `createChatModel`, `createEmbeddings`;
- nowe przypadki `loadEnv`;
- wydzielenie redakcji z testami;
- przypadki łamiące regułę pakietów dostawców;
- helper `startTestApp` i testy HTTP.

**Out of scope:**

- nowe pakiety i zmiany w `src/`;
- timeout OpenRoutera (S-01);
- gałąź `headersSent` filtra (S-03);
- Postgres;
- prawdziwe wywołania modelu;
- zmiany w CI.

## Architecture / Approach

Trzy warstwy, od najtańszej:

1. czyste funkcje i konstruktory klas dostawców (fałszywe klucze, bez `invoke`);
2. jedna funkcja wydzielona ze skryptu i dopisane przypadki w teście architektury;
3. prawdziwa aplikacja Nest przez `tests/support/http-app.ts`, którego użyją też testy endpointów w kolejnych wycinkach.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Modele i env | Testy rejestru, fabryk modeli i embeddingów oraz kluczy w `loadEnv` | Testy zależne od pól wewnętrznych SDK; aktualizacja pakietu dostawcy może je zepsuć |
| 2. Redakcja i granice | `scripts/redact-keys.ts` z testami oraz przypadki reguły pakietów dostawców | Wydzielenie zmieni zachowanie `model:check` (sprawdzenie ręczne 2.3) |
| 3. API Nest | `startTestApp` i testy health, ready, błędów, `x-request-id`, filtra i pipe | Zmienne z powłoki przeciekające do `loadEnv`; port i sprzątanie po teście |

**Prerequisites:** `nvm use` (Node 22). Przed `/goal`: `/10x-test-plan` (pierwszy etap wskazuje `foundation-tests`) i `/10x-configure-hook`.
**Estimated effort:** ~1 sesja `/goal`, 3 fazy, 3 commity.

## Open Risks & Assumptions

- Pola `timeout`, `clientOptions` i `caller.maxRetries` to szczegóły SDK. Wersje są przypięte dokładnie, więc zmiana przyjdzie tylko ze zmianą planu.
- Usunięcie wpisu z `MODEL_PROVIDERS` łamie też `typecheck` (wyczerpujący `switch`). To nadal czerwona bramka, zgodnie z celem.

## Success Criteria (Summary)

- `npm run typecheck && npm run lint && npm test` jest zielone z nowymi testami w trzech obszarach.
- Każde zepsucie z list faz daje czerwony test, a po cofnięciu znowu zielony.
- `model:check` i `npm start` działają jak przed zmianą.
