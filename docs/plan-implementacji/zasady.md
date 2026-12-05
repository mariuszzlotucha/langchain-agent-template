# Zasady globalne i fokus przeglądu

## Global Constraints

- **Node:** `engines.node` = `>=22.12`, bo tego wymaga `nestjs-pino` 5.3.2. Plik `.nvmrc` = `22`.
- **ESM:** `"type": "module"`, `module` i `moduleResolution` = `NodeNext`. Importy względne mają rozszerzenie `.js`.
- **Wersje** przypinamy dokładnie, bez `^`, `~` i `latest`. Każde zadanie, które dodaje pakiet, podaje jego wersję.
- **Biome:** `noExplicitAny` = error, `noNonNullAssertion` = error. Obowiązuje także w testach.
- **Granice modułów** pilnuje `tests/unit/architecture.test.ts`:
  - `@nestjs/*` tylko w `src/api/**` (ADR 0001);
  - `src/domain/**` nie importuje `langchain`, `@langchain/*`, `@nestjs/*`, `langsmith` ani `pg`;
  - `src/**` nie importuje niczego z `tests/`;
  - w `src/graphs/**` nie ma `Annotation`, stan grafu definiuje tylko `StateSchema`.
- **Konfiguracja wywołań.** Każde wywołanie agenta, grafu i workflow dostaje:
  - `recursionLimit: env.RECURSION_LIMIT`;
  - `signal`;
  - `callbacks: core.tracing.callbacks`;
  - `runName`, `tags` i `metadata`;
  - `configurable.thread_id` z `threadIds.*`, jeśli ma checkpointer.

  W `thread_id`, `metadata`, `tags` i `context` jest tylko `userIdHash`, nigdy surowe `userId`. Powód: `thread_id` trafia do metadanych LangSmith.

  `callbacks: core.tracing.callbacks` są obowiązkowe także przy bezpośrednim `model.invoke`. Przy `LANGSMITH_TRACING=true` wywołanie modelu albo agenta bez nich wysyła trace przez domyślny tracer LangChain. Ten tracer używa klienta-singletonu bez anonymizera, więc PII i sekrety idą do LangSmith bez maskowania. Core dokłada go do każdego wywołania, w którego callbackach nie ma handlera o nazwie `langchain_tracer` (`@langchain/core/dist/callbacks/manager.js:535-538`, ustalenie 16). Pilnuje tego test „always includes the given callbacks” (`tests/unit/agents/run-config.test.ts`). Ograniczenie: skrypty (`scripts/model-check.ts`) i ewaluacje, które wołają model bez `core.tracing.callbacks`, przy `LANGSMITH_TRACING=true` wysyłają trace bez maskowania. Uruchamiaj je z `LANGSMITH_TRACING=false` albo przekaż im `core.tracing.callbacks`.
- **Kwoty** to liczby całkowite w groszach. Pola mają sufiks `Minor`.
- **Ponawianie modelu agenta** jest tylko w middleware. Model agenta ma `maxRetries: 0`, a stos ma `modelRetryMiddleware({ onFailure: "error" })`. Pozostałe modele mają `maxRetries: env.MODEL_MAX_RETRIES`.
- **`tsx`** uruchamia tylko `scripts/` i `evals/`. Nie uruchamia kodu, który importuje `@nestjs/*`, bo esbuild nie emituje metadanych dekoratorów (sprawdzone).
- **Cache Vitest:** po zmianie flag dekoratorów w `tsconfig.json` uruchom `rm -rf node_modules/.vitest-cache`. Vitest nie unieważnia cache po zmianie `tsconfig` (sprawdzone).
- **Język:** identyfikatory i komentarze w kodzie po angielsku. Stałe teksty dla użytkownika końcowego po polsku.
- **Testy** importują kod produkcyjny i nigdy go nie kopiują (README, zasada 8).
- **Commity:** jeden na zadanie, format Conventional Commits.

## Review Focus

1. **Dwa żądania naraz w tej samej rozmowie** (podwójne kliknięcie, dwie karty).
   - Oczekiwane: drugie żądanie dostaje `409 THREAD_BUSY`, a checkpoint nie miesza dwóch biegów.
   - Test: zadanie 7.4.
2. **Decyzja dla przerwania, które już nie czeka** (nieaktualny UI albo ponowne zatwierdzenie z nowym `Idempotency-Key`).
   - Oczekiwane: `409 NO_PENDING_APPROVAL`, a narzędzie nie wykonuje się drugi raz.
   - Sam LangGraph nie zgłasza tu błędu, tylko zwraca stan (sprawdzone).
   - Test: zadanie 7.5.
3. **Klient zamyka kartę w trakcie strumienia.**
   - Oczekiwane: wywołanie modelu zostaje przerwane przez `signal`, a lease wątku jest zwolniony.
   - `req.on("close")` nie wykrywa rozłączenia po odczytaniu body (sprawdzone). Trzeba użyć `res.on("close")`.
   - Test: zadanie 7.4.
4. **Dostawca modelu nie działa.**
   - Oczekiwane: kolejne próby, potem model zapasowy. Bez modelu zapasowego klient dostaje zdarzenie `error`.
   - Tekst „Model call failed after 3 attempts…” nigdy nie może trafić do klienta jako odpowiedź. To zachowanie domyślnego `onFailure: "continue"` (sprawdzone).
   - Test: zadanie 5.3.
5. **Identyfikator z `:` albo spoza `[A-Za-z0-9_-]`** (tenant, rozmowa, ticket, nagłówki tożsamości).
   - Taki identyfikator mógłby skleić `thread_id` dwóch użytkowników.
   - Oczekiwane: odrzucenie z kodem `400` dla parametrów i `401` dla nagłówków tożsamości.
   - Test: zadania 2.3 i 7.2.
