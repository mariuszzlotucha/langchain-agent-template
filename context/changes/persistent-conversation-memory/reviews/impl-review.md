<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Pamięć rozmowy w Postgresie (S-04)

- **Plan**: context/changes/persistent-conversation-memory/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Bramka `npm run typecheck && npm run lint && npm test && npm run test:integration` przeszła z kodem 0: 480 testów jednostkowych, 28 integracyjnych. Wiersze Manual 1.3, 2.3, 2.4, 4.3, 4.4 i 4.5 czekają na sprawdzenie.

Zmiany EXTRA (Scope Discipline):
- `src/config/startup-summary.ts:33`: brak adresu bazy pokazuje się jako `"none"`. Zatwierdzone przez użytkownika.
- `tests/unit/api/conversations.service.test.ts:100`: klucz nadpisania w teście.
- `tests/unit/memory/postgres.test.ts`: nowy plik testów.
- `scripts/db-setup.ts`: `ConfigError` przy braku `DATABASE_URL`.
- `createTestDatabase`: osobna baza dla każdego pliku testów.
- `PgIdempotencyStore`: ponowna próba w `begin`.

Wszystkie te zmiany są nieszkodliwe.

## Findings

### F1 — Pule pg bez nasłuchu `error`: padnięcie bezczynnego klienta wywraca proces

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/memory/postgres.ts:25-27, src/composition.ts:202
- **Detail**: Gdy bezczynny klient padnie (restart bazy, zerwana sieć), `pg-pool` wywołuje `pool.emit("error", err, client)` (`pg-pool/index.js:62`). W `src/` nikt nie nasłuchuje tego zdarzenia, więc Node rzuca nieobsłużony wyjątek i proces pada. `PostgresStore` ma własną pulę (`store/index.js:28`), także bez nasłuchu.
- **Fix A ⭐ Recommended**: `createPgPool` podpina `pool.on("error", …)`, który loguje błąd przez `describeErrorForLog`. Pula store dostaje taki sam nasłuch po `store.start()`, przez publiczne pole, jeśli typy na to pozwalają, a w przeciwnym razie przez opakowanie. Do tego test jednostkowy, że emisja `error` nie rzuca.
  - Strength: chroni proces przed restartem bazy, czyli typowym zdarzeniem na produkcji.
  - Tradeoff: dostęp do puli `PostgresStore` może wymagać pola prywatnego (`core`).
  - Confidence: HIGH — zachowanie potwierdzone w `pg-pool/index.js:62`.
  - Blind spot: nie sprawdzono, czy `PostgresStore` ma własny nasłuch w nowszych wersjach.
- **Fix B**: nasłuch tylko na puli rdzenia, a ryzyko puli store opisane w `ustalenia.md`.
  - Strength: bez sięgania do pól prywatnych biblioteki.
  - Tradeoff: proces nadal może paść przez pulę store.
  - Confidence: MED — pula store ma ruch dopiero w S-05.
  - Blind spot: nie wiadomo, czy pula store trzyma bezczynne połączenia już teraz.
- **Decision**: FIXED (Fix A): nasłuch `error` na puli rdzenia i puli store (`postgresStorePool`), log `postgres pool error` w rdzeniu, testy w `tests/unit/memory/postgres.test.ts` i `tests/unit/composition.test.ts`

### F2 — Brak `connectionTimeoutMillis`: `/v1/ready` może wisieć

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/memory/postgres.ts:15-23
- **Detail**: W `pg-pool` domyślnie `connectionTimeoutMillis = 0`. Zapytanie czeka więc bez końca na połączenie albo w kolejce przy wyczerpanej puli (`index.js:206,250`). `statement_timeout` tego nie obejmuje. Zamiast `503` sonda `/v1/ready` może wisieć, tak samo `acquire` i `release` lease.
- **Fix**: dodać `connectionTimeoutMillis: 5_000` w `pgPoolConfig` i rozszerzyć test jednostkowy `pgPoolConfig`.
- **Decision**: FIXED: `connectionTimeoutMillis: 5_000` w `pgPoolConfig`, test `pgPoolConfig` rozszerzony

### F3 — Domykanie przerwanych wywołań zamknie oczekujące zatwierdzenie HITL w S-06

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Architecture
- **Location**: src/middleware/dangling-tool-calls.ts:47-52
- **Detail**: Middleware w `beforeAgent` domyka każde `tool_call` bez `ToolMessage`. Gdy w S-06 `request_refund` z `humanInTheLoopMiddleware` czeka na zatwierdzenie w checkpoincie, nowa wiadomość użytkownika zamknie to wywołanie tekstem „Wywołanie przerwane przed wynikiem.”. Dziś HITL nie działa, więc nic się nie psuje.
- **Fix A ⭐ Recommended**: dopisać ryzyko do planu S-06 (`docs/plan-implementacji/` albo `follow-ups/review-fixes.md`) z testem: wiadomość na wątku z oczekującym `__interrupt__`.
  - Strength: decyzja zapada tam, gdzie powstaje HITL, z pełnym kontekstem.
  - Tradeoff: ryzyko zostaje w kodzie do S-06.
  - Confidence: HIGH — dziś nie ma `interrupt` na tym wątku.
  - Blind spot: zachowanie `beforeAgent` przy wznowieniu `Command({ resume })` niesprawdzone.
- **Fix B**: już teraz pomijać domykanie, gdy stan ma oczekujące przerwanie.
  - Strength: brak ukrytej pułapki.
  - Tradeoff: kod bez testu realnego przypadku, bo HITL jeszcze nie istnieje.
  - Confidence: LOW — API stanu przerwania w middleware niesprawdzone.
  - Blind spot: kształt stanu HITL.
- **Decision**: FIXED (Fix A): scenariusz 6 w kroku 1 zadania 5.4 (`docs/plan-implementacji/etap-05-agent.md`)

### F4 — `PgIdempotencyStore.complete` bez warunku stanu; brak czyszczenia starych kluczy

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/adapters/pg-idempotency-store.ts:57-68
- **Detail**: `UPDATE … WHERE tenant_id = $1 AND key = $2` nie sprawdza `state = 'in_progress'` ani `request_hash`. Spóźnione `complete` po wygaśnięciu klucza i jego nowym przejęciu nadpisze nowy wpis. Wygasłe wiersze znikają tylko wtedy, gdy wróci ten sam klucz, więc tabela rośnie bez końca. Port jeszcze nie ma konsumenta (S-06).
- **Fix**: dodać `AND state = 'in_progress'` do `UPDATE` z testem kontraktu. Okresowe czyszczenie po `created_at` dopisać do planu S-06.
  - Strength: zamyka wyścig, zanim interceptor zacznie korzystać z portu.
  - Tradeoff: sygnatura `complete` bez hasha nie odróżni dwóch posiadaczy tego samego hasha.
  - Confidence: MED — scenariusz wymaga biegu dłuższego niż 24 h.
  - Blind spot: zachowanie interceptora z S-06.
- **Decision**: FIXED: `complete` zapisuje wynik tylko przy `in_progress` (oba adaptery, nowy przypadek kontraktu); okresowe czyszczenie dopisane do zadania 7.3 (`etap-07-api-nestjs.md`)

### F5 — Błąd `lease.release()` po wysłaniu nagłówków SSE

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/conversations/conversations.service.ts:114
- **Detail**: Z Postgresem `release` może rzucić błąd bazy po rozpoczęciu strumienia. Wątek zwraca wtedy `THREAD_BUSY` do wygaśnięcia lease.
- **Fix**: złapać błąd `release`, zalogować go jako ostrzeżenie i nie rzucać dalej.
- **Decision**: FIXED: błąd `lease.release()` logowany jako `lease release failed` (warn), test w `tests/unit/api/conversations.service.test.ts`

### F6 — `createCore` może zostawić otwarte zasoby, gdy rzuci krok po `createPersistence`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/composition.ts:236-266
- **Detail**: Komentarz `:236` mówi, że zasoby wymagające `close()` powstają na końcu. Tymczasem tracing powstaje przed pulą, a `createSupportAgent` dopiero po puli i store. Wyjątek w tym miejscu zostawi je otwarte. To mało prawdopodobne, bo te kroki są synchroniczne.
- **Fix**: poprawić komentarz albo objąć kroki po `createPersistence` blokiem `try` z zamknięciem zasobów.
- **Decision**: FIXED: `supportAgent` powstaje przed pulą; błąd `conversationAgent` zamyka store i pulę; komentarz poprawiony; test w `tests/unit/composition.test.ts`

### F7 — Wymiar wektora ustala pierwsza migracja

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/memory/migrations.ts:30
- **Detail**: Migracja `001_app_tables` utrwala `EMBEDDING_DIMENSIONS` w `kb_chunks.embedding`. Późniejsza zmiana zmiennej nic nie robi, a błąd wychodzi dopiero przy wstawieniu wiersza. Indeks HNSW przyjmuje najwyżej 2000 wymiarów, a env dopuszcza 3072. `checkpointer.setup()` i `store.setup()` działają poza blokadą doradczą.
- **Fix**: wiersz w `ustalenia.md` z oboma ograniczeniami. Sprawdzenie wymiaru przy `db:setup` dopisać do zadania 4.2 (S-05).
- **Decision**: FIXED: ustalenie 73; sprawdzenie wymiaru przy `db:setup` dopisane do zadania 4.2 (`etap-04-postgres.md`)

### F8 — Job `integration` nie jest wymaganym sprawdzeniem; warunek pominięcia inny niż w planie

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: .github/workflows/ci.yml:84-101
- **Detail**: `CODE_REVIEW.md` §5 wymienia jako wymagane tylko `check` i `ai-review`. Bez `integration` w ruleset da się zmergować PR z czerwonymi testami integracyjnymi. Job używa `needs.check.result == 'success'` zamiast warunku z `check`, a efekt jest ten sam.
- **Fix**: dodać `integration` do wymaganych sprawdzeń w ruleset `main` (ustawienie repozytorium) i w `CODE_REVIEW.md` §5.
- **Decision**: FIXED: `CODE_REVIEW.md` §5 wymienia `integration`; ruleset `main` na GitHubie zmienia właściciel repozytorium

### F9 — Nieograniczona rekurencja w `begin`; nieaktualny komentarz w porcie lease

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/adapters/pg-idempotency-store.ts:50, src/ports/thread-lease.ts:39-40
- **Detail**: `begin` wywołuje samą siebie bez limitu, gdy wpis zniknie między `INSERT` a `SELECT`. Komentarz w `thread-lease.ts` wciąż zapowiada adapter Postgres „w S-04”.
- **Fix**: ograniczyć ponowienie do jednego i poprawić komentarz.
- **Decision**: FIXED: jedno ponowienie w `begin`, potem `in_progress` (409); komentarz w `src/ports/thread-lease.ts`; test `tests/unit/adapters/pg-idempotency-store.test.ts`

### F10 — Wiersze Manual bez wyników

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/persistent-conversation-memory/plan.md (Progress)
- **Detail**: Wiersze 1.3, 2.3, 2.4, 4.3, 4.4 i 4.5 są niezaznaczone, a plan wymaga wpisania wyników do `plan.md`. Nie ma oznak pozornego zaznaczenia.
- **Fix**: przejść kroki ręczne przed archiwizacją i wpisać wyniki.
- **Decision**: ACCEPTED: kroki ręczne 1.3, 2.3, 2.4, 4.3, 4.4, 4.5 robi użytkownik przed archiwizacją
