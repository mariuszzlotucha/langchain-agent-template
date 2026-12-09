# SAST i skan sekretów jako wymagane checki PR — Plan Brief

> Full plan: `context/changes/security-scans-in-ci/plan.md`

## What & Why

Dodajemy dwa checki PR: `sast` (CodeQL) odrzuca PR z podatnym wzorcem o wysokiej wadze, a `secret-scan` (Gitleaks) odrzuca PR, którego którykolwiek commit zawiera sekret. To wycinek S-30 z roadmapy (MS-19). Dziś jedyną kontrolą bezpieczeństwa w CI jest `npm audit`.

## Starting Point

CI ma `ci.yml` (`check`, `integration`, `evals`) i `review.yml` (`ai-review`). Repo jest publiczne, code scanning i secret scanning są wyłączone, a ruleset `main` wymaga checków `check` i `integration`. Pomiar na `main`: Gitleaks 0 wycieków w całej historii; CodeQL (zestaw domyślny, bez testów) 3 znaleziska o wadze ≥ 7.0.

## Desired End State

Każdy PR ma dwa nowe wymagane checki z workflow `.github/workflows/security.yml`. PR z SQL injection, command injection albo `eval` na danych wejściowych nie da się scalić. PR z kluczem API w dowolnym commicie też nie, nawet gdy późniejszy commit klucz usuwa. Wyjątki są tylko w `.github/` i każdy ma powód.

## Key Decisions Made

| Decyzja | Wybór | Dlaczego |
|---|---|---|
| Narzędzie SAST | CodeQL, zestaw domyślny, JS/TS i Actions | Wykrył 6 z 6 wzorców próbki; Semgrep CE wykrył 2 z 6 |
| Narzędzie do sekretów | Gitleaks 8.30.1, obraz przypięty digestem | 0 fałszywych alarmów na historii repo, licencja MIT |
| Kiedy bramka blokuje | Od pierwszego dnia | Wynik S-30 to „PR nie przechodzi CI”, a nie raport |
| Próg SAST | `security-severity` ≥ 7.0 albo poziom `error` bez tej wagi, w całym repo | Ta sama reguła co check GitHuba, ale nie tylko dla linii z diffu |
| Tryb diffu CodeQL | Wyłączony zmienną `CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false"` | Domyślnie akcja na PR zwraca tylko znaleziska z diffu, więc bramka na całe repo by nie działała |
| Niepasujący wyjątek SAST | Błąd bramki | Wykrywa powrót trybu diffu i martwe wpisy |
| „Sekret w diffie” | Każdy commit PR (`base..head`), także scalający (`--diff-merges=first-parent`) | Repo jest publiczne: klucz z wypchniętej gałęzi już wyciekł; `git log -p` bez tej opcji pomija diff scaleń |
| Stan początkowy `main` | Testy poza skanem, dwie poprawki w `tools/code-reviewer/`, jeden wyjątek (`safe-compare.ts`) | Na start zostaje jeden wyjątek zamiast sześciu |
| Wyjątki | Tylko pliki w `.github/`, z powodem; komentarze w kodzie wyłączone | PR nie wyciszy własnego znaleziska bez zmiany w `.github/`, którą właściciel czyta sam |
| Licencja CodeQL | Ryzyko zapisane jako T31 w `docs/TO-BE-DISCUSSED.md` | Warunki CLI wymagają licencji OSI, repo jej nie ma; decyzja prawna poza S-30 |
| Ustawienia repo | Do rulesetu wchodzą tylko `sast` i `secret-scan` | Push protection i `ai-review` zostają poza zakresem |
| Gdzie leży bramka SAST | Krok `run:` z `jq` w workflow | `analyze` nie kończy joba błędem, a logika bramki ma leżeć w `.github/` |
| Osobny workflow | `security.yml`, bez filtrów ścieżek | Sekret trafia też do `*.md`; `ci.yml` zostaje dla S-26 |

## Scope

**In scope:**
- workflow `security.yml` z jobami `sast` i `secret-scan`;
- `.github/gitleaks.toml` z regułą na hasło w adresie URL;
- `.github/codeql/codeql-config.yml` i `.github/codeql/allowlist.json`;
- autotest skanera sekretów w każdym przebiegu;
- testy workflow i bramki w `tools/code-reviewer/tests/`;
- dwie poprawki jednolinijkowe w `tools/code-reviewer/`;
- README 5.4, `CLAUDE.md`, `CODE_REVIEW.md`, T31, model zagrożeń, roadmapa;
- próbny PR i zmiana rulesetu `main`.

**Out of scope:**
- Semgrep, TruffleHog, Betterleaks, zestaw `security-extended`;
- SAST w katalogach testów i blokowanie wagi poniżej 7.0;
- push protection GitHuba i przywrócenie `ai-review` do rulesetu;
- plik `LICENSE`;
- zmiany w `ci.yml` i w `src/`;
- skan według harmonogramu.

## Architecture / Approach

Dwa niezależne joby w jednym workflow, wyzwalane przez `pull_request` i `push` do `main`. `secret-scan`: wybór zakresu commitów, autotest na kluczach z `openssl rand`, skan Gitleaks w kontenerze. `sast`: `codeql-action` buduje bazę i zapisuje SARIF, a krok `Gate on high-severity findings` czyta SARIF i plik wyjątków i decyduje kodem wyjścia. Wynik nie zależy od ustawień code scanning w GitHubie. Brak SARIF, nieznana reguła i błędny plik wyjątków kończą się błędem.

## Phases at a Glance

| Faza | Co dostarcza | Główne ryzyko |
|---|---|---|
| 1. Skan sekretów | Job `secret-scan`, konfiguracja Gitleaks, autotest, testy workflow | Reguła na hasło w URL zgłasza lokalne adresy z repo |
| 2. SAST | Job `sast`, bramka SARIF, plik wyjątków, dwie poprawki kodu, lokalny przebieg CodeQL | Poprawka nie gasi znaleziska CodeQL; sprawdza to lokalny przebieg przed PR |
| 3. Dokumentacja i decyzje | README 5.4, T31, `CLAUDE.md`, model zagrożeń | Dokument rozjeżdża się z zachowaniem bramki |
| 4. Dowód bramki i ruleset | Próbny PR z czerwonymi checkami, checki w rulesecie, odrzucony alert `safe-compare.ts` | Ruleset zmieniony przed merge'em blokuje wszystkie PR |

**Prerequisites:** Docker lokalnie (skan Gitleaks w fazie 1), 560 MB pobrania i 1,4 GB dysku na CodeQL CLI (faza 2), dostęp `gh` do repo, potwierdzenie właściciela przy zmianie rulesetu i odrzuceniu alertu.
**Estimated effort:** jedna sesja `/goal` na fazy 1–3, potem sprawdzenia ręczne fazy 4 w trzech krokach: przed PR (4.1), po otwarciu PR (4.2), po merge'u (4.3 i 4.4).

## Open Risks & Assumptions

- Warunki CodeQL CLI wymagają licencji OSI, której repo nie ma (T31).
- PR Dependabota podbijający `codeql-action` może przynieść nowe znaleziska w starym kodzie, zmienić odcisk linii w wyjątku albo zmienić wewnętrzną zmienną, która wyłącza tryb diffu.
- Bezpiecznik „niepasujący wyjątek to błąd” działa, dopóki plik wyjątków nie jest pusty.
- Gitleaks dostaje już tylko poprawki bezpieczeństwa; nowe formaty kluczy wymagają własnych reguł.
- Klucz wklejony w zwykłe zdanie bez słowa kluczowego nie jest wykrywany.
- PR z forka może nie wysłać SARIF i dostać czerwony `sast`.
- Próbny PR uruchamia płatny `ai-review` (jeden przegląd).
- README i `CODE_REVIEW.md` nadal podają `ai-review` jako wymagany check, a ruleset go nie zawiera.

## Success Criteria (Summary)

- Próbny PR z podatnym plikiem i kluczem usuniętym w kolejnym commicie ma czerwone `sast` i `secret-scan`.
- PR implementacji ma oba checki zielone, z jednym opisanym wyjątkiem.
- Ruleset `main` wymaga `check`, `integration`, `sast` i `secret-scan`.
