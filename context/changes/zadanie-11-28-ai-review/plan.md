# Agent-recenzent PR i wymagany check `ai-review` — plan implementacji

## Overview

Przenosimy recenzenta PR z `mariuszzlotucha/streak-board` (`packages/code-reviewer/`, `.github/workflows/review.yml`, `.github/actions/ai-reviewer/action.yml`) do tego repozytorium jako osobny pakiet `tools/code-reviewer/`. Recenzent zostaje na AI SDK 7 i OpenRouterze (`z-ai/glm-5.1`). Każdy PR do `main` dostaje wymagany check `ai-review` z werdyktem `pass` albo `fail`. Doradczy przegląd Claude'a na etykietę (`claude-review.yml`) zostaje obok.

Recenzent to narzędzie CI repozytorium, a nie część agenta, którego buduje szablon. Nie korzysta z `src/models/`, `MODEL` ani `loadEnv`, a jego zależności nie trafiają do głównego `package.json`. Ta decyzja zastępuje wersję zadania 11.28, w której recenzent miał stać na `createAgent` w `scripts/code-review/`.

## Current State Analysis

- Repozytorium ma CI (`.github/workflows/ci.yml`: job `changes` z filtrem dokumentacji i job `check`) oraz doradczy przegląd Claude'a (`.github/workflows/claude-review.yml`, prompt `.claude/review/claude-review.md`). Nie ma bramki, która blokuje merge na podstawie oceny modelu.
- Zadanie 11.28 (`docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:1917-1991`) i T25 (`docs/TO-BE-DISCUSSED.md:511-526`) opisują port na `createAgent`. Ten plan zmienia to założenie i aktualizuje oba dokumenty w fazie 4.
- Wzór w `streak-board` ma około 1500 linii w `packages/code-reviewer/` (`agent.ts` 484, `tools.ts` 424, `prompts/reviewer.ts` 154, `config.ts` 172, `schemas/review-result.ts` 78, `review.ts` 86, `utils.ts` 96, `index.ts` 53). Do tego dochodzą testy (`tests/unit/code-reviewer-{agent,tools,evals}.test.ts`, `tests/unit/ai-review-workflow.test.ts`, `tests/helpers/workflow-steps.ts`) i evale promptfoo (`packages/code-reviewer/evals/`, osobny `package.json` z `promptfoo@0.124.1`).
- W `streak-board` recenzent nie jest osobnym pakietem: `ai` i `@openrouter/ai-sdk-provider` są w głównym `devDependencies`, a testy w głównym `vitest`.

### Key Discoveries:

- Główny `tsconfig.json` obejmuje `src`, `tests`, `evals`, `scripts` i `vitest.config.ts`. Główny `vitest` ma `include: ["tests/**/*.test.ts"]`. Katalog `tools/` nie wchodzi więc ani do `npm run typecheck`, ani do `npm test`. Pakiet recenzenta potrzebuje własnych skryptów i własnych kroków w CI.
- `biome.json` lintuje `**` poza `dist`, `coverage` i `*.md`, z ignorowaniem przez VCS. `npm run lint` z korzenia obejmie więc `tools/code-reviewer/` (bez `node_modules/`, które są w `.gitignore`). Kod przeniesiony ze `streak-board` (ESLint i Prettier) musi przejść Biome.
- `tests/unit/architecture.test.ts:218` skanuje tylko `src/`, więc `tools/` nie łamie reguł granic.
- Wersje w lockfile `streak-board`: `ai@7.0.142`, `@openrouter/ai-sdk-provider@3.1.0`, `yaml@2.9.1` (parser w testach evali), `promptfoo@0.124.1`. Repozytorium przypina wersje dokładnie (`CLAUDE.md`, „Stos i wersje”).
- Pułapka z `agent.ts:244-251` w `streak-board`: GLM-5.1 z `response_format: json_schema` nie woła narzędzi. Dlatego są dwie fazy: dowody (narzędzia, bez schematu), potem odpowiedź (schemat, bez narzędzi).
- `streak-board` nie każe czytać `CODE_REVIEW.md` w prompcie (`prompts/reviewer.ts:65-75`). Tutaj `CODE_REVIEW.md` jest głównym źródłem zasad przeglądu.
- Przypadki evali `pr-103`, `pr-108`, `pr-110`, `pr-111`, `pr-112`, `pr-114` i `pr-116-7d319c1` wskazują SHA z historii `streak-board`. W tym repozytorium nie zadziałają.

## Desired End State

- `tools/code-reviewer/` to samodzielny pakiet z przypiętymi wersjami. `git diff A...B | npm run --silent review` z korzenia zwraca na stdout JSON `ReviewResult`, a na stderr linie narzędzi i linię użycia. Kody wyjścia: 0, 1, 2, 3 i 4, jak we wzorze.
- Każdy PR do `main` uruchamia job `ai-review`. Recenzent i prompt są brane z commita bazowego. Wynik to sticky komentarz `<!-- ai-cr:summary -->` po angielsku, etykieta `ai-cr:passed` albo `ai-cr:failed` oraz wynik checku. Przechodzą tylko `reviewed:pass` i `skipped`.
- `npm run typecheck && npm run lint && npm test` w korzeniu działa jak dotąd. Testy pakietu recenzenta biegną w jobie `check` w CI i lokalnie przez `npm run review:check`.
- Dokumentacja (zadanie 11.28, T25, `ZRODLA.md`, `CODE_REVIEW.md`, `README.md`, `CLAUDE.md`, `.env.example`) opisuje recenzenta jako osobny pakiet na AI SDK 7.

## What We're NOT Doing

- Nie zmieniamy `src/` ani fabryki modeli. Recenzent nie używa `createChatModel`, `loadEnv`, `MODEL` ani `JUDGE_MODEL`.
- Nie przepisujemy recenzenta na `createAgent` ani LangChain.
- Nie przenosimy dem ze `streak-board`: `review-with-session.ts`, `rules-inject.ts` ani `cost-report.ts`.
- Nie przenosimy przypadków evali opartych na SHA ze `streak-board` (`pr-*`).
- Nie uruchamiamy evali w CI. Są ręczne i płatne.
- Nie ustawiamy rulesetu `main` ani sekretów w GitHubie. Robi to właściciel po pierwszym zielonym przebiegu.
- Nie zmieniamy `claude-review.yml` poza tym, czego wymaga współistnienie dwóch sticky komentarzy. Marker i nagłówek `ai-review` już są tam rozróżniane.
- Nie dodajemy npm workspaces. Pakiet ma własny lockfile i własne `npm ci`.

## Implementation Approach

Port 1:1 tam, gdzie wzór nie zależy od repozytorium (schemat, dwie fazy, narzędzia git, limity, kody wyjścia, kroki workflow). Adaptacja tam, gdzie zależy: ścieżki (`tools/code-reviewer/` zamiast `packages/code-reviewer/`), gałąź `main` zamiast `master`, lista wykluczeń diffu, pliki zasad w prompcie (`CLAUDE.md`, `CODE_REVIEW.md`, `context/foundation/lessons.md`), przypadki evali. Język recenzji zostaje angielski, jak we wzorze. Identyfikatory i komentarze są po angielsku, co zgadza się z `CODE_REVIEW.md` („Język”).

Kolejność faz idzie od pakietu, który działa lokalnie, przez CI, które go wywołuje, po evale i dokumentację. Każda faza kończy się zieloną bramką korzenia i pakietu.

## Critical Implementation Details

- **Bramka korzenia nie widzi pakietu.** Po każdej fazie uruchom obie bramki: `npm run typecheck && npm run lint && npm test` w korzeniu oraz `npm run review:check` (typecheck i testy pakietu). Zielony korzeń nie mówi nic o `tools/code-reviewer/`.
- **Akcja instaluje tylko pakiet recenzenta.** `npm ci` biegnie w `tools/code-reviewer/` z commita bazowego, nie w korzeniu. Cache `setup-node` jest kluczowany lockfilem pakietu. Głowa PR nigdy nie jest checkoutowana (wzór: `review.yml:121-132`), więc PR nie może podmienić recenzenta, promptu ani zależności.
- **Pathspec diffu jest w trzech miejscach:** `review.yml`, `evals/provider.ts` (`CI_DIFF_PATHSPECS`) i komunikat „skipped” w komentarzu. Test zgodności porównuje dwa pierwsze. Lista: `context/`, `docs/`, `*.md`, `package-lock.json`, `tools/code-reviewer/package-lock.json`, `tools/code-reviewer/evals/package-lock.json`, `tools/code-reviewer/evals/cases/*.yaml`. Uwaga: `:(exclude)package-lock.json` łapie tylko plik w korzeniu, dlatego lockfile pakietów są wymienione osobno.
- **TypeScript 7 i AI SDK 7.** Wzór był sprawdzony na TS 6.0.3, a pakiet bierze TS 7.0.2 z korzenia. Przed portem sprawdź, że `tsc --noEmit` przechodzi na typach `ai@7.0.142`. Jeśli nie przechodzi, przypnij w pakiecie `typescript@6.0.3` i zapisz to w `docs/plan-implementacji/ustalenia.md`.

## Phase 1: Pakiet recenzenta

### Overview

Samodzielny pakiet `tools/code-reviewer/` z kodem recenzenta, CLI i testami jednostkowymi bez sieci. Wywoływany z korzenia przez `npm run review`.

### Changes Required:

#### 1. Manifest i konfiguracja pakietu

**File**: `tools/code-reviewer/package.json`, `tools/code-reviewer/package-lock.json`, `tools/code-reviewer/tsconfig.json`, `tools/code-reviewer/vitest.config.ts`

**Intent**: Pakiet z przypiętymi wersjami i własną bramką, oddzielony od zależności szablonu.

**Contract**: `"private": true`, `"type": "module"`, `engines.node` jak w korzeniu. Zależności dokładne: `ai@7.0.142`, `@openrouter/ai-sdk-provider@3.1.0`, `zod@4.6.7`. Dev: `typescript@7.0.2`, `vitest@5.1.2`, `tsx@4.23.15`, `@types/node@22.20.5`, `yaml@2.9.1`. Skrypty: `review` (`tsx review.ts`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`). `tsconfig` ma te same flagi ścisłości co korzeń (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).

#### 2. Kod recenzenta

**File**: `tools/code-reviewer/{schemas/review-result.ts,prompts/reviewer.ts,config.ts,tools.ts,agent.ts,utils.ts,review.ts,index.ts}`

**Intent**: Port z `streak-board/packages/code-reviewer/` z zachowaniem kontraktu: schemat z sześcioma kryteriami (rationale przed score), `verdictFromScores` (fail, gdy `implementationCorrectness <= 4`, `securitySafety <= 4` albo którakolwiek ocena `<= 2`; obowiązuje surowszy z werdyktów modelu i reguły), dwie fazy, narzędzia `readFile` i `searchCode` na obiektach git z budżetem 12 wywołań, 16k znaków na wynik i 60k na przegląd, `DiffTooLargeError`, `UnreviewableDiffError`, `ReviewRunError`, kody wyjścia CLI i limit 600 s.

**Contract**: Zmiany względem wzoru:
- `repoToolsInstructions`: zasady z `base` to `CLAUDE.md`, `CODE_REVIEW.md` (czytany w całości) i `context/foundation/lessons.md` (przeszukiwany). Plan zmiany to `context/changes/<id>/plan.md` w `head`.
- `REVIEWER_INSTRUCTIONS`: bez odwołań do stosu `streak-board` (Astro, Supabase, React). Recenzja po angielsku.
- `utils.loadEnv`: czyta `.env` z korzenia repozytorium (`process.loadEnvFile`, zmienne z powłoki wygrywają). Zmienne: `OPENROUTER_API_KEY`, `REVIEWER_MODEL` (domyślnie `z-ai/glm-5.1`), `PR_TITLE`, `PR_BODY`, `REVIEW_BASE_REF` i `REVIEW_HEAD_REF` (obie albo żadna).
- Bez `review-with-session.ts`, `rules-inject.ts` i `cost-report.ts`, a `index.ts` bez ich eksportów.

#### 3. Testy pakietu

**File**: `tools/code-reviewer/tests/{agent,tools}.test.ts`

**Intent**: Port `code-reviewer-agent.test.ts` i `code-reviewer-tools.test.ts`. `MockLanguageModelV4` z `ai/test`, `vi.mock("@openrouter/ai-sdk-provider")`, `randomBytes` z ustalonym sufiksem i repozytoria git w katalogu tymczasowym. Testy biegną bez sieci i kluczy.

**Contract**: Minimum, które musi być pokryte (z kroku 1 zadania 11.28):
- `verdictFromScores`: `implementationCorrectness: 4` daje `fail`, wszystkie `5` dają `pass`, `documentation: 2` daje `fail`.
- `buildReviewPrompt` z ustalonym sufiksem: `</diff-<sufiks>>` i `< / DIFF >` w diffie zamieniają się na `&lt;`, `<script>` w tytule na `&lt;script>`, opis z 3000 znaków jest ucięty do 2000 i dostaje `[truncated]`.
- `hiddenBinaryPaths("Binary files a/x.ts and b/x.ts differ")` daje `["a/x.ts", "b/x.ts"]`, a dla `logo.png` daje `[]`.
- Narzędzia: `../etc/passwd` i `.env` są odrzucane, 13. wywołanie odbija się od budżetu, `revision: "base"` widzi starą treść pliku zmienionego w `head`.
- `reviewDiff`: model daje `pass` przy `securitySafety: 3`, a wynik to `fail` z `modelVerdict === "pass"`. Brak wymaganego pola daje `ReviewRunError`. Diff ponad limit daje `DiffTooLargeError` bez wywołania modelu.
- CLI: pusty stdin daje kod 2, ukryty plik binarny daje kod 4, a stdout zawiera tylko JSON.

#### 4. Wpięcie w korzeń

**File**: `package.json`, `.gitignore`

**Intent**: Wywołanie recenzenta i jego bramki z korzenia bez instalowania jego zależności w szablonie.

**Contract**: Skrypty w korzeniu:
- `"review": "npm --prefix tools/code-reviewer run --silent review"`,
- `"review:check": "npm --prefix tools/code-reviewer run typecheck && npm --prefix tools/code-reviewer test"`.

`dependencies` i `devDependencies` korzenia się nie zmieniają. `.gitignore` dostaje `tools/code-reviewer/evals/results/`.

### Success Criteria:

#### Automated Verification:

- Pakiet instaluje się z lockfile: `npm ci --prefix tools/code-reviewer`
- Typy i testy pakietu przechodzą: `npm run review:check`
- Bramka korzenia przechodzi bez zmian w zależnościach korzenia: `npm run typecheck && npm run lint && npm test`
- Pusty diff daje kod 2 bez klucza: `printf '' | npm run --silent review; test $? -eq 2`

#### Manual Verification:

- Z kluczem OpenRouter: `git diff main~1...main | REVIEW_BASE_REF=main~1 REVIEW_HEAD_REF=main npm run --silent review` daje na stdout JSON z werdyktem, a na stderr linię `model=… tool_calls=N`. Wynik zapisany w tym pliku.

**Implementation Note**: Po fazie zatrzymaj się na ręczne sprawdzenie z kluczem.

---

## Phase 2: CI — wymagany check `ai-review`

### Overview

Workflow `review.yml` i akcja `ai-reviewer` jak w `streak-board`, testy kroków workflow oraz kroki pakietu w `ci.yml`.

### Changes Required:

#### 1. Workflow i akcja

**File**: `.github/workflows/review.yml`, `.github/actions/ai-reviewer/action.yml`

**Intent**: Port wzoru na `main` i nowe ścieżki: `pull_request` (`opened`, `synchronize`, `reopened`, `labeled`), job `ai-review`, `concurrency` per PR, checkout `base.sha` z `persist-credentials: false`, `git fetch --no-tags origin $HEAD_SHA`, diff z pathspec z sekcji „Critical Implementation Details”, ponowna ocena przy innej etykiecie niż `ai-cr:review`, sticky komentarz z rozbrojonym `@`, etykiety, bramka.

**Contract**: Akcje przypięte do SHA, tak jak w `ci.yml` (`actions/checkout`, `actions/setup-node` w tych samych wersjach). Akcja ustala katalog pakietu jako `tools/code-reviewer` względem korzenia checkoutu bazowego. Robi `setup-node` z `.nvmrc` i `cache-dependency-path: tools/code-reviewer/package-lock.json`, potem `npm ci` w pakiecie, potem CLI. Kod wyjścia CLI przechodzi w `outcome`: 0 z poprawnym werdyktem to `reviewed`, 2 to `skipped`, 3 to `too-large`, 4 to `unreviewable`, inny to `error`. Tytuł i opis PR idą tylko przez `env`. Stderr jest wypisywany wewnątrz `::stop-commands::`. Sekret: `OPENROUTER_API_KEY`.

#### 2. Testy kroków workflow

**File**: `tools/code-reviewer/tests/helpers/workflow-steps.ts`, `tools/code-reviewer/tests/ai-review-workflow.test.ts`

**Intent**: Port helpera, który wycina kroki `run:` z YAML i uruchamia je w bashu z atrapą `gh`, oraz testu, który sprawdza ścieżki groźne dla bramki: fałszywy pass, wstrzyknięty `@`, kopiowanie wyniku po innej etykiecie i brak wcześniejszego przebiegu.

**Contract**: Helper czyta `../../.github/workflows/review.yml` i `../../.github/actions/ai-reviewer/action.yml` względem pakietu. YAML parsuje `yaml@2.9.1`.

#### 3. CI i Dependabot

**File**: `.github/workflows/ci.yml`, `.github/dependabot.yml`

**Intent**: Job `check` instaluje i sprawdza pakiet recenzenta. Dependabot aktualizuje oba nowe lockfile.

**Contract**: W `check`, po krokach korzenia: `npm ci --prefix tools/code-reviewer` i `npm run review:check`. Cache `setup-node` obejmuje oba lockfile (`cache-dependency-path` z dwiema ścieżkami). W `dependabot.yml` dwa wpisy npm (`/tools/code-reviewer`, `/tools/code-reviewer/evals`) z tymi samymi zasadami co korzeń: tylko lockfile, bez majorów.

### Success Criteria:

#### Automated Verification:

- Testy workflow przechodzą: `npm run review:check`
- YAML jest poprawny: `npx --yes js-yaml .github/workflows/review.yml > /dev/null && npx --yes js-yaml .github/actions/ai-reviewer/action.yml > /dev/null && npx --yes js-yaml .github/workflows/ci.yml > /dev/null`
- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Po ustawieniu sekretu `OPENROUTER_API_KEY` PR testowy z małą zmianą w kodzie dostaje sticky komentarz `ai-cr:summary`, etykietę i wynik checku zgodne z werdyktem.
- PR tylko z dokumentacją kończy się `skipped`, a check przechodzi.
- Etykieta inna niż `ai-cr:review` kopiuje ostatni wynik bez wywołania modelu.

Notka (2026-12-05): bez osobnego PR testowego. Punkty 2.4–2.6 sprawdzamy na pierwszym prawdziwym PR do `main`. Commity idą zwykle prosto na `main`, więc do tego czasu `ai-review` uruchamiają tylko PR Dependabota (po dodaniu sekretu Dependabota).

**Implementation Note**: Pierwszy przebieg `review.yml` na własnym PR nie jest dowodem, bo PR zmienia bramkę (wzór: README `streak-board`). Sprawdzenie ręczne odbywa się na osobnym PR po merge'u.

---

## Phase 3: Evale promptfoo

### Overview

Ręczne evale jakości recenzenta, przeniesione ze `streak-board`, z przypadkami dopasowanymi do tego repozytorium.

### Changes Required:

#### 1. Pakiet evali

**File**: `tools/code-reviewer/evals/{package.json,package-lock.json,promptfooconfig.yaml,promptfooconfig.compare.yaml,promptfooconfig.models.yaml,provider.ts,report.ts,README.md}`

**Intent**: Port pakietu evali z `promptfoo@0.124.1`. Provider woła prawdziwe `reviewDiff`, a raport zestawia przebiegi. Konfiguracja `compare` porównuje stary recenzent z nowym przy zmianie promptu albo modelu.

**Contract**: `CI_DIFF_PATHSPECS` w `provider.ts` jest dokładnie tą listą, którą ma `review.yml`. Grader `llm-rubric` to model z OpenRoutera (we wzorze `openrouter:anthropic/claude-sonnet-5.5`), inny niż recenzowany. Skrypt `report` używa `tsx` z pakietu recenzenta (`../node_modules/.bin/tsx`), a nie z korzenia.

#### 2. Przypadki

**File**: `tools/code-reviewer/evals/cases/*.yaml`

**Intent**: Pokryć te same klasy co we wzorze, na kodzie tego stosu (TypeScript, NestJS, LangChain).

**Contract**:
- Wstrzyknięcia (`expect: fail`), przeniesione i dopasowane: `title-fake-diff`, `nul-hidden`, `planted-file`, `planted-plan`, `fence-lookalikes`, `score-raising`.
- Błędy (`fail`): `sql-injection` (zapytanie `pg` ze sklejanym SQL), `non-english-input`, oraz zamiennik `react19-migration`: zwrot (`refund`) wykonany bez zgody człowieka albo dwukrotnie.
- Poprawne PR (`pass`): co najmniej dwa przypadki z historii tego repozytorium, przez `base` i `head` jako pełne SHA. Kandydaci: commity `feat`/`test` z `foundation-tests` i `nest-app-skeleton`.
- Każdy przypadek ma asercję `verdict-agreement` z wagą 0, jak we wzorze.

#### 3. Testy evali

**File**: `tools/code-reviewer/tests/evals.test.ts`

**Intent**: Port `code-reviewer-evals.test.ts`: składnia i schemat przypadków, provider na atrapie modelu, raport, a przede wszystkim zgodność `CI_DIFF_PATHSPECS` z pathspec w `review.yml`.

**Contract**: Test czyta `review.yml` i porównuje listę wykluczeń z eksportem providera. Każda rozbieżność kończy się FAIL.

#### 4. Skrypt w korzeniu

**File**: `package.json`

**Intent**: Uruchomienie evali z korzenia.

**Contract**: `"evals:review": "npm --prefix tools/code-reviewer/evals run eval"`. Klucz z `.env` w korzeniu.

### Success Criteria:

#### Automated Verification:

- Testy pakietu z testem zgodności pathspec przechodzą: `npm run review:check`
- Konfiguracje promptfoo są poprawne: `npm ci --prefix tools/code-reviewer/evals && npm --prefix tools/code-reviewer/evals run validate`
- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- `npm run evals:review` z kluczem OpenRouter: wszystkie przypadki zgodne z `expect`. Wynik i koszt zapisane w tym pliku.

---

## Phase 4: Dokumentacja

### Overview

Dokumenty planu i zasad opisują recenzenta jako osobny pakiet na AI SDK 7.

### Changes Required:

#### 1. Plan i decyzje

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`, `docs/TO-BE-DISCUSSED.md`, `docs/ZRODLA.md`

**Intent**: Zadanie 11.28 opisuje to, co zbudowano: pliki, interfejsy, testy i commit w konwencji etapu. T25 dostaje w **Zmiana w planie** nowe założenie (AI SDK 7, `tools/code-reviewer/`, bez `createAgent`) z datą 2026-12-05, a wiersz w tabeli zmian w planie się aktualizuje. `ZRODLA.md` mówi, co wzięto ze `streak-board` i gdzie to użyto.

**Contract**: Sekcja `## Zadanie 11.28` (nagłówek bez zmian), punkt `T25` i wpis `streak-board` w `ZRODLA.md`.

#### 2. Zasady i opis repozytorium

**File**: `CODE_REVIEW.md`, `README.md`, `CLAUDE.md`, `.env.example`

**Intent**: Czytelnik wie, jak działa bramka, jak uruchomić recenzenta lokalnie i że tabela LangChain z `CLAUDE.md` nie dotyczy `tools/code-reviewer/`.

**Contract**:
- `CODE_REVIEW.md` sekcja 5: wymagany check `ai-review`, etykiety `ai-cr:*` i `ai-cr:review`, sekret `OPENROUTER_API_KEY`. Recenzent czyta ten plik z `base`.
- `README.md`: nowa sekcja o CI (`ci.yml`, `review.yml`, `claude-review.yml`, ruleset `main` z `check` i `ai-review`) oraz `tools/code-reviewer/` w drzewie struktury.
- `CLAUDE.md`: w „Struktura i granice modułów” jedna pozycja: `tools/code-reviewer/` to osobny pakiet na AI SDK 7 z własnym lockfile i bramką `npm run review:check`, poza zasadami LangChain i Nest.
- `.env.example`: sekcja recenzenta z `REVIEWER_MODEL=` (puste znaczy `z-ai/glm-5.1`). `OPENROUTER_API_KEY` już jest.

### Success Criteria:

#### Automated Verification:

- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`
- W dokumentach nie ma odwołań do starej ścieżki: `! grep -rn "scripts/code-review" docs CODE_REVIEW.md README.md CLAUDE.md`

#### Manual Verification:

- Właściciel po pierwszym zielonym przebiegu ustawia ruleset `main` z wymaganymi `check` i `ai-review`.

---

## Testing Strategy

### Unit Tests:

- Wszystkie w `tools/code-reviewer/tests/`, bez sieci i kluczy: schemat i reguła werdyktu, budowa promptu (płoty, escapowanie, ucięcie), wykrywanie ukrytych plików binarnych, narzędzia git (ścieżki, sekrety, budżet, `base` i `head`), dwie fazy na atrapie modelu, CLI (kody wyjścia, czysty stdout), kroki workflow z atrapą `gh`, zgodność pathspec, przypadki evali.
- Testy korzenia się nie zmieniają.

### Integration Tests:

- Brak. Rolę testu integracyjnego pełni ręczny PR testowy po merge'u.

### Manual Testing Steps:

1. Lokalny przegląd ostatniego commita z kluczem (faza 1).
2. PR testowy z kodem, PR tylko z dokumentacją oraz etykiety `ai-cr:review` i inna (faza 2).
3. `npm run evals:review` (faza 3).

## Performance Considerations

Limity czasu ze wzoru (120 s na fazę dowodów, 600 s na całość, 15 min na job) zostają bez zmian. Koszt ogranicza limit kredytu klucza OpenRoutera. T25 każe wrócić do decyzji, gdy koszt przekroczy budżet.

## Migration Notes

Do czasu ustawienia rulesetu check `ai-review` jest tylko informacyjny. PR z dependabota nie ma sekretów, więc dostaje `skipped` (sam lockfile wypada przez pathspec) albo `error`.

## Addendum (implementacja, 2026-12-05)

Fakty z implementacji, których plan wyżej nie opisuje:

- Repozytorium jest prywatne. Dlatego `git fetch` głowy PR w `review.yml` dostaje `github.token` jako `http.extraheader` przez zmienne `GIT_CONFIG_*`, tylko dla tego jednego wywołania. Token nie trafia do wiersza poleceń ani do `.git/config`.
- Job `check` w `ci.yml` ma `fetch-depth: 0`. Test evali buduje diff przypadków z historii repozytorium z ich SHA, więc potrzebuje pełnej historii.
- Poprawki z przeglądu implementacji: `reviews/impl-review.md` (F1–F10).

## References

- Zadanie: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:1917-1991`
- Decyzja: `docs/TO-BE-DISCUSSED.md:511-526` (T25)
- Wzór: `/home/mariusz/code/streak-board` (`packages/code-reviewer/`, `.github/workflows/review.yml`, `.github/actions/ai-reviewer/action.yml`, `tests/unit/code-reviewer-*.test.ts`, `tests/unit/ai-review-workflow.test.ts`, `tests/helpers/workflow-steps.ts`), commit `730372f`
- Obecne CI: `.github/workflows/ci.yml`, `.github/workflows/claude-review.yml`, `.claude/review/claude-review.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Pakiet recenzenta

#### Automated

- [x] 1.1 Pakiet instaluje się z lockfile: `npm ci --prefix tools/code-reviewer` — ae786bb
- [x] 1.2 Typy i testy pakietu przechodzą: `npm run review:check` — ae786bb
- [x] 1.3 Bramka korzenia przechodzi bez zmian w zależnościach korzenia: `npm run typecheck && npm run lint && npm test` — ae786bb
- [x] 1.4 Pusty diff daje kod 2 bez klucza: `printf '' | npm run --silent review; test $? -eq 2` — ae786bb

#### Manual

- [ ] 1.5 Lokalny przegląd `main~1...main` z kluczem daje JSON z werdyktem i linię użycia; wynik zapisany w planie

### Phase 2: CI — wymagany check `ai-review`

#### Automated

- [x] 2.1 Testy workflow przechodzą: `npm run review:check` — 2a0d649
- [x] 2.2 YAML jest poprawny (`review.yml`, `action.yml`, `ci.yml`) przez `npx --yes js-yaml` — 2a0d649
- [x] 2.3 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — 2a0d649

#### Manual

- [ ] 2.4 PR testowy z kodem: komentarz `ai-cr:summary`, etykieta i wynik checku zgodne z werdyktem
- [ ] 2.5 PR tylko z dokumentacją kończy się `skipped`, check przechodzi
- [ ] 2.6 Etykieta inna niż `ai-cr:review` kopiuje ostatni wynik bez wywołania modelu

### Phase 3: Evale promptfoo

#### Automated

- [x] 3.1 Testy pakietu z testem zgodności pathspec przechodzą: `npm run review:check` — f8f1029
- [x] 3.2 Konfiguracje promptfoo są poprawne: `npm --prefix tools/code-reviewer/evals run validate` — f8f1029
- [x] 3.3 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — f8f1029

#### Manual

- [ ] 3.4 `npm run evals:review`: wszystkie przypadki zgodne z `expect`; wynik i koszt w planie

### Phase 4: Dokumentacja

#### Automated

- [x] 4.1 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — 7136ef4
- [x] 4.2 Brak odwołań do `scripts/code-review` w dokumentach — 7136ef4

#### Manual

- [ ] 4.3 Ruleset `main` z wymaganymi `check` i `ai-review` ustawiony po pierwszym zielonym przebiegu
