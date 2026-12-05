---
project: langchain-agent-template
assessed_at: 2026-12-03T15:54:44+01:00
agent_readiness: ready-with-compensation
context_type: brownfield
stack_components:
  language: TypeScript 7.0.2 (ESM, NodeNext, strict)
  framework: LangChain v1 (langchain 1.6.6, @langchain/core 1.4.1) + LangGraph 1.7.4 + LangSmith 0.12.0; HTTP layer NestJS 12.6.0 (planned, ADR 0001)
  build_tool: tsc 7.0.2 (tsconfig.build.json); tsx 4.23.15 for dev, scripts and evals
  test_runner: Vitest 5.1.1 (projects unit / integration)
  package_manager: npm (package-lock.json), Node 22 (.nvmrc)
  ci_provider: GitHub Actions
  deployment_target: null
gates_passed: 11
gates_failed: 5
---

## Stack Components

**Język: TypeScript 7.0.2.** `tsconfig.json` ma `strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` i `isolatedModules`. Moduły ESM (`"type": "module"`, `module: NodeNext`). TypeScript 7 to natywny kompilator (port do Go), wydany niedawno.

**Framework agentowy: LangChain v1 + LangGraph 1.7.4 + LangSmith 0.12.0.** Wersje przypięte dokładnie w `package.json`. Model przez `@langchain/openai` 1.8.4, checkpointer przez `@langchain/langgraph-checkpoint-postgres` 1.1.4. Plan wymaga API z v1: `createAgent`, middleware, `StateSchema` zamiast `Annotation`, `fakeModel()` zamiast `FakeListChatModel` (`docs/plan-implementacji/`, ustalenia 5 i 7).

**Framework HTTP: NestJS 12.6.0 (Express), planowany.** Jeszcze nie ma go w `package.json`. Według ADR 0001 i planu żyje tylko w `src/api/` jako cienka warstwa nad rdzeniem `createCore(env, overrides)` (ADR 0002).

**Walidacja: Zod 4.6.7.** Schematy środowiska (zadanie 0.2), stanu grafu (`StateSchema`) i narzędzi.

**Build: `tsc -p tsconfig.build.json`.** `tsx` uruchamia tylko `scripts/` i `evals/`, bo esbuild nie emituje metadanych dekoratorów potrzebnych NestJS (plan, Global Constraints).

**Testy: Vitest 5.1.1.** `vitest.config.ts` dzieli testy na projekty `unit` (domyślny `npm test`) i `integration` (Testcontainers, długie timeouty). Test architektury `tests/unit/architecture.test.ts` pilnuje granic modułów.

**Lint i format: Biome 2.6.8.** `biome.json`: preset `recommended`, `noExplicitAny`, `useImportType` i `noNonNullAssertion` jako błędy.

**Infrastruktura:** `docker-compose.yml` z `pgvector/pgvector:pg17`. CI w `.github/workflows/ci.yml`: `typecheck` → `lint` → `test`, job `evals` to na razie zaślepka. Brak `Dockerfile` (zadanie 10.9) i celu wdrożenia.

**Stan kodu:** `src/` zawiera tylko `.gitkeep`. Jedyny kod to `tests/unit/architecture.test.ts` i `tests/support/import-graph.ts` (zadanie 0.1). Ocena dotyczy więc wybranego stosu i jego konfiguracji, a nie istniejącej implementacji.

## Quality Gate Assessment

| Komponent | Typowany | Konwencje | Dane treningowe | Dokumentacja | Werdykt |
|---|---|---|---|---|---|
| TypeScript 7.0.2 | ✓ | — | — | — | pass |
| LangChain v1 + LangGraph 1.7 | — | ~ | ✗ | ✓ | pass z kompensacją |
| NestJS 12.6 (planowany) | — | ✓ | ✓ | ✓ | pass |
| tsc 7 + tsx | — | ✓ | ~ | ✓ | pass z kompensacją |
| Vitest 5.1 | — | — | ✓ | ✓ | pass |
| Biome 2.6 | — | — | ~ | ✓ | pass z kompensacją |
| Zod 4.6 | — | — | ~ | ✓ | pass z kompensacją |

Legenda: ✓ spełnione, ✗ niespełnione, ~ częściowo, — nie dotyczy. Spełnione w pełni: 11 z 16 ocen; częściowo lub wcale: 5.

### Gate Details

**Typowanie: TypeScript.** ✓ `tsconfig.json` ma `strict: true` i flagi zaostrzające (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Biome zabrania `any` i `!`. Granice danych walidowane Zodem (env, stan grafu, wejście narzędzi).

**Konwencje: LangChain/LangGraph.** ~ To biblioteki, a nie framework z narzuconym układem katalogów. Projekt kompensuje to własnymi konwencjami: mapa katalogów i zasady w README oraz w Global Constraints planu, a granice modułów sprawdza `tests/unit/architecture.test.ts`. Te konwencje nie trafiły jeszcze do pliku instrukcji. `CLAUDE.md` mówi tylko o procesie, a `AGENTS.md` nie istnieje (zadanie 11.22). Dodatkowo szkielet ma `src/http/` (z README), choć plan zastąpił go `src/api/` (plan, tabela korekt README, wiersz o `src/http/` i `src/container.ts`). Agent czytający drzewo katalogów wyciągnie zły wniosek.

**Dane treningowe: LangChain/LangGraph.** ✗ LangChain.js jest popularny w rodzinie JS/TS, ale korpus treningowy zdominowały API sprzed v1: `AgentExecutor`, `createReactAgent` z `@langchain/langgraph/prebuilt`, `Annotation.Root`, `MessagesAnnotation`, `FakeListChatModel`, importy z `langchain/...` w starych ścieżkach. Projekt wymaga API z v1 (`createAgent`, middleware, `StateSchema`, `fakeModel()`). Agent bez wskazówek wygeneruje stary wzorzec, który się skompiluje albo przejdzie review, a jednocześnie złamie plan. Test architektury łapie tylko `Annotation` w `src/graphs/`.

**Dokumentacja: LangChain/LangGraph.** ✓ Aktualna dokumentacja v1 na `docs.langchain.com` (osobne sekcje dla JS/TS). Wersje przypięte w `package.json`, a plan ma tabelę ustaleń sprawdzonych na d.ts i próbach.

**Konwencje, dane treningowe, dokumentacja: NestJS.** ✓ Moduły, kontrolery, providery i DI to silne konwencje; nazwy plików `.controller.ts`, `.service.ts`, `.module.ts` (plan, zasada 10). Framework jest popularny w TS i ma wersjonowaną dokumentację. Uwaga: plan używa NestJS 12, czyli nowego wydania głównego. Większość danych treningowych dotyczy 9–10, ale API kontrolerów i modułów jest stabilne.

**Dane treningowe: tsc 7.** ~ TypeScript 7 to nowy natywny kompilator. Język i flagi `tsconfig` są zgodne z 5.x, więc generowany kod jest poprawny. Agent może jednak proponować rzeczy z ekosystemu 5.x (np. pluginy `ts-patch`, transformery) albo mylić zachowanie `tsc --build`. Pułapka specyficzna dla projektu: `tsx` nie emituje metadanych dekoratorów, więc kod z `@nestjs/*` nie może iść przez `tsx`.

**Dane treningowe: Biome.** ~ Biome jest popularny, ale agenci domyślnie sięgają po ESLint i Prettier (`.eslintrc`, `// eslint-disable`). W tym repozytorium nie ma ESLint ani Prettier.

**Dane treningowe: Zod 4.** ~ Większość korpusu to Zod 3. W v4 zmieniły się m.in.: formaty jako funkcje najwyższego poziomu (`z.email()`, `z.uuid()`), parametr `error` zamiast `message`/`errorMap`, `z.record` z dwoma argumentami, `.default()` dla wartości wyjściowej. Plan dodatkowo zabrania `z.coerce.boolean()` dla booleanów środowiska (zadanie 0.2).

**Vitest 5.** ✓ Popularny i dobrze udokumentowany. Konfiguracja przez `projects` (nie starszy `workspace`).

## Gaps & Compensation

1. **Stare API LangChain/LangGraph w danych treningowych** (największe ryzyko). Agent wygeneruje `createReactAgent`, `Annotation` albo `FakeListChatModel`, a kod się skompiluje. Kompensacja: lista „używaj / nie używaj” w pliku instrukcji, rozszerzenie test architektury o zakazane importy i odnośnik do tabeli ustaleń w planie.
2. **Konwencje projektu nie są w pliku instrukcji.** Mapa katalogów, granice modułów i zasada „rdzeń bez frameworka” żyją w README i planie, a nie w `CLAUDE.md`/`AGENTS.md`. Kompensacja: sekcja „Struktura i granice” (to jest zakres zadania 11.22, można ją dodać wcześniej).
3. **Rozjazd `src/http/` i `src/api/`.** Szkielet katalogów przeczy planowi. Kompensacja: zmienić katalog na `src/api/` przy zadaniu 7.1 albo od razu, a do tego czasu reguła w pliku instrukcji.
4. **Zod 4 kontra Zod 3.** Kompensacja: krótka lista idiomów v4 w pliku instrukcji.
5. **Biome zamiast ESLint/Prettier; TypeScript 7 i `tsx`.** Kompensacja: reguła o narzędziach i o tym, czego `tsx` nie uruchamia.

### Recommended Instruction File Additions

Do wklejenia do `CLAUDE.md` (a po zadaniu 11.22 do `AGENTS.md`):

```markdown
## Stos i wersje

Wersje są przypięte dokładnie w `package.json`. Przed użyciem API, którego nie ma w planie, sprawdź typy w `node_modules/<pakiet>/dist/*.d.ts`, a nie pamięć. Ustalenia sprawdzone na typach i próbach: `docs/plan-implementacji/ustalenia.md`, tabela „Ustalenia z weryfikacji”.

## LangChain v1 i LangGraph 1.7: używaj / nie używaj

| Używaj | Nie używaj (stare API) |
|---|---|
| `createAgent` z `langchain` | `createReactAgent` z `@langchain/langgraph/prebuilt`, `AgentExecutor`, `initializeAgentExecutorWithOptions` |
| middleware agenta (`createMiddleware`) | callbacki do zmiany zachowania agenta |
| `StateSchema` + `ReducedValue` z Zod | `Annotation`, `Annotation.Root`, `MessagesAnnotation` |
| `fakeModel()` z `@langchain/core/testing` | `FakeListChatModel`, `FakeChatModel` |
| `tool()` ze schematem Zod | `DynamicTool`, `DynamicStructuredTool` |

Dokumentacja: https://docs.langchain.com (sekcje JavaScript/TypeScript, wersja v1). Przykłady z blogów i odpowiedzi sprzed 2025 roku zwykle dotyczą API 0.x.

## Struktura i granice modułów

- Rdzeń bez frameworka: wszystko w `src/` poza `src/api/`. Składa go jedna funkcja `createCore(env, overrides)` w `src/composition.ts` (ADR 0002).
- NestJS (`@nestjs/*`) tylko w `src/api/**` (ADR 0001). Pliki: `.controller.ts`, `.service.ts`, `.module.ts`.
- `src/domain/**` nie importuje `langchain`, `@langchain/*`, `@nestjs/*`, `langsmith` ani `pg`.
- Infrastruktura za portami: interfejsy w `src/ports/`, implementacje w `src/adapters/`.
- LangChain i LangGraph tylko w `agents/`, `graphs/`, `workflows/`, `tools/`, `middleware/`, `retrieval/`.
- Kod produkcyjny nie importuje z `tests/`.
- Granic pilnuje `tests/unit/architecture.test.ts`. Nie omijaj go dynamicznym importem ani wyłączeniem reguły.
- Katalog `src/http/` to pozostałość po README. Warstwa HTTP powstaje w `src/api/`.

## Zod 4

- Formaty jako funkcje: `z.email()`, `z.uuid()`, `z.url()`, nie `z.string().email()`.
- Komunikat błędu przez `{ error: "..." }`, nie `message` ani `errorMap`.
- `z.record(z.string(), schema)`: zawsze dwa argumenty.
- Booleany ze zmiennych środowiska: `z.enum(["true", "false"]).transform((v) => v === "true")`, nigdy `z.coerce.boolean()`.

## Narzędzia

- Lint i format: Biome (`npm run lint`, `npm run format`). W repozytorium nie ma ESLint ani Prettier: nie dodawaj ich konfiguracji ani komentarzy `eslint-disable`. Wyłączenie reguły: `// biome-ignore lint/<grupa>/<reguła>: <powód>`.
- TypeScript 7.0.2, ESM z `NodeNext`: importy względne z rozszerzeniem `.js`; importy typów przez `import type`.
- `tsx` uruchamia tylko `scripts/` i `evals/`. Kod z `@nestjs/*` budujemy `tsc`, bo esbuild nie emituje metadanych dekoratorów.
- Bramka przed commitem: `npm run typecheck && npm run lint && npm test`.
```

## Summary

**Werdykt: gotowy z kompensacją.** Stos jest typowany od początku do końca (strict TypeScript, Zod na granicach). Ma test architektury, podział testów i CI z bramką. NestJS wnosi silne konwencje w warstwie HTTP. Słabym punktem nie jest wybór stosu, tylko jego świeżość: LangChain v1, LangGraph 1.7, Zod 4, TypeScript 7 i NestJS 12 są nowsze niż większość danych treningowych. Agent bez wskazówek będzie wracał do API 0.x i Zod 3. Drugą luką jest brak konwencji projektu w pliku instrukcji, mimo że są dobrze opisane w planie.

Najtańsza poprawka: wkleić bloki z sekcji „Recommended Instruction File Additions” do `CLAUDE.md` przed zadaniem 0.2 i zdecydować o `src/http/` → `src/api/`. Mocniejsza: dopisać do `ARCHITECTURE_RULES` zakaz `createReactAgent`, `AgentExecutor` i `FakeListChatModel`, żeby lista „nie używaj” była sprawdzana testem, a nie tylko czytana.

Następny krok: `/10x-health-check`.
