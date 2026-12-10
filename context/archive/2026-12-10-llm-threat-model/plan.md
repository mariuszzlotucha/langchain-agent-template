# Mapa OWASP LLM Top 10 w modelu zagrożeń — Implementation Plan

## Overview

`docs/THREAT-MODEL.md` dostaje sekcję „OWASP LLM Top 10 (2025)”: wiersz na każde ryzyko LLM01–LLM10 ze statusem, zabezpieczeniem, testem albo evalem i miejscem każdej luki. Dokument pilnuje nowy test Vitest: cytowane ścieżki i nazwy testów muszą istnieć, a mapa musi być kompletna i spójna z `docs/TO-BE-DISCUSSED.md`, `docs/REJECTED.md` i planem. Luki bez decyzji trafiają do nowego zadania 11.29, luki z decyzją do T33, a pozycje, których nie robimy, do R64–R66. Wycinek roadmapy: S-31 (MS-19).

## Current State Analysis

- `docs/THREAT-MODEL.md` (2026-12-06, S-10) ma zasoby, granice zaufania, tabelę 14 zagrożeń z nazwami testów i ryzyka szczątkowe. Nie odwołuje się do OWASP. Pokrywa w praktyce LLM01 (injection z dokumentu i ticketu), LLM02 (PII do modelu, trace'ów i logów; cudza rozmowa), LLM06 (nieuprawniony i podwójny zwrot) i LLM10 (nadużycie kosztu).
- Ścieżki sprawdza tylko ręczne polecenie `grep` w dokumencie (`docs/THREAT-MODEL.md:10`), i tylko dla `src|tests|docs`. Nazw testów nie sprawdza nic. Żaden test w repo nie czyta Markdowna z `docs/`. Najbliższe wzorce: `tests/unit/observability/model-prices.test.ts:19-21` (czyta `.env.example`), `tests/unit/studio/studio-entry.test.ts:33` (czyta `langgraph.json`), `REPO_ROOT` w `tests/support/import-graph.ts:6`.
- Cytaty w dokumencie mają postać `test „<nazwa>” w \`<plik>\`` albo `testy „A” i „B” w \`<plik>\``. Część nazw to przypadki `test.each`, nie nazwy `it` (np. „Status T-123456789” w `tests/unit/middleware/pii-redaction.test.ts:38`).
- Evale: jeden dataset `evals/datasets/support-qa.jsonl` (13 przypadków), ewaluatory w `evals/evaluators/`, progi w `evals/thresholds.ts:2-9`. Job `evals` w `.github/workflows/ci.yml:118-202` działa tylko z `vars.EVALS_ENABLED=true`, bez tego jest zielony z ostrzeżeniem.
- Zabezpieczenia i luki według kategorii (z badania):
  - LLM03: dokładne wersje w `package.json:37-72`, `npm ci`, akcje przypięte do SHA, Dependabot `lockfile-only`, model ze snapshotem w `.env.example:14`, `src/prompts/prompts.lock.json`. Testy: SHA tylko dla `security.yml` i `mutation.yml` (`tools/code-reviewer/tests/security-workflow.test.ts`, `mutation-workflow.test.ts`), hash promptów (`tests/unit/prompts/registry.test.ts`). Luka: brak testu dokładnych wersji i SHA w `ci.yml`, `claude-review.yml`, `review.yml`, `.github/actions/ai-reviewer/action.yml`.
  - LLM04: ingestion tylko `*.md` do 1 MiB, bez symlinków, pusty zbiór odrzucony (`src/ingestion/load-markdown.ts:12,25,43-46`, `src/ingestion/ingest.ts:30`), manifest wersji indeksu. Luki: zaufanie do treści bazy wiedzy (T3, T15), brak audytu ingestion; brak blokady równoległych biegów (`src/ingestion/ingest.ts:22`) to ryzyko niezawodności, nie LLM04.
  - LLM05: `support_answer` ze schematem (`src/agents/support/support.schema.ts:10-18`), SSE przez `JSON.stringify` (`src/api/common/sse/sse-event.ts:36-38`), SQL z parametrami, nic nie wykonuje wyjścia modelu. Luki: zdarzenia `token` niosą surowy tekst przed walidacją (`sse-event.ts:15-17`), `SourceRef.url` to `z.string()` (`src/retrieval/citations.ts:14`), brak opisanego kontraktu renderowania `answer` po stronie klienta.
  - LLM06: trzy narzędzia (`src/tools/tool-names.ts:2-6`), HITL `interruptOn` dla `request_refund` (`src/middleware/stack.ts:59-85`), limity `SUPPORT_LIMITS` (`stack.ts:36-42`), `APPROVAL_POLICY` (`src/agents/support/approval-policy.ts:19`). Luka: żaden test nie przypina pełnej listy narzędzi agenta względem `APPROVAL_POLICY`.
  - LLM07: prompty bez sekretów (limit zwrotu w `src/config/refund-policy.ts`). Canary i ochrona przed wyciekiem: zadanie 11.8 w planie (S-17), niezrobione.
  - LLM08: filtr `tenant_id` i `index_version` w SQL (`src/adapters/pg-vector-index.ts`), kontrakt „search of tenant t2 does not see chunks of t1” (`tests/support/contracts/vector-index.contract.ts`). Luka: brak poziomu dostępu dokumentów (T4); teksty idą do dostawcy embeddingów (T29).
  - LLM09: `validateCitations` (`src/retrieval/citations.ts:81`), `finalizeSupportAnswer` z `needsHuman` (`src/agents/support/finalize.ts:216-271`), `RETRIEVAL_MIN_SCORE`. Groundedness tylko w evalu (`evals/evaluators/groundedness.ts`, próg 0.8). Luki: brak oceny online (T8), tekst `token` przed `needsHuman` (jak LLM05).
- Roadmapa: S-31 `llm-threat-model` ma status `ready` (`context/foundation/roadmap.md:75,358-368`).

## Desired End State

- `docs/THREAT-MODEL.md` ma sekcję „OWASP LLM Top 10 (2025)” z dziesięcioma wierszami LLM01–LLM10. Każdy ma status `pokryte`, `częściowo` albo `luka`, zabezpieczenie (odsyłacz do wiersza tabeli zagrożeń albo plik), test lub eval i miejsce luki (zadanie `11.x`, `T<n>` albo `R<n>`, a przy braku luki „—”).
- Status `pokryte` znaczy: co najmniej jeden test uruchamiany przez `npm test` (albo `npm run review:check` dla `tools/code-reviewer/`). Eval jest dodatkiem i sam nie daje statusu `pokryte`.
- Tabela zagrożeń ma nowe wiersze dla LLM03, LLM04, LLM05, LLM07, LLM08 i LLM09; mapa OWASP odsyła do nich, a nie powtarza ich treści.
- `npm test` uruchamia `tests/unit/docs/threat-model.test.ts`, który pada, gdy:
  - ścieżka w backtickach (`src/`, `tests/`, `docs/`, `evals/`, `scripts/`, `tools/`, `.github/`) nie istnieje;
  - cytowana nazwa testu nie występuje dosłownie w pliku testu, do którego ją przypisano;
  - mapa nie ma dokładnie jednego wiersza dla każdego z LLM01–LLM10, wiersz ma inny status niż trzy dozwolone, wiersz `pokryte` nie cytuje testu albo wiersz `częściowo`/`luka` nie wskazuje miejsca luki;
  - wskazane miejsce luki nie istnieje: `T<n>` bez nagłówka `## T<n>.` w `docs/TO-BE-DISCUSSED.md`, `R<n>` bez wiersza `| R<n> |` w `docs/REJECTED.md`, zadanie `11.x` bez nagłówka `## Zadanie 11.x:` w `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`.
- `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` ma zadanie 11.29, `docs/TO-BE-DISCUSSED.md` ma T33, `docs/REJECTED.md` ma sekcję 12 z R64–R66, a `docs/ZRODLA.md` wymienia OWASP Top 10 for LLM Applications 2025.

Weryfikacja: `npm run typecheck && npm run lint && npm test` zielone; celowe zepsucie jednej nazwy testu albo usunięcie wiersza LLM07 daje czerwony test.

### Key Discoveries:

- Nazwy cytowane w dokumencie bywają przypadkami `test.each`, więc test sprawdza występowanie dosłownego tekstu w pliku, nie listę nazw `it` (`tests/unit/middleware/pii-redaction.test.ts:38`).
- `REPO_ROOT` jest już eksportowany z `tests/support/import-graph.ts:6` i testowany w `tests/unit/architecture.test.ts:245-248`. Nowy test go używa zamiast własnej ścieżki.
- Projekt `unit` w `vitest.config.ts:20-41` obejmuje `tests/**/*.test.ts` poza `tests/integration/**`, więc `tests/unit/docs/` wchodzi do `npm test` bez zmiany konfiguracji.
- Format punktu T: pytanie, kontekst, opcje, rekomendacja z **Wybór**, **Dlaczego**, **Zmiana w planie**, **Wrócić, gdy** (wzór: T30, `docs/TO-BE-DISCUSSED.md:623-643`), wiersz w tabeli podsumowania (`:20-52`) i w tabeli zmian w planie (`:686-713`).
- Format sekcji źródła w `REJECTED.md`: akapit „Przyjęte”, akapit o koncepcjach, które projekt już ma, i tabela `| # | Pozycja | Dlaczego nie | Kiedy wrócić |` (wzór: sekcja 11, `docs/REJECTED.md:164-175`).

## What We're NOT Doing

- Nie zamykamy luk w kodzie. Test dokładnych wersji, SHA we wszystkich workflow, przypięcie listy narzędzi, walidacja `SourceRef.url` i audyt ingestion trafiają do zadania 11.29 i do osobnej zmiany.
- Nie planujemy blokady równoległej ingestion: zostaje ryzykiem szczątkowym (przegląd planu, F3).
- Nie robimy canary ani ochrony przed wyciekiem promptu: to zadanie 11.8 (S-17).
- Nie liczymy evalu jako pokrycia i nie włączamy `EVALS_ENABLED`.
- Nie przepisujemy istniejących wierszy tabeli zagrożeń poza poprawkami cytatów, które wskaże test z fazy 1.
- Nie opisujemy OWASP Top 10 dla aplikacji webowych ani OWASP Agentic: tylko lista LLM 2025.
- Nie zmieniamy `vitest.config.ts`, CI ani `tools/code-reviewer/`.

## Implementation Approach

Najpierw test, potem dokumenty, które on pilnuje. Faza 1 daje test ścieżek i nazw na obecnym dokumencie i poprawia cytaty, które okażą się nieaktualne. Faza 2 tworzy miejsca na luki (11.29, T33, R64–R66, źródło), bo faza 3 będzie się do nich odwoływać, a test sprawdzi, czy istnieją. Faza 3 dopisuje wiersze tabeli zagrożeń i mapę OWASP, a test dostaje reguły mapy (najpierw czerwony na dokumencie bez sekcji, potem zielony).

## Critical Implementation Details

- **Przypisanie cytatu do pliku.** W obrębie jednej linii Markdowna każdy tekst w „…” należy do pierwszej ścieżki w backtickach kończącej się na `.test.ts` albo `.contract.ts`, która stoi po nim w tej samej linii. Cudzysłów bez takiej ścieżki dalej w linii nie jest cytatem testu (np. „Ryzyka szczątkowe” w akapicie wstępu). Jeśli test znajdzie cytat, który nie jest nazwą testu, a stoi przed ścieżką testu, popraw zdanie w dokumencie, nie dodawaj wyjątku w teście.
- **Kolejność faz.** Reguła „miejsce luki istnieje” z fazy 3 wymaga 11.29, T33 i R64–R66 z fazy 2. Nie zmieniaj kolejności.

## Phase 1: Test spójności modelu zagrożeń

### Overview

Nowy test pilnuje ścieżek i cytowanych nazw testów w `docs/THREAT-MODEL.md`. Nieaktualne cytaty, które wykryje, są poprawiane w dokumencie.

### Changes Required:

#### 1. Test dokumentu

**File**: `tests/unit/docs/threat-model.test.ts`

**Intent**: Dokument bez testu się starzeje (ryzyko S-31). Test czyta `docs/THREAT-MODEL.md` z `REPO_ROOT` i zamienia oba ręczne sprawdzenia w twarde asercje w `npm test`.

**Contract**:
- `describe("docs/THREAT-MODEL.md")` z co najmniej dwoma testami:
  - „every path in backticks exists”: ścieżki pasujące do ``/`((?:src|tests|docs|evals|scripts|tools|\.github)\/[^`: ]+)`/g`` istnieją (`existsSync` względem `REPO_ROOT`); komunikat błędu wymienia wszystkie brakujące ścieżki naraz.
  - „every quoted test name is in its test file”: dla każdej linii pary (nazwa, plik) według reguły z „Critical Implementation Details”. Każda nazwa występuje dosłownie w treści pliku. Komunikat wymienia wszystkie brakujące pary.
- Funkcje sprawdzające są w `tests/support/threat-model-doc.ts` (kod produkcyjny ich nie importuje) i przyjmują tekst dokumentu oraz czytnik plików `(path: string) => string | undefined` (`undefined` = brak pliku). Zwracają listę błędów (`string[]`), pustą przy zgodności. Testy dokumentu podają prawdziwy tekst i czytnik z `REPO_ROOT`; testy funkcji podają próbki i czytnik z mapy w pamięci.
- Testy funkcji na próbkach (`describe("threat model checks")`): „testy „A” i „B” w \`tests/x.test.ts\`” daje dwie pary z tym samym plikiem; cudzysłów bez ścieżki testu po nim nie daje pary; nazwa, której nie ma w treści pliku, daje błąd z nazwą i plikiem; brakująca ścieżka daje błąd ze ścieżką.

#### 2. Poprawki cytatów

**File**: `docs/THREAT-MODEL.md`

**Intent**: Usunąć rozjazdy wykryte przez test (zmienione nazwy testów, przeniesione pliki).

**Contract**: Znany rozjazd z prototypu reguły (przegląd planu, F5): w „Ryzykach szczątkowych”, punkt „Reguła telefonu trafia w duże kwoty”, kwota „100 000 000 zł” stoi w „…” przed ścieżką `tests/unit/middleware/pii-redaction.test.ts`; zapisać ją bez cudzysłowu. Każdą inną parę zgłoszoną przez test poprawić na obecną nazwę z pliku testu albo usunąć zdanie, gdy test już nie istnieje (wtedy wskazać inny test tego samego zabezpieczenia). Polecenie `grep` w akapicie „Ścieżki w dokumencie sprawdza polecenie” zastąpić zdaniem, że ścieżki i nazwy testów sprawdza `tests/unit/docs/threat-model.test.ts` w `npm test`.

### Success Criteria:

#### Automated Verification:

- Test parsera najpierw FAIL (przed implementacją funkcji), potem PASS: `npx vitest run --project unit tests/unit/docs/threat-model.test.ts`
- Testy funkcji na próbkach z błędem (brak nazwy w pliku, brak ścieżki) przechodzą i sprawdzają treść komunikatu z nazwą i plikiem: `npx vitest run --project unit tests/unit/docs/threat-model.test.ts`
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Komunikat błędu testu przy zepsutej nazwie wskazuje linię albo nazwę i plik tak, że poprawka nie wymaga szukania

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Miejsca na luki w planie, decyzjach i odrzuconych

### Overview

Każda luka z mapy dostaje miejsce zgodnie z zasadą „Przegląd nowego źródła” z `CLAUDE.md`: plan (zadanie 11.29), decyzja (T33) albo odrzucone (R64–R66). Źródło trafia do `docs/ZRODLA.md`.

### Changes Required:

#### 1. Zadanie 11.29

**File**: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`

**Intent**: Luki, które nie wymagają decyzji, zapisane jako wykonalne zadanie w konwencji etapu 11 (pliki, interfejsy, zasady, testy, commit).

**Contract**: Wiersz `| 11.29 | Luki z mapy OWASP LLM Top 10 | 3.2, 5.2, 10.6, 11.21 |` w tabeli „Zadania etapu 11” i sekcja `## Zadanie 11.29: Luki z mapy OWASP LLM Top 10` ze źródłem (`docs/THREAT-MODEL.md`, sekcja OWASP, zmiana `llm-threat-model`) i pięcioma niezależnymi częściami, każda z testem:
- **LLM03, wersje:** test w `tests/unit/config/package-pins.test.ts`: każda wersja w `dependencies` i `devDependencies` z `package.json` to dokładna wersja (`^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$`), bez `^`, `~`, `*`, `latest` i zakresów.
- **LLM03, akcje:** test w `tools/code-reviewer/tests/action-pins.test.ts` (z `loadSteps` z `tools/code-reviewer/tests/helpers/workflow-steps.ts`): każdy `uses:` we wszystkich `.github/workflows/*.yml` i `.github/actions/*/action.yml` to ścieżka lokalna `./…` albo `owner/repo[/path]@<40 znaków hex>`. Zmiana w `tools/code-reviewer/` uruchamia `npm run review:check`.
- **LLM06, lista narzędzi:** test w `tests/unit/agents/support-tools-policy.test.ts`: narzędzia agenta z `request_refund` to dokładnie `search_knowledge_base`, `get_ticket`, `request_refund` (plus narzędzie structured output `support_answer`); każde narzędzie zapisu ma wpis w `APPROVAL_POLICY` (`src/agents/support/approval-policy.ts`). Nowe narzędzie bez wpisu w teście albo w polityce daje FAIL.
- **LLM05, adres źródła:** `url` źródła w `src/retrieval/citations.ts` zostaje tylko, gdy jest poprawnym adresem `http` albo `https`; inny albo błędny `url` jest pomijany, a źródło zostaje. Nie dawać `z.url()` wprost w schemacie artefaktu: `citations.ts:37-39` parsuje cały artefakt, więc jeden zły adres usunąłby wszystkie źródła tury. Test w `tests/unit/retrieval/citations.test.ts`: źródło z `javascript:alert(1)` zostaje bez `url`, a cytat do niego jest ważny; źródło z `https://…` zachowuje `url`. Akapit w README (sekcja 1, opis odpowiedzi API): `answer` i tekst zdarzeń `token` to niezaufany tekst modelu, a klient renderuje go jako tekst albo Markdown bez surowego HTML.
- **LLM04, ingestion:** zdarzenie audytu `ingestion.completed` z tenantem, liczbą źródeł dodanych, zmienionych i usuniętych oraz wersją indeksu (`src/ports/audit-log.ts`, `scripts/ingest.ts`), żeby było wiadomo, kto i co wgrał do bazy wiedzy. Test w `tests/unit/ingestion/ingest.test.ts`: ingestion zapisuje jedno zdarzenie z liczbami z raportu. Blokady równoległej ingestion nie ma: każda operacja adaptera ma własną transakcję (`withTransaction` w `src/adapters/pg-vector-index.ts`), więc `pg_advisory_xact_lock` nie objąłby całego biegu, a wyścig to sprawa niezawodności, nie LLM04 (ryzyko szczątkowe w `docs/THREAT-MODEL.md`).
- Commit: `feat(security): luki z mapy OWASP LLM Top 10 (zadanie 11.29)`.

#### 2. Punkt T33

**File**: `docs/TO-BE-DISCUSSED.md`

**Intent**: Strumień `token` przed walidacją odpowiedzi to wybór produktowy (szybkość odpowiedzi kontra pewność treści), więc wymaga decyzji, a nie zadania.

**Contract**: Sekcja `## T33. Strumień tokenów przed walidacją odpowiedzi` w formacie T30:
- **Pytanie:** czy klient ma dostawać zdarzenia `token` z tekstem modelu, zanim `finalizeSupportAnswer` sprawdzi cytaty, `needsHuman` i (po 11.8) canary?
- **Kontekst:** `src/api/common/sse/sse-event.ts:15-17`, `src/agents/support/finalize.ts`, zadanie 11.8 (zatrzymanie strumienia przy canary), LLM05 i LLM09 w `docs/THREAT-MODEL.md`.
- **Opcje:** 1. bez zmian, `final` jest źródłem prawdy, a klient zastępuje tekst `token` treścią `final`; 2. bufor: `token` wysyłane dopiero po walidacji, czyli bez strumienia dla klienta; 3. strumień tylko dla odpowiedzi bez narzędzi albo za flagą; 4. zdarzenie `retract`, gdy `final` różni się od sklejonych `token`.
- **Rekomendacja:** **Wybór** opcja 1 z kontraktem klienta z 11.29 i zatrzymaniem strumienia z 11.8; **Dlaczego** czat służy pracownikom (R22), a `final` już niesie poprawioną treść i `needsHuman`; **Zmiana w planie** brak poza 11.8 i 11.29; **Wrócić, gdy** czat dostaną klienci końcowi albo eval pokaże odpowiedzi, które `finalizeSupportAnswer` istotnie zmienia.
- Wiersze w tabeli „Podsumowanie” i w tabeli „Zmiany w planie po przyjęciu rekomendacji” (`| T33 | 7.4, 11.8 | … | Czeka na decyzję |`).

#### 3. Sekcja 12 i R64–R66

**File**: `docs/REJECTED.md`

**Intent**: Pozycje OWASP, których nie robimy, z powodem i warunkiem powrotu; koncepcje, które projekt już ma, jednym zdaniem z odnośnikiem.

**Contract**: `## 12. Z OWASP Top 10 for LLM Applications 2025 (2026-12-10)` z akapitem „Przyjęte” (mapa w `docs/THREAT-MODEL.md`, zadanie 11.29, T33), akapitem o koncepcjach już pokrytych (LLM01 → T3 i 11.8, LLM02 → T28, T29, LLM07 → 11.8, LLM08 → T4, LLM09 → T8, LLM10 → T16, T30, MCP → 11.15) i tabelą:
- R64: wymóg snapshotu z datą w nazwie `MODEL` i `EMBEDDING_MODEL` w `loadEnv`. Dlaczego nie: konwencje nazw różnią się między dostawcami (OpenRouter, modele embeddingów bez dat), a `.env.example` już podaje snapshot. Kiedy wrócić: gdy eval albo incydent pokaże zmianę zachowania po cichej podmianie modelu za aliasem.
- R65: SBOM, provenance i `npm audit` w CI. Dlaczego nie: zależności są przypięte, lockfile i Dependabot je aktualizują, a szablon nie publikuje jeszcze artefaktu. Kiedy wrócić: przy publikacji obrazu do GHCR (zadanie 11.21, S-26).
- R66: skan treści bazy wiedzy na ukryte instrukcje (heurystyka albo model-klasyfikator) przy ingestion. Dlaczego nie: heurystyka daje fałszywe poczucie bezpieczeństwa, a skutek wstrzykniętej instrukcji ograniczają bloki `<document>`, zwrot tylko na polecenie pracownika i HITL. Zaufanie do treści: T3. Kiedy wrócić: gdy bazę wiedzy zaczną zasilać źródła spoza firmy albo bez przeglądu (T3 opcja 4 nie wystarczy).
- Linia „Źródła pozycji” na górze dokumentu dostaje to źródło.

#### 4. Źródło

**File**: `docs/ZRODLA.md`

**Intent**: Rejestr źródeł mówi, skąd mapa i co z niej wzięto.

**Contract**: Wiersz w sekcji „5. Dokumentacja”: OWASP Top 10 for LLM Applications 2025 (`https://genai.owasp.org/llm-top-10/`), co wzięto (kategorie LLM01–LLM10 jako oś mapy), gdzie użyte (`THREAT-MODEL.md` sekcja OWASP, zadanie 11.29, T33, R64–R66). Data aktualizacji w nagłówku dokumentu.

### Success Criteria:

#### Automated Verification:

- `grep -c "^## Zadanie 11.29:" docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md` daje 1
- `grep -c "^## T33\." docs/TO-BE-DISCUSSED.md` daje 1, a `grep -c "^| T33 |" docs/TO-BE-DISCUSSED.md` daje 2
- `grep -cE "^\| R6[4-6] \|" docs/REJECTED.md` daje 3
- `grep -c "genai.owasp.org" docs/ZRODLA.md` daje co najmniej 1
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Zadanie 11.29 da się wykonać bez pytań: każda część ma pliki, kontrakt i test
- T33 ma wszystkie części formatu (pytanie, kontekst, opcje, rekomendacja z czterema podpunktami)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Mapa OWASP LLM Top 10

### Overview

Nowe wiersze tabeli zagrożeń dla kategorii, których dokument nie opisywał, sekcja mapy LLM01–LLM10 i reguły mapy w teście.

### Changes Required:

#### 1. Reguły mapy w teście (najpierw FAIL)

**File**: `tests/unit/docs/threat-model.test.ts`

**Intent**: Mapa ma być kompletna i każda luka ma mieć istniejące miejsce, inaczej PR nie przejdzie.

**Contract**: Nowe testy w tym samym `describe`:
- „has exactly one OWASP row for each of LLM01–LLM10”: w sekcji `## OWASP LLM Top 10 (2025)` wiersze tabeli zaczynające się od `| LLM01` … `| LLM10`, każdy dokładnie raz, w kolejności.
- „gives every OWASP row an allowed status”: kolumna Status ∈ {`pokryte`, `częściowo`, `luka`}.
- „cites a test in every covered OWASP row”: wiersz `pokryte` ma co najmniej jedną parę cytat–plik `.test.ts`/`.contract.ts` w kolumnie testu.
- „points every gap to a place that exists”: wiersz `częściowo` albo `luka` ma w kolumnie luki co najmniej jedno `T<n>`, `R<n>` albo `11.<n>`; każdy wskazany `T<n>` ma nagłówek `## T<n>.` w `docs/TO-BE-DISCUSSED.md`, `R<n>` wiersz `| R<n> |` w `docs/REJECTED.md`, a `11.<n>` nagłówek `## Zadanie 11.<n>:` w `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`. Wiersz `pokryte` może mieć „—” albo odsyłacze, które też muszą istnieć.
- „points every bold reference to a row of the threat table”: każdy tekst w `**…**` w kolumnie „Zabezpieczenie” mapy to dokładna nazwa zagrożenia z pierwszej kolumny „Tabeli zagrożeń” albo granicy z pierwszej kolumny „Granic zaufania”.
- Reguły są funkcjami z `tests/support/threat-model-doc.ts` (jak w fazie 1) i mają testy na próbkach: brak wiersza LLM07, odsyłacz `11.99`, status spoza listy, wiersz `pokryte` bez testu, pogrubienie z nazwą, której nie ma w tabeli zagrożeń. Każda próbka daje błąd z numerem ryzyka i nazwą odsyłacza.
- Odsyłacze do wierszy w mapie są pogrubione, nigdy w „…”: cudzysłów w wierszu, w którym stoi ścieżka `.test.ts`, reguła z fazy 1 uzna za nazwę testu (przegląd planu, F1).
- Przed sekcją w dokumencie testy padają (pierwsza reguła), co jest krokiem „najpierw FAIL”.

#### 2. Nowe wiersze tabeli zagrożeń

**File**: `docs/THREAT-MODEL.md`

**Intent**: Mapa odsyła do wierszy tabeli zagrożeń, więc kategorie bez wiersza dostają wiersz w tym samym formacie (zagrożenie, granica, skutek, zabezpieczenie z plikiem lub testem, luka).

**Contract**: Wiersze (zabezpieczenia i testy z „Current State Analysis”, nazwy testów dosłownie z plików):
- „Podatna albo podmieniona zależność” (LLM03): dokładne wersje, `npm ci`, SHA akcji, Dependabot, snapshot modelu, hash promptów; testy SHA z `tools/code-reviewer/tests/security-workflow.test.ts` i `mutation-workflow.test.ts`, „matches the prompts of the repository” z `tests/unit/prompts/registry.test.ts`; luka 11.29, R64, R65.
- „Zatruta baza wiedzy” (LLM04): ograniczenia ingestion i manifest wersji; testy z `tests/unit/ingestion/load-markdown.test.ts`, `tests/unit/ingestion/ingest.test.ts`; luka T3, T15, 11.29, R66.
- „Niebezpieczne użycie wyjścia modelu” (LLM05): schemat `support_answer`, SSE przez `JSON.stringify`, `approval_required` bez `args`, SQL z parametrami; testy z `tests/unit/agents/finalize.test.ts` i `tests/unit/api/stream-events.test.ts`; luka T33, 11.29.
- „Wyciek promptu systemowego” (LLM07): prompt bez sekretów, limit zwrotu w `src/config/refund-policy.ts`; test brak; luka 11.8.
- „Dokument innego tenanta albo poziomu dostępu w wyszukiwaniu” (LLM08): filtr tenanta i wersji w SQL; test „search of tenant t2 does not see chunks of t1” z `tests/support/contracts/vector-index.contract.ts`, „keeps tenants apart: search of t2 after ingestion for t1 gives nothing” z `tests/unit/ingestion/ingest.test.ts`; luka T4, T29.
- „Odpowiedź bez oparcia w źródłach” (LLM09): `validateCitations`, `finalizeSupportAnswer`, `RETRIEVAL_MIN_SCORE`; testy z `tests/unit/retrieval/citations.test.ts`, `tests/unit/agents/finalize.test.ts`, `tests/unit/retrieval/quality-gate.test.ts`; eval `groundedness` (`evals/evaluators/groundedness.ts`); luka T8, T33.
- Akapit wstępu: data aktualizacji (2026-12-10, S-31, zmiana `llm-threat-model`) i zdanie, że kolumna luki wskazuje także zadanie planu (`11.x`) albo pozycję odrzuconą (`R<n>`), nie tylko `T<n>`.

#### 3. Sekcja mapy

**File**: `docs/THREAT-MODEL.md`

**Intent**: Jedno miejsce, w którym zespół widzi, które ryzyka OWASP pokrywa kod i czym.

**Contract**: Sekcja `## OWASP LLM Top 10 (2025)` po „Tabeli zagrożeń”, przed „Ryzykami szczątkowymi”. Akapit: źródło (wersja 2025), definicja statusów (`pokryte` = test w `npm test`; eval tylko jako dodatek, bo job `evals` działa przy `EVALS_ENABLED=true`), informacja, że test `tests/unit/docs/threat-model.test.ts` pilnuje tabeli. Tabela `| Ryzyko | Status | Zabezpieczenie | Test albo eval | Luka |` z wierszami:

| Ryzyko | Status | Zabezpieczenie (odsyłacz) | Luka |
|---|---|---|---|
| LLM01 Prompt Injection | pokryte | **Prompt injection z dokumentu bazy wiedzy**, **Prompt injection z ticketu** | T3, 11.8 |
| LLM02 Sensitive Information Disclosure | pokryte | **Wyciek PII do modelu**, **Wyciek PII do trace'ów i logów**, **Wyciek rozmowy innego użytkownika**, **Wyciek surowego błędu narzędzia** | T7, T28, T29 |
| LLM03 Supply Chain | częściowo | **Podatna albo podmieniona zależność**, **Klucz w historii repozytorium** | 11.29, R64, R65 |
| LLM04 Data and Model Poisoning | częściowo | **Zatruta baza wiedzy** | T3, T15, 11.29, R66 |
| LLM05 Improper Output Handling | częściowo | **Niebezpieczne użycie wyjścia modelu** | T33, 11.29 |
| LLM06 Excessive Agency | pokryte | **Nieuprawniony zwrot**, **Podwójny zwrot**, granica **Narzędzia MCP** | 11.29, 11.15 |
| LLM07 System Prompt Leakage | luka | **Wyciek promptu systemowego** | 11.8 |
| LLM08 Vector and Embedding Weaknesses | pokryte | **Dokument innego tenanta albo poziomu dostępu w wyszukiwaniu** | T4, T29 |
| LLM09 Misinformation | częściowo | **Odpowiedź bez oparcia w źródłach** | T8, T33 |
| LLM10 Unbounded Consumption | pokryte | **Nadużycie kosztu**, **Nadużycie kosztu przy wycieku klucza API**, **Awaria dostawcy modelu** | T16, T30 |

Kolumna „Test albo eval” cytuje w każdym wierszu co najmniej jeden test (dosłowna nazwa + plik) z odsyłanego wiersza, a tam, gdzie jest, eval: LLM01 przypadek z `evals/fixtures/kb/promocje.md` i ewaluator `forbidden_tools` (`evals/evaluators/forbidden-tools.ts`), LLM06 `approval_expected` (`evals/evaluators/approval.ts`), LLM09 `groundedness` i `citations_valid` (`evals/evaluators/citations.ts`). LLM07 ma „brak”.

#### 4. Ryzyka szczątkowe i odnośniki

**File**: `docs/THREAT-MODEL.md`, `README.md`

**Intent**: Trzy rzeczy z badania, które zostają świadomie: `toolRunLimit` z `exitBehavior: "continue"` (model dostaje komunikat zamiast przerwania biegu, koniec daje `modelRunLimit`), usunięcie źródeł spoza listy przy częściowym katalogu ingestion (`deleteMissingSources`) i brak blokady dwóch równoległych ingestion jednego tenanta (każda operacja adaptera to osobna transakcja).

**Contract**: Trzy punkty w „Ryzykach szczątkowych” z plikiem i warunkiem. W `README.md` opis `docs/THREAT-MODEL.md` (linia 12) dostaje „mapę OWASP LLM Top 10”. Roadmapy nie zmieniaj w tej fazie (status S-31 zmienia `/10x-archive`).

### Success Criteria:

#### Automated Verification:

- Nowe reguły mapy najpierw FAIL na dokumencie bez sekcji, potem PASS: `npx vitest run --project unit tests/unit/docs/threat-model.test.ts`
- Testy reguł mapy na próbkach z błędem (brak LLM07, `11.99`, zły status, `pokryte` bez testu, nieznany odsyłacz) przechodzą i sprawdzają treść komunikatu
- Każde pogrubienie w kolumnie „Zabezpieczenie” mapy wskazuje istniejący wiersz tabeli zagrożeń albo granicę (reguła w teście)
- Bramka: `npm run typecheck && npm run lint && npm test`

#### Manual Verification:

- Osoba spoza projektu w 2 minuty odczyta z mapy, które ryzyka OWASP są otwarte i gdzie leży ich rozwiązanie

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- Parser: ścieżki z różnych katalogów (w tym `.github/` i `tools/`), dwa cytaty przed jedną ścieżką testu, cudzysłów bez ścieżki testu po nim.
- Dokument: istnienie ścieżek, nazwy testów w plikach, kompletność LLM01–LLM10, statusy, test w wierszach `pokryte`, istnienie `T<n>`, `R<n>`, `11.<n>`, pogrubione odsyłacze do istniejących wierszy.
- Próbki z błędem (zmieniona nazwa, brak wiersza, nieistniejący odsyłacz, nieznany wiersz w pogrubieniu) dają czytelny komunikat; funkcje sprawdzające działają na tekście i czytniku plików, więc nie trzeba psuć prawdziwego dokumentu.

### Integration Tests:

- Brak: zmiana nie dotyka Postgresa. `npm run test:integration` nie jest wymagane.

### Manual Testing Steps:

1. Zmień w kopii roboczej nazwę jednego testu cytowanego w `docs/THREAT-MODEL.md` i uruchom `npx vitest run --project unit tests/unit/docs/threat-model.test.ts`: test wskazuje nazwę i plik. Cofnij.
2. Zmień w mapie `11.8` na `11.99`: test wskazuje brakujące zadanie. Cofnij.
3. Przeczytaj sekcję OWASP z perspektywy recenzenta: każdy wiersz `częściowo` i `luka` prowadzi do zadania, T albo R, które opisuje, co dalej.

Wyniki zapisz w `context/changes/llm-threat-model/reviews/manual-checks.md`.

## References

- Roadmapa: S-31 w `context/foundation/roadmap.md:358-368`, MS-19
- Model zagrożeń: `docs/THREAT-MODEL.md`
- Wzorzec testu czytającego plik repo: `tests/unit/observability/model-prices.test.ts:19-21`, `tests/unit/studio/studio-entry.test.ts:33`
- Format T: `docs/TO-BE-DISCUSSED.md:623-643` (T30); format sekcji źródła: `docs/REJECTED.md:164-175`
- Zadanie 11.8: `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:743-826`
- OWASP Top 10 for LLM Applications 2025: https://genai.owasp.org/llm-top-10/

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Test spójności modelu zagrożeń

#### Automated

- [x] 1.1 Test parsera najpierw FAIL, potem PASS — d957f8f
- [x] 1.2 Testy na próbkach z błędem sprawdzają komunikat z nazwą i plikiem — d957f8f
- [x] 1.3 Bramka: `npm run typecheck && npm run lint && npm test` — d957f8f

#### Manual

- [x] 1.4 Komunikat błędu wskazuje nazwę i plik — zob. `reviews/manual-checks.md`

### Phase 2: Miejsca na luki w planie, decyzjach i odrzuconych

#### Automated

- [x] 2.1 Zadanie 11.29 istnieje raz w etapie 11 — 8d579dd
- [x] 2.2 T33 ma sekcję i dwa wiersze tabel — 8d579dd
- [x] 2.3 R64–R66 są w `docs/REJECTED.md` — 8d579dd
- [x] 2.4 Źródło OWASP jest w `docs/ZRODLA.md` — 8d579dd
- [x] 2.5 Bramka: `npm run typecheck && npm run lint && npm test` — 8d579dd

#### Manual

- [x] 2.6 Zadanie 11.29 da się wykonać bez pytań — zob. `reviews/manual-checks.md`
- [x] 2.7 T33 ma pełny format punktu T — zob. `reviews/manual-checks.md`

### Phase 3: Mapa OWASP LLM Top 10

#### Automated

- [x] 3.1 Reguły mapy najpierw FAIL, potem PASS — 7d7ce16
- [x] 3.2 Testy reguł mapy na próbkach z błędem sprawdzają komunikat — 7d7ce16
- [x] 3.3 Pogrubione odsyłacze wskazują istniejące wiersze tabeli zagrożeń albo granice — 7d7ce16
- [x] 3.4 Bramka: `npm run typecheck && npm run lint && npm test` — 7d7ce16

#### Manual

- [x] 3.5 Mapa czytelna dla osoby spoza projektu w 2 minuty — zob. `reviews/manual-checks.md`
