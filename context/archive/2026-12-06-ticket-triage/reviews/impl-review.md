<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Triage ticketu ze szkicem odpowiedzi albo eskalacją

- **Plan**: context/changes/ticket-triage/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria: `npm run typecheck` OK, `npm run lint` OK, `npm test` 68 files / 683 tests, `npm run test:integration` 8 files / 54 tests. Manual rows 4.4–4.6 pending (unchecked).

## Findings

### F1 — Uszkodzony szkic z modelu kończy triage błędem 500

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/graphs/ticket-triage/graph.ts:47-51, src/graphs/ticket-triage/nodes/draft-reply.ts:54-58, src/graphs/ticket-triage/schemas.ts:28
- **Detail**: `draft_reply` nie ma `retryPolicy` ani `timeout`. Prawdziwy model może zwrócić szkic dłuższy niż 2000 znaków albo id cytowania spoza `^S\d{1,2}$`. Wtedy parser rzuca `OutputParserException`/`ZodError`, a bieg kończy się 500 zamiast eskalacją. Plan nie mówi, co zrobić w tym przypadku.
- **Fix A ⭐ Recommended**: Złap błąd parsowania w `draft_reply` i idź do `escalate` z `unverified_citations` (bez nowego powodu w domenie).
  - Strength: Pracownik zawsze dostaje wynik; zostaje zestaw powodów z planu i domeny.
  - Tradeoff: Szkic, który dałoby się poprawić ponowieniem, od razu trafia do leada.
  - Confidence: HIGH — ten sam wzorzec co przy zerze poprawnych cytowań.
  - Blind spot: Jak często prawdziwy model przekracza limit.
- **Fix B**: Daj `draft_reply` tę samą `retryPolicy` (tylko błędy parsowania) co `classify`, a po wyczerpaniu prób eskaluj.
  - Strength: Mniej niepotrzebnych eskalacji.
  - Tradeoff: Do 3 dodatkowych wywołań modelu; więcej kodu.
  - Confidence: MED — po wyczerpaniu prób LangGraph rzuca błąd, więc i tak trzeba go złapać.
  - Blind spot: Koszt na prawdziwym modelu.
- **Decision**: FIXED (Fix A): błąd parsowania szkicu → escalate z unverified_citations; testy dla za długiego szkicu i złego id

### F2 — Powtórzona odpowiedź wznowienia omija sprawdzenie roli

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/api/common/idempotency/idempotency.interceptor.ts:53-55, src/api/tickets/triage.service.ts:116
- **Detail**: `IdempotencyInterceptor` działa przed handlerem, a `assertRole(identity, ROLES.supportLead)` jest w serwisie. Użytkownik tego samego tenanta bez `support:lead`, który zna klucz (min. 8 znaków), ścieżkę i body, dostaje zapisaną odpowiedź 200 (assignee, category, priority). Klucz jest w zakresie tenanta, nie użytkownika. Dane nie wychodzą poza tenant.
- **Fix A ⭐ Recommended**: Dodaj `identity.userIdHash` do zakresu klucza w interceptorze (np. do `requestHash`).
  - Strength: Naprawia problem dla każdej przyszłej trasy z interceptorem (S-06 zwroty).
  - Tradeoff: Inny użytkownik z tym samym kluczem dostanie 422 zamiast odpowiedzi; zmiana w kodzie wspólnym.
  - Confidence: HIGH — jedna linia w obliczeniu hasha i test.
  - Blind spot: Czy S-06 chce idempotencji ponad użytkownikami (np. ponowienie z innego klienta tego samego leada — ten sam hash, OK).
- **Fix B**: Sprawdzaj rolę przed interceptorem (guard albo dekorator roli na trasie).
  - Strength: Kolejność authz zgodna z intuicją.
  - Tradeoff: Nowy mechanizm ról obok `assertRole` w serwisach; odbiega od obecnego wzorca.
  - Confidence: MED — wymaga nowego guarda.
  - Blind spot: Wpływ na inne kontrolery.
- **Decision**: FIXED (Fix A): requestHash(method, path, body, actorUserIdHash); test: inny użytkownik tenanta z tym samym kluczem → 422. Zostaje: ten sam użytkownik z innym zestawem ról w nagłówku nadal dostaje powtórkę

### F3 — Timeout węzła classify krótszy niż timeout modelu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/graphs/ticket-triage/graph.ts:44
- **Detail**: Plan zadał `timeout: 30_000`. LangGraph stosuje go do każdej próby (`pregel/retry.js:47`, `runAttemptWithTimeout`), a `MODEL_TIMEOUT_MS` to domyślnie 60 s na próbę plus `MODEL_MAX_RETRIES`. Wolne, ale poprawne wywołanie jest ucinane przez węzeł, ponowienia modelu nie mają miejsca, a `NodeTimeoutError` mapuje się na 500 INTERNAL. To wada planu, nie implementacji.
- **Fix A ⭐ Recommended**: Usuń `timeout` z węzła i zostaw limit całemu biegowi (`RUN_TIMEOUT_MS` + sygnał) i modelowi (`MODEL_TIMEOUT_MS`).
  - Strength: Jedno źródło limitów czasu; błąd przekroczenia czasu już mapuje się na `RUN_TIMEOUT`.
  - Tradeoff: Odejście od planu i zadania 6.1 (timeout węzła).
  - Confidence: HIGH — tak działają rozmowy.
  - Blind spot: Zadanie 6.1 może wymagać timeoutu węzła w teście.
- **Fix B**: Wylicz timeout węzła z env (`MODEL_TIMEOUT_MS × (1 + MODEL_MAX_RETRIES)`) i mapuj `NodeTimeoutError` na `RUN_TIMEOUT`.
  - Strength: Zachowuje timeout węzła z planu.
  - Tradeoff: Więcej kodu; zależność grafu od dwóch zmiennych env.
  - Confidence: MED.
  - Blind spot: Gdzie mapować `NodeTimeoutError` (rdzeń vs API).
- **Decision**: FIXED (Fix A): usunięty timeout węzła classify; komentarz w graph.ts, addendum w planie

### F4 — Limit 300 znaków na nieużywanym polu rationale

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/graphs/ticket-triage/schemas.ts:19
- **Detail**: `rationale: z.string().max(300)` może zepsuć klasyfikację, a `classify` odrzuca to pole. Model, który trzy razy napisze więcej niż 300 znaków, kończy bieg błędem. Limit pochodzi z planu.
- **Fix**: Zostaw `max(300)` w opisie dla modelu, ale przytnij `rationale` (`.transform`) zamiast odrzucać, albo usuń `.max(300)`.
- **Decision**: FIXED: rationale bez .max(300); test z rationale 1000 znaków

### F5 — Polityka ponowień classify bez testu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: src/graphs/ticket-triage/graph.ts:32-46
- **Detail**: `isParseError` i `retryPolicy` nie są uruchamiane w żadnym teście; `SchemaRoutedModel` nigdy nie rzuca błędu parsowania.
- **Fix**: Test grafu: pierwsze wywołanie classify zwraca złą wartość (ZodError), drugie poprawną → bieg kończy się sukcesem; plus błąd innego typu nie jest ponawiany.
- **Decision**: FIXED: testy ponowienia classify po ZodError i braku ponowienia innego błędu

### F6 — Komentarz o rozłączeniu klienta w interceptorze jest nieprawdziwy

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/idempotency/idempotency.interceptor.ts:61-64, 85-87
- **Detail**: Nest 12.6.3 dokłada `takeUntil(disconnect$)` tylko do handlerów zwracających Observable; `resume` zwraca Promise, więc odsubskrybowanie przy rozłączeniu nie następuje. Gdyby handler zwrócił Observable, klucz zostałby zwolniony w trakcie efektu ubocznego.
- **Fix**: Popraw komentarz i nie zwalniaj klucza przy samym odsubskrybowaniu (`finalize`), tylko przy błędzie.
- **Decision**: FIXED: usunięte zwalnianie klucza przy samym odsubskrybowaniu (finalize), poprawiony komentarz

### F7 — Ponowione wznowienie może zapisać audyt dwa razy

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/graphs/ticket-triage/nodes/escalate.ts:24-31
- **Detail**: `audit.append` idzie przed zapisem checkpointu. Timeout albo błąd checkpointu po audycie zwalnia klucz idempotencji; ponowienie uruchamia `escalate` znowu i dopisuje drugi `triage.escalated`.
- **Fix**: Przy adapterze Postgres dla `AuditLog` (S-06, zadanie 10.2) zapis idempotentny po `(tenant, subjectId, interruptId)`; dopisać do planu S-06.
- **Decision**: FIXED: wymaganie idempotentnego zapisu triage.escalated dopisane do zadania 10.2 (etap-10)

### F8 — Nieograniczony wzrost: notes, audyt w pamięci, triage bez limitu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/graphs/ticket-triage/state.ts:43-49, src/composition.ts:276, src/api/tickets/triage.service.ts:152-160
- **Detail**: `notes` rośnie z każdym biegiem; `InMemoryAuditLog` działa też przy `PERSISTENCE=postgres` (udokumentowane do S-06); każdy `POST /triage` na zakończonym tickecie to pełny bieg z kosztem modelu, bez limitu żądań (10.4, S-10); triage nie przerywa biegu po rozłączeniu klienta (w odróżnieniu od `ConversationsService`).
- **Fix**: Zostawić; limit żądań w S-10, audyt w S-06. Opcjonalnie przyciąć `notes` do ostatnich N.
- **Decision**: ACCEPTED: limit żądań w S-10, trwały audyt w S-06

### F9 — costUsd = null także przy braku ceny modelu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/api/tickets/triage.service.ts:151,197, src/observability/run-usage.ts:71-72,91
- **Detail**: Plan: `null`, gdy żadne wywołanie nie miało `usage_metadata`. `RunUsageCollector` daje `null` także, gdy choć jedno wywołanie nie ma ceny w tabeli. Spójne z rozmowami.
- **Fix**: Zaakceptować i dopisać zdanie do planu (Critical Implementation Details).
- **Decision**: FIXED: addendum w planie (Critical Implementation Details)

### F10 — Migracja 003: CREATE INDEX bez CONCURRENTLY

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/memory/migrations.ts:67-72
- **Detail**: Indeks powstaje w transakcji migracji i blokuje zapisy do `idempotency_keys` na czas budowy. Przy obecnym rozmiarze bez znaczenia; migracja jest addytywna i `IF NOT EXISTS`.
- **Fix**: Zostawić; przy dużej tabeli budować `CONCURRENTLY` poza transakcją.
- **Decision**: ACCEPTED: CONCURRENTLY dopiero przy dużej tabeli
