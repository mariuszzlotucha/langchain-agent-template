<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Wersje promptów i metadane biegów

- **Plan**: context/changes/prompt-versions/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2
- **Date**: 2026-12-07
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Kryteria automatyczne obu faz przechodzą: 1.1 i 2.1 (3 pliki, 37 testów), 1.2 (`npm run prompts:lock` daje 5 wpisów i nie zmienia pliku), `typecheck`, `lint`, `npm test` (101 plików, 1227 testów) i `npm run test:integration` (12 plików, 85 testów). Wszystkie 12 pozycji „Changes Required” zgadza się z kodem: sygnatury, teksty komunikatów, format blokady, wartości `promptVersion`, 11 edycji opisu zadania 11.5 i 11.16. Skróty w `prompts.lock.json` zgadzają się z tekstami (policzone niezależnie). Treść promptów się nie zmieniła. Lista „What We're NOT Doing” jest zachowana. Granice modułów są zachowane, cyklu importów nie ma, ścieżka żądania nie liczy skrótów.

Faza 2 ma dwa nieodhaczone wiersze Manual (2.4, 2.5). Przegląd obejmuje jej kod, bo wszystkie wiersze Automated są zamknięte i zacommitowane.

## Findings

### F1 — Sprawdzenia w LangSmith (2.4 i 2.5) nie wykonane

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: context/changes/prompt-versions/reviews/manual-checks.md (sekcje 2.4 i 2.5)
- **Detail**: Cel zmiany to metadane widoczne w LangSmith. Wiersze 2.4 i 2.5 nie są wykonane, bo `LANGSMITH_API_KEY` w `.env` jest pusty. Plan zostawia sprawdzeniu ręcznemu rzeczy, których testy nie pokrywają: dziedziczenie metadanych i tagu przez bieg LLM multi-query pod `retrieve`, metadane bez tagu na biegu `retrieve` oraz przyjęcie `metadata` przez `evaluate`. Razem z F2 oznacza to, że okablowanie serwisów nie jest sprawdzone ani testem, ani ręcznie.
- **Fix A ⭐ Recommended**: Dodać `LANGSMITH_API_KEY` do `.env` i wykonać kroki 2 i 3 z Manual Testing Steps przed merge'em PR; wyniki dopisać do `manual-checks.md` i odhaczyć 2.4 i 2.5.
  - Strength: Jedyna weryfikacja celu zmiany od końca do końca; zgodna z regułą z `lessons.md` (sprawdzenia ręczne przed PR).
  - Tradeoff: Wymaga klucza LangSmith i kilku płatnych wywołań modelu (`/chat`, triage, `npm run evals`).
  - Confidence: HIGH — `OPENAI_API_KEY` jest w środowisku, brakuje tylko klucza LangSmith.
  - Blind spot: Koszt i czas pełnego `npm run evals` nieznany.
- **Fix B**: Zmergować z nieodhaczonymi 2.4 i 2.5 i wykonać je przy pierwszym uruchomieniu z kluczem (najpóźniej przy 11.16, które filtruje po `metadata.promptVersion`).
  - Strength: Nie blokuje PR; testy jednostkowe pokrywają budowę konfiguracji biegu.
  - Tradeoff: Błąd dziedziczenia metadanych wyjdzie dopiero po merge'u; archiwizacja zostaje z otwartymi wierszami.
  - Confidence: MED — próba z `LangChainTracer` z planowania potwierdziła dziedziczenie, ale nie na prawdziwym projekcie LangSmith.
  - Blind spot: Nie wiemy, czy LangSmith pokazuje `metadata` eksperymentu tak, jak zakłada 11.16.
- **Decision**: ACCEPTED — Fix B: PR idzie z otwartymi wierszami 2.4 i 2.5; sprawdzenie w LangSmith przy pierwszym uruchomieniu z kluczem, najpóźniej przy zadaniu 11.16

### F2 — Żaden test nie sprawdza, które wersje podają serwisy API

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/chat/chat.service.ts:38, src/api/conversations/conversations.service.ts:122, src/api/conversations/approvals.service.ts:249, src/api/tickets/triage.service.ts:186
- **Detail**: Serwisy podają `versions: supportRunVersions(env)` albo `triageRunVersions(env)`. W `tests/unit/api` nie ma żadnej asercji na `promptVersion`, `model` ani tag `prompt:` (grep bez trafień). Typecheck wymusza tylko obecność pola. Pomyłka funkcji, np. `triageRunVersions` w ścieżce zatwierdzeń, przejdzie bramkę i da błędne metadane w LangSmith. Testy `run-config`, `ask` i `triage-run-config` dostają `versions` z literału, więc okablowania nie widzą.
- **Fix**: Dodać asercję na metadanych nagranego biegu w `tests/unit/api/chat.test.ts`, `approvals.test.ts` i `triage.test.ts` (wzór: `RecordingCallbackHandler` w `tests/unit/agents/ask.test.ts`).
- **Decision**: FIXED — Fix now: asercje `model`, `promptVersion`, `indexVersion` i tagu `prompt:…` na nagranych biegach w `chat.test.ts`, `approvals.test.ts` (tura rozmowy i wznowienie po zatwierdzeniu) i `triage.test.ts` (trzy biegi modelu, w tym multi-query); próba mutacji czterech serwisów daje 3 czerwone testy

### F3 — Strażnik `Object.hasOwn` w `lockEntry` bez testu

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/prompts/registry.ts:85-90
- **Detail**: `lockEntry` czyta tylko własne klucze blokady, żeby id takie jak `constructor` nie trafiło w prototyp. Plan tego nie opisuje, a test rejestru nie ma przypadku z takim id. Zamiana na `lock[id]` zostawia wszystkie testy zielone. Zasada repozytorium: każda zmiana kodu ma test w tej samej zmianie.
- **Fix**: Dodać po jednym teście `checkPromptLock` i `buildPromptLock` z id `constructor` i pustą blokadą (oczekiwane: „brak wpisu” i zwykły pierwszy zapis).
- **Decision**: FIXED — Fix now: test `checkPromptLock` z id `constructor` i test `buildPromptLock` z wpisem odziedziczonym po prototypie; oba padają po zamianie strażnika na `lock[id]`

### F4 — `buildPromptLock` przyjmuje złą wersję i zduplikowane id

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/prompts/registry.ts:137-155
- **Detail**: Próba: wersje `NaN`, `0` i `1.5` dają `ok: true`, a w treści pliku `"version": null`, `0` i `1.5`. Skrypt zapisuje wtedy plik, którego sam przy następnym uruchomieniu nie przyjmie (`LockFileSchema` wymaga dodatniej liczby całkowitej). Dwa prompty z tym samym id też dają `ok: true` i zostaje ostatni wpis. Przed duplikatem chroni dziś tylko test unikalności `ALL_PROMPTS`.
- **Fix**: W `buildPromptLock` odmowa dla wersji, która nie jest dodatnią liczbą całkowitą, i dla powtórzonego id, z komunikatem po polsku i testem na każdy przypadek.
- **Decision**: FIXED — Fix now: `buildPromptLock` odmawia wersji, która nie jest dodatnią liczbą całkowitą, i powtórzonego id (`lockRefusal`); testy dla 0, -1, 1.5, NaN i duplikatu; opis w 11.5 uzupełniony

### F5 — Schemat pliku blokady w dwóch kopiach, `readLock` bez testu

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: scripts/prompts-lock.ts:14-34, tests/unit/prompts/registry.test.ts:27-33
- **Detail**: Plan opisuje skrypt jako sam runner nad czystymi modułami. Skrypt ma jednak własną walidację Zod (`LockFileSchema`) i `readLock`, a test trzyma kopię schematu, bo skryptu nie da się zaimportować (`await main()` na końcu). Gałęzie `readLock` (brak pliku, zepsuty JSON, zły kształt) nie mają testu. Błąd `JSON.parse` wychodzi jako `SyntaxError: …` bez nazwy pliku. Dodatek jest nieszkodliwy, ale odbiega od wzorca repozytorium: logika w module z testem, cienki skrypt (`evals/sync-plan.ts`, `scripts/redact-keys.ts`).
- **Fix**: Przenieść schemat i `parsePromptLock(text)` do `src/prompts/registry.ts`, użyć ich w skrypcie i w teście, dodać testy złego JSON i złego kształtu.
- **Decision**: FIXED — Fix now: schemat i `parsePromptLock(text)` w `src/prompts/registry.ts`, używane przez skrypt i test; testy złego JSON i pięciu złych kształtów; błąd JSON ma nazwę pliku; opis w 11.5 uzupełniony

### F6 — Test kolejności komunikatów nie rozróżnia dwóch wykładni

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: tests/unit/prompts/registry.test.ts:212-234
- **Detail**: Kod zgłasza jeden komunikat na prompt, w kolejności listy `prompts` (tak mówi komentarz przy `checkPromptLock` i „sprawdzane w tej kolejności” w 11.5). Test podaje prompty już w kolejności typów błędu: `missing`, `changed`, `bumped`. Przeszedłby więc także przy grupowaniu komunikatów po typie. Tytuł testu sugeruje właśnie grupowanie po typie.
- **Fix**: Podać prompty w innej kolejności (np. `bumped`, `fine`, `changed`, `missing`) i oczekiwać komunikatów w kolejności listy; poprawić tytuł testu.
- **Decision**: FIXED — Fix now: prompty w teście w kolejności `bumped`, `fine`, `changed`, `missing`, oczekiwana kolejność listy, nowy tytuł testu

### F7 — Wyjątek anonimizatora działa po nazwie klucza, a `RunVersions` to zwykłe stringi

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/observability/langsmith.ts:23-36, src/prompts/registry.ts (`RunVersions`)
- **Detail**: Zgodne z planem (pozycja 7 fazy 2). Dziś bezpieczne: `model` to `env.MODEL`, `indexVersion` ma wzorzec `^[a-z0-9_]{1,40}$`, `promptVersion` składa się ze stałych, a użytkownik ani tenant nie wpływają na żadną z tych wartości. Ryzyko resztkowe: wartość pod kluczem `model`, `promptVersion` albo `indexVersion` omija `redactText` w każdym biegu. `MODEL_PATTERN` (`src/config/env.ts:13`) po dwukropku przyjmuje dowolny tekst, więc klucz API wklejony omyłkowo do `MODEL` trafi do LangSmith bez maskowania. Przyszły kod, który włoży do `RunVersions` dane z żądania, też ominie maskowanie.
- **Fix**: Dopisać w komentarzu przy `RunVersions` i `METADATA_ID_KEYS`, że te pola omijają anonimizator i mogą pochodzić tylko z konfiguracji, nigdy z żądania.
- **Decision**: FIXED — Fix now: komentarze przy `RunVersions` i `METADATA_ID_KEYS`: wartości omijają anonimizator, tylko konfiguracja i stałe, nigdy żądanie

### F8 — `SUPPORT_BASE_PROMPT` zostaje w zadaniach 11.8, 11.13 i 11.23

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md:750, 774, 780, 809, 810, 1123
- **Detail**: Plan ograniczał edycję do 11.5 i 11.16, więc to nie brak. Sześć miejsc w kolejnych zadaniach nadal wskazuje nazwę, której nie ma w kodzie (jest `SUPPORT_SYSTEM_PROMPT`). `manual-checks.md` odnotowuje to jako „do poprawienia przy tych zadaniach”.
- **Fix**: Zamienić nazwę w sześciu miejscach w tym PR (sama dokumentacja).
- **Decision**: FIXED — Fix now: `SUPPORT_SYSTEM_PROMPT` w sześciu miejscach zadań 11.8, 11.13 i 11.23. `docs/plan-implementacji/etap-05-agent.md` (:139, :165, :185) nadal ma starą nazwę: poza zakresem ustalenia

### F9 — Komentarz obiecuje więcej, niż blokada gwarantuje

- **Severity**: 🔭 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/prompts/registry.ts:131-136, scripts/prompts-lock.ts:23-30
- **Detail**: Komentarz mówi „a text never comes back under an old tag”. Usunięcie wpisu albo całego pliku blokady (brak pliku to `{}`, pierwszy zapis) pozwala zapisać nowy skrót pod starą wersją. Prompt usunięty i dodany ponownie wraca jako `x@1` z innym tekstem. Plan świadomie nie dodaje kroku CI, więc blokada chroni przed zapomnieniem, a nie przed obejściem.
- **Fix**: Doprecyzować komentarz: gwarancja dotyczy wpisów, które są w pliku; usunięcie wpisu ją zeruje.
- **Decision**: FIXED — Fix now: komentarz `buildPromptLock` mówi, że gwarancja dotyczy wpisów w pliku, a usunięcie wpisu albo pliku zaczyna od pierwszego zapisu; to samo w 11.5
