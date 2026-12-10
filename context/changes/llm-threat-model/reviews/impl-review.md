<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Mapa OWASP LLM Top 10 w modelu zagrożeń

- **Plan**: context/changes/llm-threat-model/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-10
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 5 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success Criteria: `npx vitest run --project unit tests/unit/docs/threat-model.test.ts` → 24 passed. Kryteria grep fazy 2: 11.29=1, T33=1 i 2, R64–R66=3, OWASP=1. `npm run typecheck`, `npm run lint`: OK. `npm test` → 1657 passed. `npm run test:integration` (po fazie 3) → 93 passed. Wiersze Manual 1.4, 2.6, 2.7, 3.5 mają wyniki w `reviews/manual-checks.md`.

Plan Adherence: wszystkie zmiany z faz 1–3 są zgodne z intencją planu. Nie ma DRIFT ani MISSING. Fakty w nowych wierszach dokumentu sprawdziłem w kodzie: `exitBehavior: "continue"` w `src/middleware/stack.ts`, `deleteMissingSources`, `withTransaction`, `lockfile-only`, snapshot w `.env.example`.

## Findings

### F1 — Nazwa testu jest sprawdzana jako podciąg pliku

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:84
- **Detail**: Test używa `source.includes(name)`, więc przechodzi także prefiks dłuższej nazwy, nazwa w komentarzu albo w `it.skip`. Para z repo: „pins every action to a full commit SHA” stoi w `security-workflow.test.ts:141`, a dłuższa nazwa w `mutation-workflow.test.ts:139`. Po zmianie nazwy dokładnego testu dokument dalej przechodzi.
- **Fix**: Szukać nazwy w ogranicznikach (`"${name}"`, `'${name}'`, `` `${name}` ``) i dodać próbkę z prefiksem dłuższej nazwy.
- **Decision**: FIXED — nazwa musi być całym literałem; tekst obok nazwy tylko z placeholderem `test.each` (`%s`, `$x`, `${x}`), bo dokument cytuje „answers tenant t2 for t1's ids…” z `"%s: …"` w `authz-matrix.test.ts`. Próbki: prefiks dłuższej nazwy, placeholder.

### F2 — Komórki tabeli dzielone na każdym `|`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:157-161
- **Detail**: `|` w backtickach albo `\|` przesuwa kolumny. W wierszu `pokryte` sprawdzenie odsyłaczy i testu czyta wtedy złą kolumnę i nie zgłasza błędu. Wiersz bez końcowego `|` traci ostatni znak (`T12` → `T1`) przez `.slice(1, -1)`. Dziś dokument nie ma żadnego z tych przypadków.
- **Fix**: Błąd, gdy liczba komórek wiersza mapy różni się od nagłówka (5); obcinać `|` z brzegów tylko, gdy jest. Próbki dla obu przypadków.
- **Decision**: FIXED — wiersz mapy musi mieć 5 komórek (`owaspRowErrors`); `|` z brzegów obcinane tylko, gdy są. Próbka: `a|b` w komórce i wiersz bez końcowego `|`.

### F3 — Ścieżka z sufiksem linii nie jest sprawdzana

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:18-19
- **Detail**: Regex z planu (dosłownie) wymaga backticka zaraz po ścieżce, więc `` `src/gone.ts:12` `` w ogóle nie pasuje i brak pliku przechodzi. Komentarz mówi „do pierwszego backticka, dwukropka albo spacji”, a kod działa inaczej. Błąd jest w planie, a stare polecenie `grep` łapało ten przypadek.
- **Fix**: `` /`((?:src|tests|docs|evals|scripts|tools|\.github)\/[^`: #]+)[^`]*`/g `` i próbka `src/a.ts:12`.
- **Decision**: FIXED — `REPO_PATH` sprawdza ścieżkę bez sufiksu `:12` i `#L3`. Próbka.

### F4 — Odsyłacze w kolumnie luki tabeli zagrożeń nie są sprawdzane

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:234-254
- **Detail**: `missingGapPlaces` czyta tylko kolumnę luki mapy OWASP. Nowe wiersze tabeli zagrożeń wskazują 11.29, R64–R66, T15, T33, a wiersz z `T999, 11.999` przechodzi. Dziś wszystkie odsyłacze istnieją. Akapit wstępu obiecuje odsyłacze dla całego dokumentu.
- **Fix A ⭐ Recommended**: Uruchomić ten sam test kotwic na ostatniej kolumnie `## Tabela zagrożeń`.
  - Strength: Jedna reguła dla całego dokumentu; funkcja kotwic już istnieje.
  - Tradeoff: Kilka linii więcej w helperze i jedna próbka.
  - Confidence: HIGH — tabela ma stały format, ostatnia kolumna to luka.
  - Blind spot: Starsze wiersze mają w kolumnie luki opis, nie tylko odsyłacze (np. „—”), czego nie sprawdziłem w każdym wierszu.
- **Fix B**: Zawęzić obietnicę w dokumencie i w komentarzu helpera do mapy OWASP.
  - Strength: Bez zmiany kodu.
  - Tradeoff: Odsyłacze tabeli zagrożeń mogą się zestarzeć bez sygnału.
  - Confidence: HIGH — zmiana jednego zdania.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A — `missingGapPlaces` sprawdza też ostatnią kolumnę `## Tabela zagrożeń`. Próbka z `T999`.

### F5 — Status `pokryte` przyjmuje test z `tests/integration/`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:221-228
- **Detail**: Dokument definiuje `pokryte` jako test w `npm test`, a `npm test` to `--project unit`, bez `tests/integration/**`. Wiersz `pokryte` z samym testem integracyjnym przechodzi. Dziś jedyny kontrakt (`vector-index.contract.ts`) działa też w projekcie unit.
- **Fix**: W wierszu `pokryte` wymagać co najmniej jednego cytowanego pliku spoza `tests/integration/`; próbka.
- **Decision**: FIXED — wiersz `pokryte` wymaga cytowanego pliku spoza `tests/integration/`. Próbka.

### F6 — Wiersz mapy bez pogrubionego odsyłacza przechodzi

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:268-280
- **Detail**: Kolumna „Zabezpieczenie” bez `**…**` nie daje błędu, choć mapa ma odsyłać do tabeli zagrożeń.
- **Fix**: Wymagać co najmniej jednego pogrubienia w każdym wierszu mapy.
- **Decision**: FIXED — `unknownBoldReferences` zgłasza wiersz mapy bez pogrubienia. Próbka.

### F7 — Przypadki brzegowe parsera

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: tests/support/threat-model-doc.ts:61-75, 133, 149-170
- **Detail**: Nazwa po ścieżce (`` `tests/x.test.ts`: test „gone” ``) jest pomijana bez błędu (reguła z planu). `GAP_REF` łapie `11.2` w „1.11.2”. Separator `|:---|` nie jest rozpoznany. Żaden przypadek nie występuje dziś w dokumencie.
- **Fix**: `(?<![\d.])11\.\d+(?![\d.])` i separator `/^:?-+:?$/`; kolejność cytatu zostaje zgodnie z planem.
- **Decision**: FIXED — `GAP_REF` z `(?<![\w.])…(?!\w|\.\d)` (próbka „1.11.2”, `T-1001`, `RF14`), separator `/^:?-*:?$/`. Nazwa po ścieżce zostaje pominięta zgodnie z regułą planu.

### F8 — Martwe eksporty i nieaktualne komentarze helpera

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: tests/support/threat-model-doc.ts:4-19; tests/unit/docs/threat-model.test.ts:18, 54
- **Detail**: Nikt nie importuje `THREAT_MODEL_DOC`, `docLines`, `at`, `owaspRows`, `OWASP_SECTION`, `OWASP_RISKS`, `OWASP_STATUSES`, `QuotedTestName` ani `OwaspRow`. Test definiuje własne `DOC`. Komentarz modułu mówi, że każda funkcja dostaje czytnik plików, a cztery go nie dostają. Nazwa testu „points every bold reference to a row of the threat table” pomija granice zaufania.
- **Fix**: Import `THREAT_MODEL_DOC` w teście, reszta prywatna; poprawić oba komentarze. Nazwy testu nie zmieniać, bo pochodzi z kontraktu planu.
- **Decision**: FIXED — prywatne `docLines`, `at`, `owaspRows`, stałe OWASP i typy; test importuje `THREAT_MODEL_DOC`; poprawione komentarze modułu i `REPO_PATH`. Nazwa testu z kontraktu planu bez zmian.

### F9 — Status S-31 w roadmapie zmieniony w implementacji

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: context/foundation/roadmap.md:75, 368
- **Detail**: Plan (faza 3, pkt 4) mówi „Roadmapy nie zmieniaj”. `/10x-goal-implement` przy starcie ustawia S-31 na `in-progress` (`planning` → `in-progress`); `done` ustawi `/10x-archive`. To standardowe zachowanie skilla, nie dryf treści.
- **Fix**: Zostawić.
- **Decision**: ACCEPTED — standardowe zachowanie `/10x-goal-implement`; `done` ustawi `/10x-archive`.
