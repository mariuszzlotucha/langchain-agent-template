<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Odpowiedzi z bazy wiedzy z cytowanym źródłem

- **Plan**: context/changes/knowledge-base-answers/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Automated: `npm run typecheck`, `npm run lint`, `npm test` (597), `npm run test:integration` (50) — PASS. Manual 2.3–2.5, 3.3–3.4, 4.3–4.4 oczekują (nieodhaczone).

## Findings

### F1 — Błąd zapytania o manifest daje 500 zamiast 503 na /v1/ready

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/health/health.controller.ts:41
- **Detail**: `SELECT 1` jest w `try` i mapuje błąd na `UPSTREAM_UNAVAILABLE` (503), ale `checkIndexReadiness` jest poza `try`. Błąd puli po `SELECT 1` albo brak tabeli `kb_index_versions` (nie uruchomiono `db:setup`) daje `500 INTERNAL`. Probe gotowości dostaje błąd serwera zamiast „niegotowy”.
- **Fix**: Owinąć `checkIndexReadiness` w `try/catch` mapujący błąd na `AppError("UPSTREAM_UNAVAILABLE", …, { cause })` i dodać test kontrolera z rzucającym fałszywym `indexVersions`.
- **Decision**: FIXED

### F2 — Brak testu: usuwanie w jednej wersji nie rusza drugiej

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/integration/pg-vector-index.test.ts:99-111
- **Detail**: Test dwóch wersji sprawdza `upsert`, `search` i `existingHashes`. Ani `deleteStale`, ani `deleteMissingSources` w `v1` nie są sprawdzane względem wierszy `v2`. SQL filtruje po `index_version` poprawnie, ale to najbardziej ryzykowna ścieżka usuwania i nic nie chroni jej przed regresją.
- **Fix**: Dodać test: upsert tego samego fragmentu do `v1` i `v2`, `v1.deleteMissingSources("t1", [])` i `v1.deleteStale(...)`, potem wyszukiwanie `v2` nadal zwraca fragment.
- **Decision**: FIXED

### F3 — Dwie równoległe ingestion tego samego tenanta i wersji kasują sobie źródła

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/ingestion/ingest.ts:62
- **Detail**: `deleteMissingSources` usuwa każde źródło tenanta i wersji, którego nie ma w bieżącym katalogu. Dwa przebiegi `npm run ingest` z różnych katalogów dla tego samego tenanta i wersji usuną nawzajem swoje źródła. `upsert` jest bezpieczny (`ON CONFLICT DO NOTHING`), ale nie ma blokady na parę tenant/wersja.
- **Fix A ⭐ Recommended**: Udokumentować w README i w komentarzu `ingestDocuments`: jedna ingestion na tenanta i wersję naraz, katalog to pełny stan bazy wiedzy.
  - Strength: Zgodne z planem (katalog = pełny stan, odpowiednik `cleanup: "full"` z ADR 0003); zero kodu.
  - Tradeoff: Ochrona tylko przez dyscyplinę operatora.
  - Confidence: HIGH — CLI uruchamia operator, nie ruch użytkowników.
  - Blind spot: Przyszłe automaty (CI, cron) mogą uruchomić dwa przebiegi.
- **Fix B**: W CLI brać `pg_advisory_lock` na hash `(tenant, wersja)` przez cały przebieg ingestion.
  - Strength: Wyklucza wyścig twardo, także dla automatów.
  - Tradeoff: Nowa metoda w porcie albo logika poza portem; więcej kodu i test wyścigu.
  - Confidence: MED — blokada sesyjna na czas wywołań embeddingów trzyma połączenie długo.
  - Blind spot: Nie sprawdzono rozmiaru puli w CLI.
- **Decision**: FIXED (Fix A)

### F4 — CLI ingest buduje cały rdzeń i wymaga kluczy modelu czatu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Pattern Consistency
- **Location**: scripts/ingest.ts:45
- **Detail**: `createCore(env)` tworzy modele czatu i oba agenty tylko po to, żeby dostać `pool` i `embeddings`. `scripts/index-versions.ts` i `scripts/db-setup.ts` używają samego `createPgPool`. Ingest wymaga więc kluczy dostawcy czatu.
- **Fix A ⭐ Recommended**: Zbudować w skrypcie tylko pulę (`createPgPool`) i embeddingi (fabryka użyta w `composition.ts`), jak `index-versions.ts`.
  - Strength: Spójne z pozostałymi skryptami; mniej zależności od env.
  - Tradeoff: Skrypt sam składa dwa elementy zamiast brać gotowy rdzeń.
  - Confidence: MED — trzeba sprawdzić, czy fabryka embeddingów jest wyeksportowana.
  - Blind spot: Tracing/anonimizacja z rdzenia przy wywołaniach embeddingów.
- **Fix B**: Zostawić `createCore` i dopisać wymaganie kluczy do README.
  - Strength: Zero zmian kodu; rdzeń zapewnia tę samą konfigurację co aplikacja.
  - Tradeoff: Niepotrzebne zależności przy ingestion.
  - Confidence: HIGH — działa dziś.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A)

### F5 — runMigrations powiela logikę withTransaction

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/memory/migrations.ts:76-109
- **Detail**: Nowy `src/adapters/pg-transaction.ts` kopiuje obsługę BEGIN/ROLLBACK/`release(broken)` z `runMigrations`. Dwie kopie tej samej logiki.
- **Fix**: Przenieść `withTransaction` w miejsce dostępne dla `src/memory` i `src/adapters` (np. `src/memory/pg-transaction.ts`) i użyć go w `runMigrations`.
- **Decision**: FIXED

### F6 — Koszt połączeń i zapytań: search w transakcji, ingestion per źródło

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/adapters/pg-vector-index.ts:65, src/ingestion/ingest.ts:40-60
- **Detail**: Każdy `search` trzyma połączenie na 5 rund (BEGIN, 2× SET LOCAL, zapytanie, COMMIT), a multi-query robi do 3 naraz na wywołanie narzędzia. Ingestion robi 3 zapytania i jedno `embedDocuments` na źródło. Dla bazy wiedzy szablonu wystarcza; przy dużym ruchu lub tysiącach plików nie.
- **Fix**: Dopisać w README (sekcja wersji indeksu / rozmiar puli) uwagę o ~3 połączeniach na równoległą rozmowę i o skali ingestion.
- **Decision**: FIXED

### F7 — loadMarkdownDir podąża za dowiązaniami symbolicznymi

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/ingestion/load-markdown.ts:92-94
- **Detail**: `stat` i `readFile` idą za symlinkiem, więc `*.md` w `--dir` może wciągnąć plik spoza katalogu. Wejście to katalog operatora, więc ryzyko niskie.
- **Fix**: Użyć `lstat` i pomijać `isSymbolicLink()`, z testem.
- **Decision**: FIXED

### F8 — EMBEDDING_DIMENSIONS: maksimum spadło z 3072 do 2000

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/config/env.ts:79
- **Detail**: Zgodne z planem i z limitem HNSW (migracja 001 i tak padłaby powyżej 2000), ale `.env` z 3072 przestaje startować. Zmiana kontraktu konfiguracji.
- **Fix**: Wspomnieć w opisie PR (sekcja zmian łamiących) obok wymaganego `index-versions record --version v1` po migracji 002.
- **Decision**: FIXED (opis PR)
