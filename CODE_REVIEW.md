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

## 5. Przegląd Claude'a w PR

Etykieta `claude-review` na PR uruchamia doradczy przegląd (`.github/workflows/claude-review.yml`). Prompt jest w `.claude/review/claude-review.md` i jest czytany z gałęzi bazowej, więc zmiana promptu działa dopiero po merge'u. Przegląd nie blokuje merge'a. Wymagany check `ai-review` z własnym recenzentem dochodzi w zadaniu 11.28 (T25). Wymaga sekretu `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`).
