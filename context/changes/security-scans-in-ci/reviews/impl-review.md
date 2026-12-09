<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: SAST i skan sekretów jako wymagane checki PR

- **Plan**: context/changes/security-scans-in-ci/plan.md
- **Scope**: Full plan (fazy automatyczne; faza 4 ma tylko wiersze Manual, oczekujące)
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-09
- **Verdict**: REJECTED → wszystkie znaleziska poprawione (F1–F10), zob. Decision przy każdym
- **Findings**: 2 critical, 6 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | WARNING |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Grounding

- Zakres: `main..HEAD` = 4 commity (`4b96292`, `6549fea`, `5752098`, `4bd9d2b`), 18 plików, wszystkie wymienione w planie. Bez zmian w `ci.yml`, `src/`, `review.yml`, `dependabot.yml`.
- Kryteria automatyczne powtórzone na `4bd9d2b`: `npm run review:check` (172 testy), `npm run typecheck && npm run lint && npm test` (1597 testów), skrypt dowodów Gitleaks 1.3-1.6 (311 commitów, 0 wycieków; autotest: 3 znaleziska; bez `--diff-merges=first-parent` 0 w commicie scalającym; `.gitleaksignore` w korzeniu nie wycisza), `grep` 3.2, CodeQL 2.27.6 na czystym klonie (1 wynik, `4420550d240901d0:1` = wpis w `allowlist.json`), testy 2.3 i 2.4. Wszystko PASS.
- Wiersze Manual 4.1-4.4: nieodhaczone, oczekujące.
- F1 i F2 potwierdzone osobno w tym przeglądzie (Docker, CodeQL), nie tylko przez recenzenta.

## Findings

### F1 — `secret-scan` przechodzi, gdy git nie może odczytać zakresu commitów

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/security.yml:184-200; README.md:647
- **Detail**: Gitleaks 8.30.1 przy nieistniejącym zakresie loguje `ERR [git] fatal: Invalid revision range …`, skanuje 0 commitów i kończy się kodem 0 (sprawdzone: `gitleaks exit=0`, `0 commits scanned`, `no leaks found`). Krok drukuje „No secrets in the scanned commits.”. Komentarz w workflow i README (1 = „znalezisko albo błąd skanu”) twierdzą odwrotnie. Wyzwalacz: push do `main`, którego `before` nie ma w klonie (force push osoby z bypassem albo w czasie zmiany rulesetu), przyszła zmiana głębokości checkoutu, błąd git w kontenerze. Autor PR sam tego nie wywoła. Autotest tego nie łapie, bo jego zakres zawsze jest poprawny. Polecenie lokalne z README ma tę samą dziurę (bez `git fetch` daje „no leaks found”).
- **Fix**: Krok zakresu oddaje też goły zakres (`range`); krok skanu przed `docker run` sprawdza go `git rev-list --count "$RANGE" > /dev/null || { echo "::error::…"; exit 1; }`, a po skanie kończy się błędem, gdy log Gitleaks ma linię `ERR` albo `FTL`. Test kroku z zaślepką git i dockera; poprawka komentarza i README:647, polecenie lokalne z `git rev-list` przed skanem.
  - Strength: Zamyka fail-open w obu miejscach: zakres sprawdzony przed skanem, błąd w logu po skanie.
  - Tradeoff: Krok skanu wywołuje `git` na runnerze, więc test potrzebuje zaślepki git z kodem wyjścia (dziś helper odrzuca git kodem 127).
  - Confidence: HIGH — zachowanie Gitleaks sprawdzone na przypiętym obrazie.
  - Blind spot: Czy inne błędy Gitleaks (np. uszkodzony obiekt) też dają kod 0, nie sprawdzono poza tym jednym przypadkiem; drugi bezpiecznik (linia `ERR`) je obejmuje.
- **Decision**: FIXED — krok zakresu oddaje `range`; krok skanu sprawdza go `git rev-list` przed skanem i jest czerwony przy linii `ERR`/`FTL` w logu (`--no-color`); to samo w autoteście. Testy z zaślepką git i docker. README 5.4: polecenie lokalne z `git rev-list`, nowy opis kodów wyjścia.

### F2 — Wyjątek SAST przepuszcza nowy przepływ danych do tej samej linii

- **Severity**: ❌ CRITICAL
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: .github/codeql/allowlist.json:2-7; .github/workflows/security.yml:282,290-294; README.md:606
- **Detail**: Wyjątek pasuje po `rule` + `path` + `lineHash` linii ujścia. Wpis obejmuje linię 3 `safe-compare.ts`, czyli ogólny pomocnik `sha256()`. Próba recenzenta (potwierdzona): `passwordDigest(password)` w `safe-compare.ts` przez ten sam `sha256` i zapis do `users` w `src/users.ts`. CodeQL 2.27.6 zgłasza jeden wynik z tym samym `lineHash` `4420550d240901d0:1` i dwoma źródłami (`relatedLocations`: `safe-compare.ts`, `src/users.ts`). Bramka: exit 0, „Excepted: 1”. PR z prawdziwym hashem hasła przechodzi bez zmiany w `.github/`. README:606 („dotyczy jednego znaleziska”) jest za mocne.
- **Fix A ⭐ Recommended**: Wpis wiąże też źródła przepływu: piąte pole `sources` (posortowana lista ścieżek z `relatedLocations`, bez duplikatów); wynik z innym zbiorem źródeł nie pasuje i blokuje.
  - Strength: Bez zmian w `src/`; nowe źródło danych do tego samego ujścia daje czerwony `sast` i wymaga świadomej zmiany wpisu w `.github/`. Zmierzone dane: dziś `relatedLocations` = tylko `safe-compare.ts`.
  - Tradeoff: Kontrakt pliku wyjątków rośnie z czterech do pięciu pól: zmiana planu, testów, README i CLAUDE.md. Każdy nowy wywołujący `timingSafeEqualText` też zmienia zbiór źródeł i wymaga aktualizacji wpisu.
  - Confidence: MED — kształt `relatedLocations` sprawdzony na dwóch przebiegach CLI, nie na SARIF z akcji.
  - Blind spot: Czy `relatedLocations` są stabilne między wersjami CodeQL i czy obejmują źródło w tym samym pliku, a innej funkcji.
- **Fix B**: Zaakceptować ryzyko jako znane ograniczenie: opisać w README 5.4 i THREAT-MODEL, że wyjątek obejmuje każdy przepływ do wyjątkowanej linii, i poprawić README:606.
  - Strength: Zero zmian w bramce; ten sam poziom co odrzucony alert w GitHubie.
  - Tradeoff: Dziura zostaje; obrona to tylko przegląd człowieka.
  - Confidence: HIGH — to opis stanu obecnego.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A) — piąte pole `sources` w `allowlist.json` i kluczu bramki; błąd blokującego wyniku podaje `lineHash` i `sources`. Testy: nowe źródło blokuje, wynik bez `relatedLocations` pasuje tylko do pustego `sources`. Pozostała luka (nowy przepływ z pliku już w `sources`) opisana w README 5.4 i THREAT-MODEL.

### F3 — Przypięta akcja nie przypina wersji CodeQL CLI

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/security.yml:220-226; README.md:584,651
- **Detail**: Bez wejścia `tools` akcja bierze najwyższą wersję CLI włączoną flagami GitHuba (`getEnabledDefaultCliVersionsFromFlags`), a `defaults.json` jest tylko zapasem. GitHub może więc podmienić CLI i zapytania bez PR; nowe znaleziska w starym kodzie dadzą czerwony `sast` na wszystkich PR. Komentarz „zestaw zmienia się tylko w PR podbijającym akcję” i README tego nie spełniają. `init-action.yml` dokumentuje `tools: linked`.
- **Fix**: `tools: linked` w kroku `init`, aktualizacja asercji `init.with` w `security-workflow.test.ts`.
- **Decision**: FIXED — `tools: linked` w `init`, asercja w teście, komentarz i README.

### F4 — Domyślna globalna allowlista Gitleaks wycisza miejsca, których dokumenty nie wymieniają

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/gitleaks.toml:7-8; README.md:590-598; docs/THREAT-MODEL.md:54
- **Detail**: `useDefault = true` dziedziczy globalną allowlistę, która działa też dla `url-embedded-credentials`. Nie są zgłaszane sekrety w: ścieżkach z `gitleaks.toml`, plikach binarnych i graficznych, `node_modules/`, `package-lock.json` i innych lockfile (realny przypadek: `resolved` z hasłem do rejestru), plikach z bajtem NUL, wiadomościach commitów. Globalny regex `(?i)^true|false|null$` bez nawiasów odrzuca hasła z `false` w środku, `true` na początku albo `null` na końcu. Teza „wyjątki tylko w `.github/`” nie jest prawdziwa. Recenzent sprawdził każdy przypadek na przypiętym obrazie. Pozytyw: `.gitattributes` z `binary` nie ukrywa pliku, bo cel skanu to `.git`.
- **Fix A ⭐ Recommended**: Opisać te luki w README 5.4 („Czego skany nie obejmują”) i w wierszu THREAT-MODEL.
  - Strength: Dokumenty mówią prawdę; zero ryzyka nowych fałszywych alarmów.
  - Tradeoff: Luki zostają, w tym lockfile.
  - Confidence: HIGH — luki zmierzone.
  - Blind spot: None significant.
- **Fix B**: Skopiować reguły domyślne bez `useDefault` i zastąpić globalną allowlistę przejrzaną (co najmniej bez lockfile i `gitleaks.toml` dla własnej reguły).
  - Strength: Zamyka lockfile i ścieżkę `gitleaks.toml`.
  - Tradeoff: Kilkaset reguł w repo do utrzymania przy podbiciu obrazu; nowe fałszywe alarmy w lockfile; skan historii trzeba powtórzyć.
  - Confidence: MED — nie zmierzono, ile znalezisk da historia bez globalnej allowlisty.
  - Blind spot: Liczba fałszywych alarmów w `package-lock.json`.
- **Decision**: FIXED (Fix A) — luki globalnej allowlisty opisane w README 5.4 („Czego skany nie obejmują”, akapit „Wyjątki”) i w wierszu THREAT-MODEL.

### F5 — Reguła hasła w URL: za szeroki wyjątek `$VAR` i niewymienione luki

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/gitleaks.toml:15,25
- **Detail**: Wzorzec `^\$[A-Za-z_][A-Za-z0-9_]*$` uznaje za symbol zastępczy każde hasło `$` + znaki alfanumeryczne (adres bazy z hasłem `$uperSecret99` nie jest zgłaszany). Reguła nie łapie też hasła z `/` albo cudzysłowem, tokenu w samej nazwie użytkownika (`https://TOKEN@host`) ani `password=` w parametrze zapytania. Wyjątki localhost i testu CORS są wąskie (sprawdzone).
- **Fix**: Zawęzić linię 25 do `^\$[A-Z_][A-Z0-9_]*$`; dopisać pozostałe formy w README 5.4 jako nieobjęte.
- **Decision**: FIXED — wzorzec `^\$[A-Z_][A-Z0-9_]*$`, test `$uperSecret99` zgłaszany; niewykrywane formy w README 5.4.

### F6 — Bramka SAST przepuszcza SARIF bez dowodu analizy

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/security.yml:267-271,287
- **Detail**: Exit 0 dla `runs: []`, dla runu bez `results` albo z `results: null` (`.results[]?`) i dla pliku z dwoma dokumentami JSON obok pustego pliku (licznik w linii 287 się bilansuje). Wejście pochodzi z CodeQL, nie z PR, więc wyzwalaczem jest awaria narzędzia; komentarz obiecuje jednak „fails closed”.
- **Fix**: Dla każdego pliku wymagać dokładnie jednego dokumentu, `runs | length >= 1` i `results | type == "array"` w każdym runie, inaczej `error(...)`; testy na trzy przypadki.
- **Decision**: FIXED — każdy plik SARIF: jeden dokument, `runs` niepuste, `results` tablicą w każdym runie; testy trzech przypadków.

### F7 — Jedynym bezpiecznikiem trybu diffu jest wyjątek `safe-compare.ts`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/security.yml:208-214
- **Detail**: Bezpiecznik nie działa na PR, który dotyka linii wyjątku, i znika, gdy wyjątek zostanie usunięty albo zmieniony (F2). Istnieje niezależny sygnał: przy analizie zawężonej do diffu SARIF ma w `tool.extensions[].name` paczkę `codeql-action/pr-diff-range` (sprawdzone lokalnym CLI z paczką akcji). Mutacja `env` kroku ustawiająca przełącznik na `"true"` przechodzi wszystkie testy.
- **Fix**: W pierwszym `jq` `error(...)`, gdy któryś run ma rozszerzenie `codeql-action/pr-diff-range`; test, że żaden krok `sast` nie ma własnego `env` z tym przełącznikiem.
- **Decision**: FIXED — bramka czerwona dla runu z `codeql-action/pr-diff-range`; test, że żaden krok `sast` nie nadpisuje przełącznika.

### F8 — Testy nie łapią kilku szkodliwych edycji workflow

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: tools/code-reviewer/tests/security-workflow.test.ts:85-91,146-238
- **Detail**: Mutacje, które przechodzą wszystkie 50 testów (eksperyment recenzenta): `continue-on-error: true` albo `if:` na kroku skanu i na poziomie joba (zakaz jest tylko dla kroków `sast`); `&&` → `||`, usunięta asercja commita scalającego albo `exit 1` w autoteście (krok tylko porównywany tekstowo, nigdy uruchamiany); `--exit-code=0` dopisane do wywołania skanu; `cancel-in-progress: true`. Brak testu kroku skanu dla docker exit 0/1 i brak testu zachowania reguły i allowlist z `gitleaks.toml`.
- **Fix**: Asercje dla każdego joba: brak `continue-on-error`, brak `if`/`continue-on-error` na krokach; wywołanie skanu kończy się dokładnie `/workspace/.git || status=$?`; konfigurowalna zaślepka `docker` w `workflow-steps.ts` i uruchomienie kroków autotestu i skanu dla exit 0, 1 i innego oraz dla raportu bez znaleziska w commicie scalającym; tabela przypadków dla regexu i allowlist z TOML (wzorce są zgodne z JS).
  - Strength: Zamienia sprawdzenia tekstu na wykonanie kroków; łapie mutacje z eksperymentu.
  - Tradeoff: Zmiana helpera poza „tylko `docker` w `REFUSED_COMMANDS`” z planu; więcej kodu testów.
  - Confidence: HIGH — mutacje uruchomione przez recenzenta.
  - Blind spot: Emulacja regexu RE2 w JS może się różnić w rzadkich konstrukcjach.
- **Decision**: FIXED — zakaz `if`/`continue-on-error` na krokach i jobach wszystkich jobów, `cancel-in-progress` tylko dla PR, zakaz `--exit-code`, zakończenie wywołań `/…/.git || status=$?`; kroki skanu i autotestu uruchamiane z zaślepką docker dla exit 0, 1 i innych; tabela przypadków dla reguły i allowlist z `gitleaks.toml`.

### F9 — Odchylenia od planu bez korekty planu i dokumentów

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/security-scans-in-ci/plan.md (Key Discoveries); context/foundation/roadmap.md:355; README.md:604
- **Detail**: Uzasadnione adaptacje, opisane w raporcie przebiegu, ale nie w planie: cel skanu `.git` zamiast drzewa roboczego (Key Discovery o `--gitleaks-ignore-path` jest nieprawdziwe), `--verbose` we flagach (procedura z README od niego zależy, żaden test go nie pilnuje), trzeci wyjątek w `gitleaks.toml` (wejście testu CORS), `$VAR` i `127.0.0.1` w allowlistach, rozszerzony autotest. Linia `Risk` S-30 w roadmapie nadal mówi „bramka wchodzi stopniowo”, sprzecznie z nową linią Unknowns. Kryterium 3.3 nie jest dosłownie prawdziwe: `.github/.gitleaksignore` nie istnieje (README to mówi). „0 wycieków w historii” zależy od domyślnej allowlisty Gitleaks (`postgres://u:p@localhost` z `009890f` odrzucony jako hasło z jednej litery; sprawdzone: `pw` już jest zgłaszane).
- **Fix**: Dopisać do planu sekcję „Odchylenia z implementacji” z tą listą, poprawić linię `Risk` S-30, dodać test na `--verbose`.
- **Decision**: FIXED — sekcja „Odchylenia z implementacji” w `plan.md`, linia `Risk` S-30 w roadmapie, test na `--verbose` i `--no-color`.

### F10 — Drobne uwagi do bramki, dokumentów i concurrency

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/security.yml:37-40,277,295,306,319; README.md:630; CLAUDE.md:12-13
- **Detail**: (a) Wpis pasujący tylko do wyniku poniżej progu nie jest ani wyjątkiem, ani „unmatched”, więc nieaktualny wpis milczy. (b) `security-severity` `"NaN"` w jq 1.8.1 nie blokuje. (c) `cell` w podsumowaniu nie ucieka `<`; `reason` z `<!--` ukrywa resztę tabeli. (d) Grupa concurrency: trzeci szybki push do `main` anuluje oczekujący drugi, więc jego zakres nie jest skanowany (wzór skopiowany z `ci.yml`, komentarz „pushes to main always finish” nieścisły). (e) Odcisk w `.github/.gitleaksignore` zawiera SHA commita; po rebase-merge commit na `main` ma nowy SHA i push do `main` jest czerwony. (f) CLAUDE.md wymaga `npm run review:check` tylko przy zmianie w `tools/code-reviewer/`, a testy bramki pilnują też `security.yml`, `gitleaks.toml` i `allowlist.json`. (g) Przykłady w dokumentacji z hasłem `password` w adresie bazy dają czerwony `secret-scan` (reguła bez progu entropii).
- **Fix**: (a) wpis pasujący do wyniku `info` raportować jako niepasujący; (b) `tonumber | if isnan then true else . >= 7 end`; (c) `<` → `&lt;` w `cell`; (d) poprawić komentarz; (e) zdanie o metodzie merge w README przy kroku 3; (f) rozszerzyć punkt bramki w CLAUDE.md o `.github/workflows/security.yml`, `.github/gitleaks.toml` i `.github/codeql/`; (g) jedno zdanie w README 5.4: w przykładach pisz `<hasło>`.
- **Decision**: FIXED — (a) wpis pasujący tylko do wyniku `info` jest błędem; (b) NaN blokuje; (c) `<`/`>` ucieczka w `cell`; (d) komentarz concurrency poprawiony, luka w README 5.4; (e) zdanie o metodzie merge w kroku 3 README; (f) CLAUDE.md rozszerzone o pliki `.github/`; (g) zdanie o `<hasło>` w README 5.4.
