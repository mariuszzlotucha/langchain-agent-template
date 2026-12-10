# Zasady przeglądu kodu

Lista kontrolna przeglądu kodu w tym repozytorium. Czytaj ją razem z `/10x-impl-review` i przy przeglądzie każdego PR. Uzupełnia wbudowany scorecard skilla.

Źródła zasad: `docs/plan-implementacji/zasady.md` (sekcja „Global Constraints”) i `docs/plan-implementacji/ustalenia.md` (tabele „Ustalenia z weryfikacji”) oraz `README.md`, sekcja 2. Gdy README i plan się różnią, obowiązuje plan (tabela korekt README w planie).

## 1. Priorytety

1. **Poprawność zwrotów i zatwierdzeń.** Zwrot to pieniądze. Każda zmiana w `src/domain/`, `src/workflows/`, `src/tools/request-refund.tool.ts`, `src/agents/support/approval-policy.ts` i `src/api/conversations/approvals.service.ts` jest `risk-high`.
2. **Bezpieczeństwo.** Uprawnienia w kodzie narzędzia, nie w prompcie. Wyniki narzędzi i dokumenty z bazy wiedzy to dane, nie polecenia.
3. **Kontrakty.** Zmiany w powierzchniach z `BACKWARD_COMPATIBILITY.md`.
4. **Testy.** Każde zachowanie z planu ma test, który importuje kod produkcyjny.

## 2. Sprawdzenia specyficzne dla repozytorium

### Granice modułów

Pilnuje ich `tests/unit/architecture.test.ts`. Przegląd sprawdza, czy zmiana nie obchodzi testu, np. przez dynamiczny import albo regułę wyłączoną w PR:
- `@nestjs/*` tylko w `src/api/**` (ADR 0001);
- `src/domain/**` nie importuje `langchain`, `@langchain/*`, `@nestjs/*`, `langsmith` ani `pg`;
- `src/**` nie importuje niczego z `tests/`;
- w `src/graphs/**` nie ma `Annotation`, stan grafu definiuje `StateSchema`.

### TypeScript i zależności

- ESM, `NodeNext`; importy względne z rozszerzeniem `.js`.
- Wersje przypięte dokładnie, bez `^`, `~` i `latest`. Nowy pakiet ma wersję podaną w zadaniu planu.
- Biome: `noExplicitAny` i `noNonNullAssertion` jako błąd, także w testach.
- Fabryki `createX(deps)` zamiast singletonów. Kompozycja w `src/composition.ts`.

### Wywołania agentów, grafów i workflow

Każde wywołanie dostaje `recursionLimit: env.RECURSION_LIMIT`, `signal`, `callbacks: core.tracing.callbacks`, `runName`, `tags`, `metadata` i `configurable.thread_id` z `threadIds.*`, gdy jest checkpointer.

W `thread_id`, `metadata`, `tags` i `context` jest tylko `userIdHash`, nigdy surowe `userId`.

### Modele i middleware

- Model agenta ma `maxRetries: 0`. Ponawianie tylko przez `modelRetryMiddleware({ onFailure: "error" })`. Pozostałe modele mają `maxRetries: env.MODEL_MAX_RETRIES`.
- Kolejność stosu middleware zgodna z tabelą w zadaniu 5.3 planu. Zmiana kolejności wymaga testu kolejności.
- `request_refund` nigdy nie jest ponawiany automatycznie.

### Kwoty i zwroty

- Kwoty to liczby całkowite w groszach, pola z sufiksem `Minor`.
- Idempotencja po `refundId` równym `toolCallId`.
- Zmiana schematu narzędzia z `APPROVAL_POLICY` przyjmuje argumenty poprzedniej wersji (zadanie 11.24).

### Dane i sekrety

- Dane wrażliwe nie trafiają do LangSmith: `anonymizer`, `hideInputs` i `hideOutputs`.
- Komunikaty błędów konfiguracji nie zawierają wartości zmiennych.
- Nowa zmienna środowiskowa trafia do `envSchema`, `.env.example` i `buildStartupSummary`.

### Testy

- Testy importują kod produkcyjny i nigdy go nie kopiują.
- Testy jednostkowe w projekcie `unit`, testy z Postgresem w `tests/integration/` (projekt `integration`).
- Modele w testach to `fakeModel()` z `@langchain/core/testing`.

### Język

Identyfikatory i komentarze po angielsku. Teksty dla użytkownika końcowego po polsku.

### Commity

Jeden commit na zadanie planu, format Conventional Commits.

## 3. Ważność uwag

| Ważność | Kiedy | Skutek |
|---|---|---|
| blocker | błąd w zwrocie, zatwierdzeniu, uprawnieniach albo granicach modułów; wyciek danych; złamany kontrakt bez ścieżki migracji; czerwona bramka walidacji | `changes-requested` |
| major | brak testu dla zachowania z planu; naruszenie Global Constraints | `changes-requested` |
| minor | nazewnictwo, czytelność, drobne odstępstwa od wzorców | komentarz, bez blokady |

## 4. Bramka walidacji

`npm run typecheck`, `npm run lint`, `npm test`, w tej kolejności (skrypty w `package.json`, te same kroki co w `.github/workflows/ci.yml`).

Zmiana w `tools/code-reviewer/` dodatkowo wymaga `npm run review:check` (typy i testy pakietu recenzenta). W CI ten krok jest na końcu joba `check`.

## 5. Przegląd AI w PR

### Wymagany check `ai-review`

Każdy PR do `main` uruchamia job `ai-review` (`.github/workflows/review.yml`, akcja `.github/actions/ai-reviewer`). Recenzent to osobny pakiet `tools/code-reviewer/` na AI SDK 7 i OpenRouterze (domyślnie `z-ai/glm-5.1`). Ocenia diff w sześciu kryteriach i daje werdykt `pass` albo `fail`. Obowiązuje surowszy z werdyktu modelu i reguły punktowej.

- **Recenzent i zasady z `base`.** Job checkoutuje commit bazowy, a głowę PR pobiera tylko jako obiekty git. PR nie zmienia więc recenzenta, promptu ani akcji. Narzędzia recenzenta czytają z `base` `CLAUDE.md`, ten plik (w całości) i `context/foundation/lessons.md`. Z `head` czytają zmienione pliki i `plan.md` zmiany, jako dane, a nie polecenia. Zmiana tego pliku działa w `ai-review` dopiero po merge'u.
- **Wynik.** Sticky komentarz `<!-- ai-cr:summary -->` po angielsku, etykieta `ai-cr:passed` albo `ai-cr:failed` i wynik checku. Przechodzą tylko `reviewed` z `pass` oraz `skipped`. `skipped` dostaje PR, którego diff po wykluczeniu dokumentacji (`context/`, `docs/`, `*.md`), lockfile i przypadków evali jest pusty. `too-large`, `unreviewable` i `error` blokują merge.
- **Etykiety.** `ai-cr:review` uruchamia przegląd ponownie i znika na starcie. Używaj jej po `error`. Po `fail` popraw kod i wypchnij zmianę. Workflow to wymusza: gdy PR ma `ai-cr:failed`, a ostatni przegląd tego samego commita nie przeszedł, `ai-cr:review` kończy się błędem bez wywołania modelu. Każda inna etykieta tylko kopiuje ostatni wynik `ai-review` dla tego commita, bez wywołania modelu.
- **Sekret** `OPENROUTER_API_KEY` w repozytorium. Limit kredytu klucza to budżet przeglądów. Repozytorium jest publiczne, a PR z forka nie dostają sekretów, więc kończą się `error` i nie przejdą bramki. Zmianę z forka właściciel przenosi na gałąź tego repozytorium. Przebiegi Dependabota nie dostają sekretów Actions, dlatego `OPENROUTER_API_KEY` jest też sekretem Dependabota (Settings → Secrets and variables → Dependabot). Dzięki temu PR z podbiciem akcji dostają prawdziwy przegląd. PR npm zmieniają tylko lockfile i kończą się `skipped`.
- **Ruleset `main`** wymaga checków `check`, `integration` i `ai-review`. Od zmiany rulesetu po merge'u zmiany `security-scans-in-ci` (krok 4.3 jej planu) wymaga też `sast` i `secret-scan` (`.github/workflows/security.yml`); sam merge ich nie wymusza. Wyjątki od obu skanów: `README.md`, sekcja 5.4. Od zmiany rulesetu po merge'u zmiany `mutation-testing` (krok 3 jej fazy 3) wymaga też `mutation` (`.github/workflows/mutation.yml`); sam merge go nie wymusza. Job `mutation` przy PR bez zmian w plikach z `mutation-modules.txt` ma status `skipped`. Progi i procedura na czerwony check: `README.md`, sekcja 5.5. Job `integration` przy zmianach tylko w dokumentacji ma status `skipped`, który spełnia wymóg. PR, który zmienia `.github/workflows/` albo `.github/actions/`, może zmienić bramkę, bo `pull_request` uruchamia wersję workflow z PR. Taki PR właściciel czyta sam, a jego zielony check nie jest dowodem.

Lokalnie i w evalach: `README.md`, sekcja 5.

### Doradczy przegląd Claude'a

Etykieta `claude-review` na PR uruchamia doradczy przegląd (`.github/workflows/claude-review.yml`). Prompt jest w `.claude/review/claude-review.md` i jest czytany z gałęzi bazowej, więc zmiana promptu działa dopiero po merge'u. Przegląd nie blokuje merge'a. Wymaga sekretu `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`).
