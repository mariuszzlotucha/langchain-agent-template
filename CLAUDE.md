# Zasady pracy w tym repozytorium

## Narzędzia

- **Skille 10x** (`10x-*`): proces od zmiany przez plan, implementację i przegląd do archiwum. Ślad pracy w `context/` (`changes/`, `archive/`, `foundation/`). Gdy nie wiadomo, co dalej, zacznij od `/10x-status`.
- Kolejność kroków i nazwy zmian: `docs/PRACA-Z-10X.md`.
- Nową zmianę otwieraj najnowszymi skillami łączonymi: `/10x-new-plan <id> <intencja>` albo `/10x-new-research <id> <pytanie>` (gdy trzeba najpierw zbadać kod). Nie rozbijaj tego na `/10x-new` i `/10x-plan`. Hooki z bramek jakości: `/10x-configure-hook` (po `/10x-test-plan`).
- Implementacja faz planu: `/10x-goal-implement` pod `/goal`, nie `/10x-implement`. Sam tego nie uruchamiasz. Gdy przychodzi pora na implementację, podaj użytkownikowi gotowy do wklejenia prompt: `/goal <warunek>` (szablon w `~/.claude/skills/10x-goal-implement/SKILL.md`) dla wszystkich faz naraz, jedna po drugiej, z `<change-id>`, limitem tur i bramką `npm run typecheck && npm run lint && npm test` (od Postgresa także `npm run test:integration`), a pod nim `/10x-goal-implement <change-id>`. Ręczne wiersze Progress zostają na listę kontrolną po przebiegu.
- Po napisaniu planu zawsze podawaj polecenie `/10x-plan-review <change-id>` jako następny krok, przed promptem `/goal`.
- Plan i jego dokumenty (`change.md`, `plan.md`, `plan-brief.md`, `reviews/plan-review.md`) idą w osobnym PR z gałęzi `plan/<change-id>`, po przeglądzie planu. Implementacja idzie w osobnym PR z gałęzi `<change-id>`, po merge'u PR planu. Oszczędza to przegląd: recenzent kodu nie czyta dokumentów planu. Szczegóły: `context/foundation/lessons.md`.
- Przegląd kodu: `/10x-impl-review` razem z `CODE_REVIEW.md`.
- Bramka przed commitem: `npm run typecheck && npm run lint && npm test`. Od wycinka z Postgresem dochodzi `npm run test:integration` (wymaga Dockera). Zmiana w `tools/code-reviewer/`, `.github/workflows/security.yml`, `.github/workflows/mutation.yml`, `.github/gitleaks.toml`, `.github/codeql/`, `mutation-modules.txt`, `mutation-baseline.json` albo `scripts/mutation-modules.mjs` dodatkowo uruchamia `npm run review:check`: jego testy pilnują też tych plików.
- Wyjątki od checków `sast` i `secret-scan` idą tylko do `.github/codeql/allowlist.json` (SAST) i `.github/gitleaks.toml` (sekrety), każdy z powodem. Nie wyciszaj znaleziska komentarzem w kodzie (`gitleaks:allow`, komentarze CodeQL): skany je ignorują. Procedura, także dla odcisku wymienionego klucza w `.github/.gitleaksignore`: `README.md`, sekcja 5.4.
- **Testy automatyczne** (decyzja z 2026-12-05, zastępuje „bez testów” z 2026-12-03). Każda zmiana kodu ma testy w Vitest w tej samej zmianie: plan zmiany ma kroki z testami, a kroki „napisz test” i „najpierw FAIL” z `docs/plan-implementacji/` obowiązują. Konwencje: `docs/plan-implementacji/README.md` i `zasady.md`. Testy jednostkowe działają bez sieci i kluczy (`fakeModel()`, `testEnv()` z `tests/support/`). Ręczne sprawdzenie startem aplikacji i `curl` zostaje jako dodatek, z wynikiem w `plan.md`. Wyścigi (podwójne zatwierdzenie, ponowienie, równoległe zwroty) sprawdza tylko test, nie `curl`.

## Stos i wersje

Wersje są przypięte dokładnie w `package.json` i w `docs/plan-implementacji/README.md` (Tech Stack). Zmiana wersji to zmiana planu. Przed użyciem API, którego nie ma w planie, sprawdź typy w `node_modules/<pakiet>/dist/*.d.ts`, a nie pamięć. Ustalenia sprawdzone na typach i próbach: `docs/plan-implementacji/ustalenia.md`.

Node `>=22.12` (`.nvmrc` = `22`). Przed pracą: `nvm use`.

## LangChain v1 i LangGraph 1.7: używaj / nie używaj

| Używaj | Nie używaj (API sprzed v1) |
|---|---|
| `createAgent` z `langchain` | `createReactAgent` z `@langchain/langgraph/prebuilt`, `AgentExecutor`, `initializeAgentExecutorWithOptions` |
| middleware agenta: `createMiddleware` i gotowe middleware z `langchain` | callbacki do zmiany zachowania agenta |
| `StateSchema` + `ReducedValue` z Zod (`@langchain/langgraph`) | `Annotation`, `Annotation.Root`, `MessagesAnnotation` |
| `fakeModel()` z `@langchain/core/testing` | `FakeListChatModel`, `FakeChatModel` |
| `tool()` ze schematem Zod | ręcznie tworzone `DynamicTool` i `DynamicStructuredTool` |

Dokumentacja: https://docs.langchain.com (JavaScript/TypeScript, v1). Przykłady sprzed 2025 roku zwykle dotyczą API 0.x.

## Struktura i granice modułów

- Rdzeń bez frameworka: wszystko w `src/` poza `src/api/`. Składa go `createCore(env, overrides)` w `src/composition.ts` (ADR 0002).
- NestJS (`@nestjs/*`) tylko w `src/api/**` (ADR 0001). Pliki: `.controller.ts`, `.service.ts`, `.module.ts`. README wciąż pokazuje `src/http/`; obowiązuje plan.
- `src/domain/**` nie importuje `langchain`, `@langchain/*`, `@nestjs/*`, `langsmith` ani `pg`.
- Infrastruktura za portami: interfejsy w `src/ports/`, implementacje w `src/adapters/`.
- Kod produkcyjny nie importuje z `tests/`.
- Granic pilnuje `tests/unit/architecture.test.ts`. Nie omijaj go dynamicznym importem ani wyłączeniem reguły.
- `tools/code-reviewer/` to osobny pakiet (recenzent PR w CI) na AI SDK 7 z własnym lockfile, własnym `tsx` i bramką `npm run review:check`. Tabela LangChain i zasady Nest go nie dotyczą.

## Zod 4

- Formaty jako funkcje: `z.email()`, `z.uuid()`, `z.url()`, nie `z.string().email()`.
- Komunikat błędu przez `{ error: "..." }`, nie `message` ani `errorMap`.
- `z.record(z.string(), schema)`: zawsze dwa argumenty.
- Booleany ze zmiennych środowiska: `z.enum(["true", "false"])`, nigdy `z.coerce.boolean()`.

## Narzędzia w kodzie

- Lint i format: Biome (`npm run lint`, `npm run format`). Nie ma ESLint ani Prettier: nie dodawaj ich konfiguracji ani komentarzy `eslint-disable`. Wyłączenie reguły: `// biome-ignore lint/<grupa>/<reguła>: <powód>`.
- ESM z `NodeNext`: importy względne z rozszerzeniem `.js`, typy przez `import type`.
- `tsx` uruchamia tylko `scripts/` i `evals/`. Kod z `@nestjs/*` budujemy `tsc`, bo esbuild nie emituje metadanych dekoratorów.
- Nie uruchamiaj `npm audit fix --force`: zmienia przypięte wersje.

## Przegląd nowego źródła

Gdy dostajesz nowe źródło do porównania z projektem (repozytorium, ogłoszenie o pracę, artykuł, dokumentację), każdy wniosek z przeglądu trafia do jednego z trzech miejsc:

1. **Plan** (`docs/plan-implementacji/`): to, co warto zrobić i nie wymaga decyzji. Dopisz do istniejącego zadania etapu 11 (`docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`) albo dodaj nowe zadanie z plikami, interfejsami, testami i commitem, w tej samej konwencji co reszta etapu.
2. **Do decyzji** (`docs/TO-BE-DISCUSSED.md`): to, co zależy od decyzji produktowej, prawnej, budżetowej albo od pomiaru. Nowy punkt `T<n>` ma pytanie, kontekst, opcje i rekomendację z częściami **Wybór**, **Dlaczego**, **Zmiana w planie** i **Wrócić, gdy**. Dopisz wiersz do tabeli podsumowania i do tabeli zmian w planie.
3. **Odrzucone** (`docs/REJECTED.md`): to, czego nie robimy. Nowa sekcja dla źródła i pozycje `R<n>` z kolumnami „Pozycja”, „Dlaczego nie”, „Kiedy wrócić”.

Źródło dopisz do `docs/ZRODLA.md`: co z niego wzięto i gdzie to użyte (zadania, `T<n>`, `R<n>`).

Przegląd jest skończony, gdy każdy wniosek ma swoje miejsce w jednym z trzech plików, a źródło jest w `docs/ZRODLA.md`. Koncepcje, które projekt już ma, odnotuj w sekcji źródła w `REJECTED.md` jednym zdaniem z odnośnikiem do zadania albo pozycji, która je pokrywa.
