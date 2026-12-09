# SAST i skan sekretów jako wymagane checki PR: plan implementacji

## Overview

Dodajemy dwa checki PR w nowym workflow `.github/workflows/security.yml`. Job `sast` uruchamia CodeQL i kończy się błędem, gdy w repozytorium jest podatny wzorzec o wysokiej wadze. Job `secret-scan` uruchamia Gitleaks na każdym commicie PR i kończy się błędem, gdy którykolwiek commit zawiera sekret. Po merge'u oba checki trafiają do rulesetu `main`, więc czerwony skan blokuje merge (S-30, MS-19).

## Current State Analysis

- CI ma trzy workflow: `ci.yml` (`changes`, `check`, `integration`, `evals`), `review.yml` (`ai-review`) i `claude-review.yml`. Żaden nie skanuje kodu pod kątem podatności ani sekretów. Jedyna kontrola bezpieczeństwa to `npm audit --omit=dev --audit-level=high` w jobie `check` (`.github/workflows/ci.yml:79-80`).
- Repozytorium jest publiczne i należy do konta osobistego. Code scanning ma stan `not-configured`, a secret scanning i push protection są wyłączone (odczyt z API, 2026-12-09).
- Ruleset `main` (id `28815750`) wymaga checków `check` i `integration`, oba ze źródłem GitHub Actions (`integration_id: 15368`). README (sekcja 5.1) podaje `check` i `ai-review`, a `CODE_REVIEW.md:93` podaje `check`, `integration` i `ai-review`.
- Akcje są przypięte pełnym SHA commita, workflow mają `permissions: contents: read`, checkout ma `persist-credentials: false`. Wartości trafiają do bloków `run:` przez `env`, nigdy przez `${{ }}` w skrypcie. W `review.yml` i w akcji `ai-reviewer` pilnuje tego test `tools/code-reviewer/tests/ai-review-workflow.test.ts:19`; `ci.yml` nie ma takiego testu.
- Logikę bloków `run:` testuje helper `tools/code-reviewer/tests/helpers/workflow-steps.ts`: uruchamia krok pod zaślepkami `gh` i `npm`, a `git`, `npx` i `curl` odrzuca kodem 127 (`workflow-steps.ts:162`). `jq` pochodzi z systemu. Ograniczenia helpera: `loadSteps` zwraca płaską listę kroków bez identyfikatorów jobów, a typ `WorkflowStep` ma tylko `name`, `if`, `run` i `shell` (`:45-50`, `:172-179`); opcja `files` przyjmuje tekst i nie tworzy podkatalogów (`:223-224`); `runStep` bierze pierwszy krok o danej nazwie z całego pliku (`:202`) i uruchamia go jako `bash -e`, bez `pipefail` (`:255`).
- S-30 istnieje tylko w `context/foundation/roadmap.md:345`. W `docs/plan-implementacji/` nie ma zadania dla SAST ani skanu sekretów.
- Repozytorium nie ma pliku `LICENSE`.

Pomiar z 2026-12-09 na czystym klonie `main` (narzędzia w wersjach z tego planu):

| Narzędzie | Wynik |
|---|---|
| Gitleaks 8.30.1, cała historia i drzewo plików (243 commity bez diffów scaleń; 305 z `--diff-merges=first-parent`) | 0 wycieków |
| CodeQL 2.27.6, język `actions`, zestaw `security-extended` | 0 znalezisk |
| CodeQL 2.27.6, JS/TS, zestaw domyślny (`code-scanning`), całe repo | 6 znalezisk, wszystkie z `security-severity` ≥ 7.0 |
| CodeQL 2.27.6, JS/TS, zestaw domyślny, bez `tests/` i `tools/code-reviewer/tests/` | 3 znaleziska (tabela niżej) |

| Plik | Zapytanie | `security-severity` | `primaryLocationLineHash` | Decyzja |
|---|---|---|---|---|
| `src/api/common/auth/safe-compare.ts:3` | `js/insufficient-password-hash` | 8.1 | `4420550d240901d0:1` | Wyjątek: SHA-256 wyrównuje długość przed `timingSafeEqual`, nie przechowuje hasła |
| `tools/code-reviewer/evals/report.ts:108` | `js/incomplete-sanitization` | 7.8 | `2cb489d9bca04626:1` | Poprawka kodu |
| `tools/code-reviewer/tools.ts:76` | `js/incomplete-sanitization` | 7.8 | `8c4ffb4a9a228da0:1` | Poprawka kodu |

Pomiar na próbce sześciu podatnych wzorców (SQL przez konkatenację, `exec` z wejściem, `eval`, MD5 hasła, XSS, otwarte przekierowanie): CodeQL z zestawem domyślnym zgłosił wszystkie sześć. Pięć ma `security-severity` ≥ 7.0. Otwarte przekierowanie ma 6.1.

Pomiar Gitleaks na formatach kluczy projektu, w dwóch commitach (pierwszy dodaje pliki, drugi je usuwa): wykrył 6 z 8. Zgłosił klucz OpenAI (`openai-api-key`) oraz klucze OpenRouter, LangSmith, `API_KEY`, `REDACTION_HMAC_SECRET` i stałą w TypeScript (`generic-api-key`). Nie zgłosił hasła w `postgres://app:<hasło>@host` ani klucza wklejonego w zdanie bez słowa kluczowego.

## Desired End State

- PR z podatnym wzorcem o wysokiej wadze ma czerwony check `sast`. PR, którego którykolwiek commit zawiera sekret, ma czerwony check `secret-scan`. Oba są wymagane przez ruleset `main`, więc taki PR nie da się scalić.
- „Wysoka waga” znaczy: wynik CodeQL z `security-severity` ≥ 7.0 albo, gdy zapytanie nie ma tej właściwości, z poziomem `error`. Skan obejmuje całe repo poza katalogami testów, nie tylko zmienione linie, także na PR: tryb diffu `codeql-action` jest wyłączony. Wyniki o niższej wadze są w podsumowaniu joba i nie blokują.
- „Sekret w diffie” znaczy: sekret w dowolnym commicie PR (`base..head`), także gdy późniejszy commit go usuwa i także gdy dodaje go commit scalający.
- Wyjątki żyją tylko w `.github/`: `.github/codeql/allowlist.json` dla SAST oraz `.github/gitleaks.toml` i `.github/.gitleaksignore` dla sekretów. Każdy wyjątek ma powód. Komentarze wyciszające w kodzie nie działają.
- `main` po merge'u jest zielony z dokładnie jednym wyjątkiem SAST (`safe-compare.ts`).

Weryfikacja: testy w `tools/code-reviewer/tests/security-workflow.test.ts`, autotest skanera sekretów w każdym przebiegu joba, próbny PR z podatnym plikiem i sztucznym sekretem (faza 4), odczyt rulesetu z API.

### Key Discoveries:

- `github/codeql-action/analyze` nie kończy joba błędem przy alertach, tylko wysyła SARIF. Natywny check „Code scanning results” i reguła rulesetu „Require code scanning results” patrzą wyłącznie na linie z diffu PR. Bramka na całe repo wymaga więc własnego kroku, który czyta SARIF z wyjścia `sarif-output` akcji.
- `codeql-action` v4.39.6 ma flagę `DiffInformedQueries` z wartością domyślną `true` (`src/feature-flags.ts`). Na zdarzeniu `pull_request` akcja ogranicza zapytania do zakresów diffu (`restrictAlertsTo`, `src/analyze.ts:286`) i filtruje alerty (`src/upload-lib.ts:1078`), więc SARIF na PR zawiera tylko znaleziska z diffu. Zmienna `CODEQL_ACTION_DIFF_INFORMED_QUERIES` o wartości `false` wyłącza ten tryb (`src/feature-flags.ts:452`).
- CodeQL zapisuje reguły w `runs[].tool.driver.rules`, a wynik wskazuje regułę przez `ruleId` i `rule.index`. Waga jest w `rules[].properties["security-severity"]` jako tekst (np. `"8.1"`), poziom w `rules[].defaultConfiguration.level`. Wyniki nie mają własnego pola `level`.
- `paths-ignore` w pliku konfiguracyjnym CodeQL działa dla JS/TS z `build-mode: none` (sprawdzone: 6 znalezisk bez konfiguracji, 3 z nią).
- Wyłączenie całego zapytania przez `query-filters` odpada: `js/insufficient-password-hash` zgłasza też MD5 hasła z próbki. Wyjątek musi wskazywać jedno znalezisko, stąd odcisk linii `partialFingerprints.primaryLocationLineHash`.
- Polecenie `gitleaks git --log-opts="<base>..<head>"` skanuje łatki z `git log -p`, więc zgłasza sekret dodany i usunięty w tym samym PR. Wymaga pełnej historii (`fetch-depth: 0`). Kody wyjścia: 0 bez wycieków, 1 przy wycieku albo błędzie.
- `git log -p` nie pokazuje diffu commitów scalających. Próba: gałąź scala `main` i w tym commicie dodaje `API_KEY`; zakres `base..head` dał „1 commits scanned, no leaks found”, a `--diff-merges=first-parent base..head` dał „2 commits scanned, leaks found: 1”. Diff scalenia względem pierwszego rodzica pokazuje też zmiany przyniesione z `main`.
- Flaga `--ignore-gitleaks-allow` wyłącza komentarze `gitleaks:allow`. Flaga `--gitleaks-ignore-path` domyślnie wskazuje `.`, więc bez niej PR mógłby dodać `.gitleaksignore` w korzeniu, poza `.github/`.
- Kontener Gitleaks czyta repo zamontowane tylko do odczytu, gdy dostanie `safe.directory` przez zmienne `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0` i `GIT_CONFIG_VALUE_0`.
- Gitleaks dostaje już tylko poprawki bezpieczeństwa (autor przeszedł na Betterleaks). Dependabot nie podbija digestu obrazu w bloku `run:`.
- Wersja `codeql-action` wyznacza wersję CodeQL CLI i zapytań (v4.39.6 → 2.27.6). Zestaw zapytań zmienia się więc tylko w PR Dependabota, który podbija akcję, i tam pojawią się ewentualne nowe znaleziska.
- Wymagany check, którego workflow nie ma jeszcze na `main`, nigdy nie raportuje i blokuje pozostałe PR. Ruleset można zmienić dopiero po merge'u kodu.
- Warunki CodeQL CLI pozwalają na użycie w CI dla kodu na licencji OSI. Dokumentacja GitHuba udostępnia code scanning każdemu publicznemu repo. Repo nie ma licencji.

## What We're NOT Doing

- Semgrep, Opengrep, Bearer, TruffleHog i Betterleaks: nie wchodzą. Semgrep CE wykrył 2 z 6 wzorców próbki.
- Zestaw `security-extended`: zostaje domyślny. Znaleziska tylko z rozszerzonego (`js/remote-property-injection` w `src/api/conversations/approvals.service.ts:247`, `js/file-system-race` w `src/ingestion/load-markdown.ts:26`) nie są rozstrzygane w tej zmianie.
- SAST w katalogach testów (`tests/`, `tools/code-reviewer/tests/`): podatny wzorzec w pliku testu nie blokuje PR.
- Blokowanie wyników o `security-severity` poniżej 7.0 (np. otwarte przekierowanie, 6.1).
- Komentarze wyciszające w kodzie (`gitleaks:allow`, komentarze CodeQL) i odrzucanie alertów w zakładce Security jako sposób na przejście bramki.
- Natywny secret scanning i push protection GitHuba: nie włączamy.
- Przywrócenie `ai-review` do rulesetu i poprawa zdań o `ai-review` w README i `CODE_REVIEW.md`. Rozbieżność zostaje do decyzji właściciela.
- Plik `LICENSE`: decyzja prawna poza S-30, zapisana jako T31.
- Wykrywanie klucza wklejonego w zwykłe zdanie bez słowa kluczowego. Żadna reguła Gitleaks go nie łapie.
- Skan według harmonogramu (`schedule`) i skan historii przy każdym PR. Historia jest dziś czysta, a PR skanuje własne commity.
- Zmiany w `ci.yml` (zostaje dla S-26) i w `src/`.
- Automatyczne podbijanie digestu Gitleaks.

## Implementation Approach

Jeden nowy workflow z dwoma niezależnymi jobami, bez filtrów ścieżek i bez `if:` na poziomie joba: sekret trafia też do `*.md`, a pominięty wymagany check przechodzi po cichu. Każdy job sam decyduje o wyniku kodem wyjścia, więc bramka nie zależy od ustawień code scanning w GitHubie.

Wszystko, co stanowi bramkę, leży w `.github/` (workflow, konfiguracje, wyjątki). To ta sama zasada co dla `ai-review`: PR, który zmienia `.github/`, właściciel czyta sam. Dlatego logika bramki SAST jest krokiem `run:` z `jq`, a nie skryptem w `scripts/`.

Testy idą do pakietu `tools/code-reviewer/`, bo tam jest helper do uruchamiania kroków workflow i parser YAML. Faza 1 dodaje workflow z jobem `secret-scan`, faza 2 dopisuje job `sast`. Dowód na prawdziwym GitHubie (próbny PR) i zmiana rulesetu są w fazie 4.

## Critical Implementation Details

### Kolejność: ruleset dopiero po merge'u

Dodanie `sast` i `secret-scan` do rulesetu przed scaleniem PR implementacji zablokuje każdy inny PR: jego wersja workflow nie ma tych jobów, więc check nigdy nie zaraportuje. Wiersz 4.3 wykonuje się po merge'u. PR otwarte przed merge'em muszą potem scalić `main`, żeby zaraportować oba checki.

### Bramka SAST zawodzi bezpiecznie

Brak pliku SARIF, wynik bez dającej się znaleźć reguły, błędny plik wyjątków i wyjątek, który nie pasuje do żadnego wyniku, kończą krok kodem 1. Właściwość `suppressions` wyniku jest ignorowana: wyciszenie w kodzie nie zdejmuje blokady.

### Tryb diffu CodeQL musi być wyłączony

Bez `CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false"` w `env` joba `sast` przebieg na PR widzi tylko linie z diffu i bramka na całe repo przestaje działać bez żadnego błędu. Zmienna jest wewnętrznym przełącznikiem akcji i może zmienić nazwę przy podbiciu wersji. Dlatego niepasujący wyjątek jest błędem: znalezisko `safe-compare.ts` musi być widoczne w każdym przebiegu, a jego brak na PR, który nie dotyka tego pliku, oznacza, że analiza znów jest zawężona. Ten bezpiecznik działa, dopóki plik wyjątków nie jest pusty.

### Jedna definicja wywołania Gitleaks

Autotest i właściwy skan muszą używać tego samego obrazu, tej samej konfiguracji i tych samych flag, inaczej autotest dowodzi czegoś innego niż skan. Obraz i flagi są zdefiniowane raz, w `env` joba.

### Sztuczne sekrety powstają w czasie działania

Autotest i próbny PR generują klucze poleceniem `openssl rand`. Żaden ciąg wyglądający na sekret nie leży w repo jako fikstura: zgłosiłby go skan historii i skanery zewnętrzne.

## Phase 1: Skan sekretów

### Overview

Powstaje workflow `security.yml` z jobem `secret-scan`, konfiguracja Gitleaks z regułą na hasło w adresie URL i testy workflow. Po tej fazie każdy PR ma check `secret-scan` (jeszcze niewymagany).

### Changes Required:

#### 1. Konfiguracja Gitleaks

**File**: `.github/gitleaks.toml`

**Intent**: Zachować domyślne reguły Gitleaks i dodać regułę na hasło wpisane w adres URL, bo domyślny zestaw nie zgłasza `DATABASE_URL` z hasłem. Lokalne dane z repo (`agent:agent@localhost`) dostają wyjątek z powodem.

**Contract**:
- `[extend] useDefault = true`.
- Reguła `url-embedded-credentials`: zgłasza `postgres://app:<20 losowych znaków alfanumerycznych>@db.internal:5432/app`. Sekretem jest hasło (grupa przechwytująca).
- Reguła nie zgłasza: `postgresql://agent:agent@localhost:5432/agent` (`.env.example:86`, `tests/support/test-env.ts:13`), `postgresql://***@localhost:5432/agent` (`tests/unit/config/env.test.ts:470`), adresów bez hasła ani symboli zastępczych (`<hasło>`, `${VAR}`).
- Każdy wpis `[[allowlists]]` i `[[rules.allowlists]]` ma pole `description` z powodem.
- Skan całej historii repo z tą konfiguracją daje 0 wycieków.

#### 2. Workflow i job `secret-scan`

**File**: `.github/workflows/security.yml`

**Intent**: Uruchomić Gitleaks na commitach PR i na commitach wypchniętych do `main`, tak żeby sekret w dowolnym commicie dawał czerwony check. Nagłówek pliku opisuje po angielsku, co blokuje każdy job i gdzie są wyjątki, w stylu komentarza w `review.yml`.

**Contract**:
- `name: Security`. Wyzwalacze: `pull_request` i `push`, oba z `branches: [main]`, bez `paths` i `paths-ignore`.
- `permissions: contents: read` na poziomie workflow. Grupa `concurrency` według wzoru z `ci.yml:13`, z własnym prefiksem.
- Job o identyfikatorze `secret-scan`, bez `if:`, z `timeout-minutes`. Identyfikator joba jest nazwą checku w rulesecie.
- Checkout przypięty tym samym SHA co w `ci.yml`, z `fetch-depth: 0` i `persist-credentials: false`.
- Obraz `ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f` i flagi są w `env` joba, zdefiniowane raz. Digest sprawdź ponownie przy implementacji.
- Flagi skanu: `--config` wskazuje `.github/gitleaks.toml`, `--gitleaks-ignore-path` wskazuje `.github`, do tego `--ignore-gitleaks-allow`, `--redact`, `--no-banner`.
- Repo jest montowane do kontenera tylko do odczytu, z `safe.directory` przez zmienne `GIT_CONFIG_*`.

#### 3. Krok wyboru zakresu commitów

**File**: `.github/workflows/security.yml`

**Intent**: Wyliczyć zakres `git log` dla skanu z danych zdarzenia, w osobnym kroku bez `git` i bez `docker`, żeby dało się go przetestować helperem.

**Contract**: krok o nazwie `Select the commit range`, wejścia przez `env` (`EVENT`, `BASE_SHA`, `HEAD_SHA`, `BEFORE`, `SHA`), wyjście `log_opts`:

| Zdarzenie | `log_opts` |
|---|---|
| `pull_request` | `--diff-merges=first-parent <BASE_SHA>..<HEAD_SHA>` |
| `push`, `BEFORE` to prawdziwy commit | `--diff-merges=first-parent <BEFORE>..<SHA>` |
| `push`, `BEFORE` to 40 zer | `--diff-merges=first-parent <SHA>` (cała historia osiągalna z `SHA`) |

Opcja `--diff-merges=first-parent` jest w każdym wariancie: bez niej sekret dodany w commicie scalającym nie jest skanowany.

#### 4. Autotest skanera

**File**: `.github/workflows/security.yml`

**Intent**: W każdym przebiegu udowodnić, że skaner z bieżącą konfiguracją nadal wykrywa sekret, także usunięty w kolejnym commicie. Zielony skan przy zepsutej konfiguracji byłby fałszywym dowodem.

**Contract**:
- Krok działa przed właściwym skanem. Tworzy repo git w `$RUNNER_TEMP`. Na gałęzi próbnej pierwszy commit dodaje plik z `API_KEY=<64 znaki hex z openssl rand>` i plik z `DATABASE_URL=postgres://app:<losowe hasło>@db.internal:5432/app`, drugi oba usuwa. Trzeci commit scala gałąź bazową i w samym scaleniu dodaje plik z innym kluczem `API_KEY`.
- Uruchamia Gitleaks tym samym obrazem, konfiguracją i flagami co właściwy skan, z `log_opts` w tej samej postaci co dla PR (`--diff-merges=first-parent <baza>..<głowa>`), z raportem JSON.
- Przechodzi tylko wtedy, gdy Gitleaks kończy się kodem 1, raport zawiera reguły `generic-api-key` i `url-embedded-credentials` z pierwszego commita oraz znalezisko, którego commit to commit scalający. Każdy inny wynik kończy krok błędem z komunikatem, że skaner nie wykrył próbki.

#### 5. Helper testów workflow

**File**: `tools/code-reviewer/tests/helpers/workflow-steps.ts`

**Intent**: Żaden test kroku nie może uruchomić prawdziwego kontenera.

**Contract**: `docker` dochodzi do `REFUSED_COMMANDS` (`workflow-steps.ts:162`); komentarz modułu wymienia go obok `git`, `npx` i `curl`.

#### 6. Testy fazy

**File**: `tools/code-reviewer/tests/security-workflow.test.ts`

**Intent**: Pilnować niezmienników workflow i logiki kroku zakresu, tak jak `ai-review-workflow.test.ts` pilnuje `review.yml`.

**Contract**: bloki `run:` test czyta przez `loadSteps` i `runStep`. Wyzwalacze, uprawnienia, `env`, `if`, `uses` i `with` test czyta własnym `parse()` z pakietu `yaml` (wzór: `ai-review-workflow.test.ts:484`), bo `loadSteps` nie zwraca jobów ani tych pól. Helper zmienia się tylko o `docker`. Sprawdzenia:
- każde `uses:` ma 40-znakowy SHA, a każde odwołanie do obrazu w `run:` i `env` ma `@sha256:`;
- żaden blok `run:` nie zawiera `${{`;
- wyzwalacze nie mają `paths` ani `paths-ignore`, a joby nie mają `if:`;
- workflow ma `permissions: contents: read`, a `secret-scan` nie podnosi uprawnień;
- checkout w `secret-scan` ma `fetch-depth: 0` i `persist-credentials: false`;
- flagi Gitleaks zawierają `--ignore-gitleaks-allow`, `--redact`, konfigurację z `.github/gitleaks.toml` i `--gitleaks-ignore-path` z `.github`;
- obraz i flagi występują w definicji joba raz, a krok autotestu i krok skanu odwołują się do tych samych zmiennych;
- krok `Select the commit range` zwraca trzy wartości z tabeli w punkcie 3 (`runStep`), każdą z `--diff-merges=first-parent`;
- nazwy kroków z blokiem `run:` są unikalne w całym pliku (`runStep` wybiera pierwszy krok o danej nazwie).

### Success Criteria:

#### Automated Verification:

- Testy pakietu recenzenta przechodzą, w tym nowy plik: `npm run review:check`
- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`
- Skan całej historii repo obrazem i flagami z workflow kończy się kodem 0 (uruchomiony lokalnie w Dockerze)
- Autotest uruchomiony lokalnie (dwa commity z kluczami z `openssl rand`, ten sam obraz i konfiguracja) kończy się wykryciem reguł `generic-api-key` i `url-embedded-credentials`
- Skan repo z plikiem `.gitleaksignore` dodanym w korzeniu próbnego klonu nadal zgłasza próbkę (plik spoza `.github/` nie wycisza)
- Autotest uruchomiony lokalnie zgłasza klucz dodany tylko w commicie scalającym, a ten sam skan bez `--diff-merges=first-parent` go nie zgłasza

---

## Phase 2: SAST

### Overview

Do `security.yml` dochodzi job `sast`: CodeQL dla JS/TS i Actions oraz krok bramki, który czyta SARIF i plik wyjątków. Dwa znaleziska w `tools/code-reviewer/` znikają przez poprawkę kodu, trzecie dostaje wyjątek.

### Changes Required:

#### 1. Konfiguracja CodeQL

**File**: `.github/codeql/codeql-config.yml`

**Intent**: Wyłączyć katalogi testów ze skanu i zostać przy domyślnym zestawie zapytań.

**Contract**: `paths-ignore` z `tests` i `tools/code-reviewer/tests`. Bez `queries`, `packs` i `query-filters`.

#### 2. Plik wyjątków SAST

**File**: `.github/codeql/allowlist.json`

**Intent**: Jedno miejsce na wyjątki od bramki SAST, każdy przypisany do jednego znaleziska i opisany powodem.

**Contract**: tablica obiektów z dokładnie czterema polami tekstowymi: `rule`, `path`, `lineHash`, `reason`. Wpis początkowy:

| Pole | Wartość |
|---|---|
| `rule` | `js/insufficient-password-hash` |
| `path` | `src/api/common/auth/safe-compare.ts` |
| `lineHash` | `4420550d240901d0:1` |
| `reason` | po angielsku: SHA-256 wyrównuje długość obu wartości przed `timingSafeEqual`; skrót nie jest przechowywany i nie chroni hasła |

Wyjątek pasuje, gdy zgadzają się wszystkie trzy pola: `rule` z `ruleId`, `path` z `artifactLocation.uri`, `lineHash` z `partialFingerprints.primaryLocationLineHash`. Zmiana treści linii zmienia odcisk i unieważnia wyjątek. Wpis, który nie pasuje do żadnego wyniku, kończy bramkę błędem, więc PR, który naprawia albo zmienia wyjątkowany kod, usuwa albo aktualizuje wpis w tym samym PR.

#### 3. Job `sast`

**File**: `.github/workflows/security.yml`

**Intent**: Zbudować bazę CodeQL, przeanalizować ją i przekazać SARIF do kroku bramki. Wyniki trafiają też do zakładki Security.

**Contract**:
- Job o identyfikatorze `sast`, bez `if:`, z `timeout-minutes: 15`. Uprawnienia joba: `contents: read` i `security-events: write`.
- `env` joba: `CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false"`, z komentarzem, że bez niej przebieg na PR analizuje tylko diff.
- Checkout jak w fazie 1 (`persist-credentials: false`).
- `github/codeql-action/init` i `github/codeql-action/analyze` przypięte do `819595899d1cfe1cc8699600736abce75d59edb3` (v4.39.6). SHA sprawdź przy implementacji przez `git ls-remote`.
- `init`: `languages: javascript-typescript, actions`, `build-mode: none`, `config-file` wskazuje `.github/codeql/codeql-config.yml`.
- `analyze` ma `id`, a jego wyjście `sarif-output` trafia do kroku bramki przez `env`. Wysyłka SARIF zostaje domyślna (`upload: always`).

#### 4. Krok bramki SARIF

**File**: `.github/workflows/security.yml`

**Intent**: Zdecydować o wyniku joba na podstawie plików SARIF i pliku wyjątków, niezależnie od ustawień code scanning w GitHubie.

**Contract**: krok o nazwie `Gate on high-severity findings`, wejścia przez `env`: `SARIF_DIR` i `ALLOWLIST`. Używa `jq`, bez sieci. Skrypt zaczyna od `set -o pipefail`: workflow i helper testów uruchamiają krok jako `bash -e`, bez `pipefail`.

| Sytuacja | Wynik kroku |
|---|---|
| W `SARIF_DIR` nie ma pliku `*.sarif` | kod 1 |
| `ALLOWLIST` nie jest poprawnym JSON-em, wpis ma inne pola niż cztery wymagane albo puste `reason` | kod 1 |
| Wynik, którego reguły nie da się znaleźć po `ruleId` w `tool.driver.rules` ani w `tool.extensions[].rules` | blokuje |
| Reguła ma `security-severity` ≥ 7.0 | blokuje |
| Reguła ma `security-severity` < 7.0, dowolny poziom | nie blokuje, trafia do podsumowania |
| Reguła nie ma `security-severity`, poziom `error` | blokuje |
| Reguła nie ma `security-severity`, poziom inny niż `error` | nie blokuje, trafia do podsumowania |
| Wynik blokujący z pasującym wpisem w `ALLOWLIST` | nie blokuje; podsumowanie pokazuje go z powodem |
| Wynik ma niepuste `suppressions` | traktowany jak każdy inny |
| Wpis w `ALLOWLIST` nie pasuje do żadnego wyniku | kod 1, komunikat wskazuje wpis i dwie możliwe przyczyny: kod się zmienił albo analiza jest zawężona do diffu |

Krok czyta wszystkie pliki `*.sarif` z katalogu (po jednym na język) i wszystkie `runs`. Kończy się kodem 1, gdy został choć jeden wynik blokujący bez wyjątku albo choć jeden niepasujący wpis. Do `GITHUB_STEP_SUMMARY` zapisuje tabelę: zapytanie, waga, plik z linią, status (blokuje, wyjątek, informacja). Komunikaty po angielsku.

#### 5. Poprawka `cell` w raporcie evali

**File**: `tools/code-reviewer/evals/report.ts`

**Intent**: Komórka tabeli Markdown ma uciekać także ukośnik wsteczny, inaczej tekst `\|` rozbija tabelę. To znalezisko `js/incomplete-sanitization` (`report.ts:108`).

**Contract**: `cell` zamienia najpierw każdy `\` na `\\`, potem każdy `|` na `\|`; spłaszczanie nowych linii bez zmian. Tekst wejściowy z czterech znaków `a`, `\`, `|`, `b` daje tekst z sześciu znaków: `a`, `\`, `\`, `\`, `|`, `b`. `cell` zostaje funkcją prywatną. Ma sześć wywołań, z czego trzy w punktach listy, nie w tabeli (`report.ts:202`, `:226`, `:283`): tam ukośnik z komunikatu błędu też zostanie podwojony, co w Markdownie renderuje się jako jeden ukośnik.

#### 6. Poprawka budowy wyrażenia `SECRET_FILE`

**File**: `tools/code-reviewer/tools.ts`

**Intent**: Zamiana glob na wyrażenie regularne ma uciekać wszystkie znaki specjalne, nie tylko kropkę. To znalezisko `js/incomplete-sanitization` (`tools.ts:76`).

**Contract**: zbiór ścieżek pasujących do `SECRET_FILE` dla obecnej listy `SECRET_GLOBS` nie zmienia się. `SECRET_FILE` i `SECRET_GLOBS` zostają prywatne. Istniejący test (`tools/code-reviewer/tests/tools.test.ts:183-198`) przechodzi bez zmian asercji, ale pokrywa tylko 3 z 10 globów, więc dochodzi test z punktu 7.

#### 7. Testy fazy

**File**: `tools/code-reviewer/tests/security-workflow.test.ts`, `tools/code-reviewer/tests/tools.test.ts`, `tools/code-reviewer/tests/evals.test.ts`

**Intent**: Sprawdzić każdą gałąź bramki na plikach SARIF zbudowanych w teście i niezmienniki joba `sast`.

**Contract**: SARIF powstaje w teście jako tekst z `JSON.stringify`, zapisany opcją `files` helpera `runStep` w katalogu `runner-temp/` albo płasko w katalogu tymczasowym (opcja nie tworzy podkatalogów), w kształcie z CodeQL 2.27.6 (reguły w `tool.driver.rules`, wynik z `ruleId`, `rule.index`, `partialFingerprints.primaryLocationLineHash`). Nazwane przypadki:
- `security-severity` równe `"7.0"` blokuje, `"6.9"` nie blokuje;
- `security-severity` `"6.1"` z poziomem `error` nie blokuje;
- brak `security-severity` i poziom `error` blokuje, poziom `warning` nie blokuje;
- brak plików SARIF kończy się kodem 1;
- wynik z nieznanym `ruleId` blokuje;
- reguła zapisana w `tool.extensions[].rules` jest znajdowana;
- dwa pliki SARIF: blokujący wynik w drugim pliku kończy krok kodem 1;
- wynik z pasującym wyjątkiem przechodzi, a podsumowanie zawiera jego `reason`;
- wyjątek z innym `lineHash` nie działa;
- wyjątek z pustym `reason` kończy krok kodem 1; wyjątek z dodatkowym polem też;
- wynik z niepustym `suppressions` nadal blokuje;
- wyjątek niepasujący do żadnego wyniku kończy krok kodem 1;
- krok kończy się kodem 1, gdy `jq` zawiedzie w środku potoku (uszkodzony plik SARIF).

Niezmienniki joba `sast`: uprawnienia tylko `contents: read` i `security-events: write`; `security-events: write` nie występuje poza tym jobem; `init` ma `config-file`, oba języki i `build-mode: none`, bez `queries`; `env` joba ma `CODEQL_ACTION_DIFF_INFORMED_QUERIES` równe `"false"`; `init` i `analyze` mają ten sam SHA; testy z fazy 1 (SHA, `${{`, brak `if:`) obejmują też ten job. Test czyta `.github/codeql/allowlist.json` i sprawdza, że każdy wpis ma cztery niepuste pola.

Dla poprawek, bez nowych eksportów:
- `cell` przez `renderReport`, w bloku `describe("report.ts")` (`evals.test.ts:564`): nazwa przypadku z ukośnikiem przed kreską daje w tabeli komórkę z kontraktu z punktu 5;
- `SECRET_FILE` przez `readFile.execute` (jak `tools.test.ts:183`): po jednej ścieżce dla każdego z 10 globów jest odrzucana, a ścieżki podobne, które nie są plikami sekretów (np. `src/environment.ts`, `docs/keynote.md`), przechodzą.

#### 8. Lokalna weryfikacja CodeQL

**File**: brak zmian w repo (katalog tymczasowy poza repo)

**Intent**: Sprawdzić przed PR, że poprawki z punktów 5 i 6 gaszą znaleziska CodeQL i że odcisk w pliku wyjątków pasuje. Bez tego błąd widać dopiero w CI.

**Contract**:
- Paczka `codeql-bundle-linux64.tar.zst` z wydania `codeql-bundle-v2.27.6` repozytorium `github/codeql-action`, suma SHA-256 `ebdb5704296af9751b378a03b24fe1f7ede5727455905bb64a9a82939beb1b4b`, rozpakowana w katalogu tymczasowym.
- Analiza na czystym klonie gałęzi zmiany (bez `node_modules` i `dist`): `database create` z `--language=javascript-typescript`, `--build-mode=none` i `--codescanning-config` wskazującym `.github/codeql/codeql-config.yml`; `database analyze` z zestawem `codeql/javascript-queries:codeql-suites/javascript-code-scanning.qls` i formatem `sarif-latest`.
- Oczekiwany wynik: dokładnie jedno znalezisko, `js/insufficient-password-hash` w `src/api/common/auth/safe-compare.ts`, z `primaryLocationLineHash` równym wpisowi w `.github/codeql/allowlist.json`.
- Reguła: gdy poprawka nie gasi znaleziska, zmień poprawkę. Nowy wyjątek dla `report.ts` albo `tools.ts` nie wchodzi w grę. Gdy odcisk `safe-compare.ts` różni się od zapisanego, wpisz odczytany.

### Success Criteria:

#### Automated Verification:

- Testy pakietu recenzenta przechodzą, w tym przypadki bramki: `npm run review:check`
- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`
- Krok bramki uruchomiony przez `runStep` na SARIF z trzema znaleziskami z tabeli w Current State i z plikiem `.github/codeql/allowlist.json` z repo blokuje dokładnie dwa znaleziska z `tools/code-reviewer/` (stan sprzed poprawek)
- Ten sam test na SARIF z samym znaleziskiem `safe-compare.ts` kończy się kodem 0 (stan po poprawkach)
- Lokalny przebieg CodeQL 2.27.6 na czystym klonie gałęzi daje dokładnie jedno znalezisko (`safe-compare.ts`), a jego odcisk zgadza się z `.github/codeql/allowlist.json`

---

## Phase 3: Dokumentacja i decyzje

### Overview

Dokumenty opisują nowe checki, procedurę wyjątku i otwartą decyzję o licencji. Agent piszący kod dostaje regułę o wyjątkach w `CLAUDE.md`.

### Changes Required:

#### 1. README

**File**: `README.md`

**Intent**: Opisać workflow `security.yml` i dać autorowi PR procedurę na czerwony check.

**Contract**:
- Sekcja 5.1: punkt o `security.yml` z jobami `sast` i `secret-scan`; zdanie o rulesecie mówi, że `sast` i `secret-scan` są wymagane od zmiany rulesetu po merge'u tej zmiany (krok 4.3), a nie od samego merge'u. Zdania o `ai-review` zostają bez zmian.
- Nowa sekcja `### 5.4. Skany bezpieczeństwa`: co blokuje każdy check (próg 7.0, każdy commit PR), czego nie obejmuje (testy, waga poniżej 7.0, klucz w zwykłym zdaniu, PR z forka), jak dodać wyjątek w obu plikach i że wymaga powodu, że wyjątek SAST niepasujący do żadnego wyniku kończy `sast` błędem i trzeba go usunąć razem z poprawką kodu, że o merge'u decyduje `sast`, a nie check „CodeQL” ani alerty w zakładce Security (wyjątek z `allowlist.json` nie zamyka alertu w GitHubie), że diff scalenia `main` do gałęzi pokazuje też zmiany z `main`, więc trwałe wyjątki sekretów idą do `gitleaks.toml`, a odcisk commita w `.github/.gitleaksignore` służy tylko wymienionemu kluczowi, co zrobić przy czerwonym `secret-scan` (najpierw wymiana klucza, potem przepisanie historii gałęzi albo odcisk w `.github/.gitleaksignore`), polecenie lokalnego skanu Gitleaks w Dockerze, jak podbić wersje (CodeQL przez Dependabota, digest Gitleaks ręcznie), break-glass dla obu checków na tych samych zasadach co `ai-review` (decyduje właściciel, agent nie zdejmuje checku).

#### 2. Zasady dla agenta i przeglądu

**File**: `CLAUDE.md`, `CODE_REVIEW.md`

**Intent**: Agent nie może wyciszać znaleziska komentarzem, a opis rulesetu ma wymieniać nowe checki.

**Contract**: w `CLAUDE.md`, sekcja „Narzędzia”: jeden punkt, że wyjątki od `sast` i `secret-scan` idą tylko do `.github/codeql/allowlist.json` i `.github/gitleaks.toml`, z powodem, bez komentarzy wyciszających w kodzie. W `CODE_REVIEW.md:93`: `sast` i `secret-scan` dopisane do listy checków rulesetu, z tym samym zastrzeżeniem co w README (wymagane od kroku 4.3).

#### 3. Decyzja o licencji

**File**: `docs/TO-BE-DISCUSSED.md`

**Intent**: Zapisać rozbieżność między warunkami CodeQL CLI a brakiem licencji repo jako decyzję do podjęcia.

**Contract**: nowy punkt `## T31. Licencja repozytorium a warunki CodeQL` w formacie T30 (pytanie, kontekst, opcje, rekomendacja z częściami **Wybór**, **Dlaczego**, **Zmiana w planie**, **Wrócić, gdy**). Opcje: zostawić bez licencji i używać CodeQL zgodnie z dokumentacją GitHuba; dodać licencję OSI; zmienić narzędzie SAST na takie bez tego warunku. Rekomendacja: pierwsza opcja do czasu decyzji o licencji szablonu. Wiersz w tabeli podsumowania i w tabeli zmian w planie.

#### 4. Model zagrożeń i roadmapa

**File**: `docs/THREAT-MODEL.md`, `context/foundation/roadmap.md`

**Intent**: Pokazać, które zagrożenia pokrywają nowe checki i jakie luki zostają.

**Contract**: w tabeli zagrożeń dwa wiersze: klucz w historii repozytorium (zabezpieczenie: `secret-scan`, luka: klucz w zwykłym zdaniu, push protection wyłączone) i podatny wzorzec w kodzie (zabezpieczenie: `sast`, luka: testy poza skanem, waga poniżej 7.0, T31). W roadmapie, w bloku S-30: niewiadoma o regułach zastąpiona przyjętą decyzją (bramka od pierwszego dnia, próg 7.0).

### Success Criteria:

#### Automated Verification:

- Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test`
- `README.md` zawiera nagłówek `### 5.4. Skany bezpieczeństwa`, a `docs/TO-BE-DISCUSSED.md` nagłówek `## T31.` oraz wiersze T31 w obu tabelach (sprawdzenie `grep`)
- Każda ścieżka pliku wymieniona w nowej sekcji README istnieje w repo

---

## Phase 4: Dowód bramki i ruleset

### Overview

Sprawdzenia na prawdziwym GitHubie. Wykonuje je Claude, a wyniki zapisuje w `context/changes/security-scans-in-ci/reviews/manual-checks.md`. Zmiana rulesetu i odrzucenie alertu wymagają potwierdzenia właściciela w chwili wykonania.

Kolejność, bo dwa wiersze nie mieszczą się w regule „sprawdzenia ręczne przed PR” z `context/foundation/lessons.md`:

| Wiersz | Kiedy | Gdzie trafia zapis |
|---|---|---|
| 4.1 | po fazach automatycznych, przed `/10x-impl-review` i przed PR implementacji | gałąź zmiany |
| 4.2 | zaraz po otwarciu PR implementacji | ta sama gałąź, ten sam PR |
| 4.3, 4.4 | po merge'u PR implementacji | gałąź `chore/archive-security-scans-in-ci`, przed `/10x-archive` |

Archiwizacja następuje dopiero po wierszach 4.3 i 4.4.

### Changes Required:

#### 1. Próbny PR

**File**: gałąź `security-scans-in-ci-canary` (nie jest scalana)

**Intent**: Pokazać, że oba checki są czerwone dla podatnego kodu i dla sekretu usuniętego w kolejnym commicie.

**Contract**: gałąź od gałęzi zmiany, trzy commity wypchnięte jednym pushem: plik w `src/` z SQL przez konkatenację, `exec` z wejściem żądania i `eval`; plik z `API_KEY=<64 znaki hex z openssl rand>`; usunięcie tego pliku. PR do `main`, po odczytaniu checków zamknięty bez merge'a, gałąź usunięta. PR uruchamia też płatny `ai-review` (jeden przegląd).

#### 2. Zapis sprawdzeń

**File**: `context/changes/security-scans-in-ci/reviews/manual-checks.md`

**Intent**: Zostawić dowód z poleceniami i wynikami, według wzoru z `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`.

**Contract**: dla każdego wiersza Manual: polecenie (`gh pr checks`, `gh run view`, `gh api`), wynik i odnośnik do przebiegu.

#### 3. Ruleset `main`

**File**: ustawienia repozytorium (ruleset `28815750`)

**Intent**: Uczynić oba checki wymaganymi.

**Contract**: do `required_status_checks` dochodzą konteksty `sast` i `secret-scan`, oba z `integration_id: 15368`. Pozostałe reguły i konteksty bez zmian. Wycofanie: usunięcie tych dwóch kontekstów.

#### 4. Alert w zakładce Security

**File**: ustawienia repozytorium (code scanning)

**Intent**: Wyjątek z `allowlist.json` nie zamyka alertu w GitHubie. Alert dla `safe-compare.ts` ma dostać ten sam werdykt co w repo, żeby zakładka Security nie pokazywała otwartego znaleziska.

**Contract**: alert `js/insufficient-password-hash` dla `src/api/common/auth/safe-compare.ts` na `main` odrzucony jako fałszywy alarm, z komentarzem równym polu `reason` z pliku wyjątków. Bramka `sast` tego stanu nie czyta.

### Success Criteria:

#### Manual Verification:

- Próbny PR: check `secret-scan` jest czerwony, a log wskazuje commit, który dodał klucz usunięty w następnym commicie; check `sast` jest czerwony, a podsumowanie wymienia `js/sql-injection`, `js/command-line-injection` i `js/code-injection`; PR zamknięty bez merge'a i gałąź usunięta
- PR implementacji: `sast` i `secret-scan` są zielone, a podsumowanie `sast` pokazuje dokładnie jeden wyjątek (`safe-compare.ts`) z powodem
- Po merge'u i potwierdzeniu właściciela: `gh api repos/{owner}/{repo}/rulesets/28815750` pokazuje konteksty `check`, `integration`, `sast` i `secret-scan` z `integration_id` 15368, a następny PR raportuje oba nowe checki jako wymagane
- Po merge'u i potwierdzeniu właściciela: alert `js/insufficient-password-hash` dla `safe-compare.ts` w zakładce Security ma stan odrzucony jako fałszywy alarm, z powodem z `.github/codeql/allowlist.json`

---

## Testing Strategy

### Unit Tests:

- `tools/code-reviewer/tests/security-workflow.test.ts`: niezmienniki obu jobów, krok zakresu commitów, wszystkie gałęzie bramki SARIF (lista w fazie 2), poprawność pliku wyjątków.
- Testy poprawek `cell` i `SECRET_FILE` w pakiecie recenzenta.
- Przypadki graniczne nazwane wprost: próg `7.0` i `6.9`, `6.1` z poziomem `error`, brak SARIF, nieznana reguła, wyjątek z innym odciskiem, `suppressions`.

### Integration Tests:

- Autotest w jobie `secret-scan` przy każdym przebiegu: klucz dodany i usunięty w dwóch commitach oraz klucz dodany w commicie scalającym muszą dać kod 1 i oczekiwane znaleziska.
- CodeQL nie ma autotestu w CI (druga baza podwoiłaby czas joba). Jego dowodem jest lokalny przebieg z fazy 2, próbny PR z fazy 4 i błąd niepasującego wyjątku w każdym przebiegu.

### Manual Testing Steps:

1. Wypchnij gałąź zmiany i gałąź próbną, otwórz próbny PR, odczytaj `gh pr checks` i podsumowanie joba `sast`.
2. Zamknij próbny PR i usuń gałąź.
3. Po otwarciu PR implementacji odczytaj oba checki i podsumowanie `sast`.
4. Po merge'u poproś właściciela o potwierdzenie, zmień ruleset przez `gh api`, odczytaj go z powrotem; odrzuć alert `safe-compare.ts` w code scanning.
5. Na następnym PR sprawdź, że `sast` i `secret-scan` są na liście wymaganych.

## Performance Considerations

Lokalnie (4 wątki) budowa bazy CodeQL trwała 16 s, a analiza JS/TS 40 s. W CI dochodzi pobranie paczki CodeQL (około 560 MB), więc job `sast` potrwa kilka minut; limit to 15 minut. Skan Gitleaks całej historii trwał 1,2 s. Oba joby biegną równolegle do `ci.yml` i nie wydłużają jego jobów. Repo jest publiczne, więc minuty Actions są bezpłatne.

## Migration Notes

- Kolejność: merge PR implementacji, potem ruleset (wiersz 4.3). Odwrotna kolejność blokuje wszystkie PR.
- PR otwarte przed merge'em muszą scalić `main`, żeby zaraportować `sast` i `secret-scan`.
- PR Dependabota, który podbija `codeql-action`, może przynieść nowe zapytania i nowe znaleziska w starym kodzie. Rozwiązanie: poprawka albo wyjątek w tym samym PR.
- Podbicie CodeQL może zmienić sposób liczenia `primaryLocationLineHash`. Wtedy wyjątek przestaje pasować, `sast` jest czerwony na PR podbicia i wpis trzeba zaktualizować.
- Podbicie `codeql-action` może zmienić nazwę albo działanie `CODEQL_ACTION_DIFF_INFORMED_QUERIES`. Objaw: `sast` czerwony z błędem niepasującego wyjątku na PR, który nie dotyka `safe-compare.ts`. Wtedy sprawdź `src/feature-flags.ts` nowej wersji akcji.
- Diff scalenia `main` do gałęzi PR pokazuje też zmiany z `main`. Odcisk z `.github/.gitleaksignore` zawiera SHA commita, więc nie obejmuje tych samych linii w commicie scalającym.
- PR z forka ma token tylko do odczytu; wysyłka SARIF może się nie udać i `sast` będzie czerwony. Zmianę z forka właściciel przenosi na gałąź repo, tak jak przy `ai-review`.
- Ryzyko licencyjne CodeQL jest zapisane w T31.

## Odchylenia z implementacji

Zmiany względem planu, przyjęte w implementacji i po przeglądzie `reviews/impl-review.md` (F1–F10):

- **Cel skanu Gitleaks to katalog `.git`, nie drzewo robocze.** Key Discovery o `--gitleaks-ignore-path` jest nieprawdziwe: Gitleaks czyta też `.gitleaksignore` z korzenia skanowanego katalogu, niezależnie od flagi. Skan `.git` zamyka tę drogę, bo PR nie położy tam pliku.
- **Flagi Gitleaks: `--verbose` i `--no-color`.** `--verbose` drukuje regułę, plik i commit, na których opiera się procedura z README 5.4. `--no-color` pozwala krokom szukać poziomu `ERR` i `FTL` w logu. Obie pilnuje test.
- **Kody wyjścia Gitleaks.** Key Discovery „1 przy wycieku albo błędzie” nie jest pełne: przy zakresie, którego git nie odczyta, Gitleaks 8.30.1 loguje `ERR`, skanuje 0 commitów i kończy się kodem 0 (F1). Krok skanu sprawdza zakres przez `git rev-list` przed skanem i jest czerwony przy linii `ERR` albo `FTL` w logu; krok zakresu oddaje też goły `range`.
- **Wpis `.github/codeql/allowlist.json` ma pięć pól, nie cztery.** Piąte pole `sources` to posortowana lista różnych ścieżek z `relatedLocations` wyniku (F2). Nowe źródło danych dla wyjątkowanej linii daje czerwony `sast`. Dziś źródło to `src/api/common/auth/api-key-identity.guard.ts`.
- **Wersja CodeQL CLI: `tools: linked` w kroku `init` (F3).** Key Discovery „wersja akcji wyznacza wersję CLI” bez tego wejścia nie jest prawdziwe: akcja bierze najnowsze CLI włączone flagą GitHuba.
- **Bramka SAST wymaga dowodu analizy (F6, F7, F10).** Każdy plik SARIF to jeden dokument z co najmniej jednym runem i tablicą `results` w każdym runie. Run z paczką `codeql-action/pr-diff-range` (analiza zawężona do diffu) kończy bramkę błędem. `security-severity` `NaN` albo nie-liczba blokuje. Wpis pasujący tylko do wyniku poniżej progu jest błędem. Podsumowanie ucieka `<` i `>`.
- **`.github/gitleaks.toml` ma trzy wyjątki pod `url-embedded-credentials`:** symbole zastępcze (`<…>`, `${VAR}`, `$VAR` tylko z wielkich liter, cyfr i `_`, F5), lokalną bazę (`localhost`, `127.0.0.1`) i wejście testu CORS w `tests/unit/config/env.test.ts`.
- **Autotest skanera jest szerszy:** klucz i hasło w URL dodane i usunięte w następnym commicie, klucz w commicie scalającym, `.gitleaksignore` w korzeniu próbki z odciskami wszystkich trzech. Autotest jest też czerwony przy linii `ERR` albo `FTL`.
- **Testy wykonują kroki zamiast porównywać tekst (F8).** Helper `workflow-steps.ts` ma konfigurowalne zaślepki `git` i `docker`; testy uruchamiają kroki skanu i autotestu dla kodów wyjścia 0, 1 i innych oraz sprawdzają regułę i allowlisty z `gitleaks.toml` na tabeli przypadków. Odstępstwo od „tylko `docker` w `REFUSED_COMMANDS`” z fazy 1.
- **Luki opisane, nie zamknięte (F4, F5, F10).** Domyślna globalna allowlista Gitleaks (lockfile, `node_modules/`, pliki binarne, wiadomości commitów, wzorzec `true|false|null`), niewykrywane formy hasła w URL, anulowany oczekujący przebieg pusha do `main` i odcisk z SHA commita po squash albo rebase: README 5.4 i `docs/THREAT-MODEL.md`.
- **Kryterium 3.3:** `.github/.gitleaksignore` nie istnieje; powstaje przy pierwszym odcisku (README 5.4). „0 wycieków w historii” zależy od domyślnej allowlisty Gitleaks.

## References

- Roadmapa: `context/foundation/roadmap.md:345` (S-30), `context/foundation/roadmap.md:38` (MS-19)
- Wzór testów workflow: `tools/code-reviewer/tests/ai-review-workflow.test.ts`, `tools/code-reviewer/tests/helpers/workflow-steps.ts`
- Wzór workflow i komentarzy: `.github/workflows/review.yml`, `.github/workflows/ci.yml`
- Wzór zapisu sprawdzeń ręcznych: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`
- Zasady gałęzi i PR planu: `context/foundation/lessons.md`
- CodeQL: https://github.com/github/codeql-action/blob/v4.39.6/analyze/action.yml, https://github.com/github/codeql-action/blob/v4.39.6/src/feature-flags.ts, https://github.com/github/codeql-cli-binaries/blob/main/LICENSE.md
- Przegląd planu: `context/changes/security-scans-in-ci/reviews/plan-review.md`
- Gitleaks: https://github.com/gitleaks/gitleaks/blob/v8.30.1/README.md

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Skan sekretów

#### Automated

- [x] 1.1 Testy pakietu recenzenta przechodzą, w tym nowy plik: `npm run review:check` — 4b96292
- [x] 1.2 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — 4b96292
- [x] 1.3 Skan całej historii repo obrazem i flagami z workflow kończy się kodem 0 (uruchomiony lokalnie w Dockerze) — 4b96292
- [x] 1.4 Autotest uruchomiony lokalnie (dwa commity z kluczami z `openssl rand`, ten sam obraz i konfiguracja) kończy się wykryciem reguł `generic-api-key` i `url-embedded-credentials` — 4b96292
- [x] 1.5 Skan repo z plikiem `.gitleaksignore` dodanym w korzeniu próbnego klonu nadal zgłasza próbkę (plik spoza `.github/` nie wycisza) — 4b96292
- [x] 1.6 Autotest uruchomiony lokalnie zgłasza klucz dodany tylko w commicie scalającym, a ten sam skan bez `--diff-merges=first-parent` go nie zgłasza — 4b96292

### Phase 2: SAST

#### Automated

- [x] 2.1 Testy pakietu recenzenta przechodzą, w tym przypadki bramki: `npm run review:check` — 6549fea
- [x] 2.2 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — 6549fea
- [x] 2.3 Krok bramki uruchomiony przez `runStep` na SARIF z trzema znaleziskami z tabeli w Current State i z plikiem `.github/codeql/allowlist.json` z repo blokuje dokładnie dwa znaleziska z `tools/code-reviewer/` (stan sprzed poprawek) — 6549fea
- [x] 2.4 Ten sam test na SARIF z samym znaleziskiem `safe-compare.ts` kończy się kodem 0 (stan po poprawkach) — 6549fea
- [x] 2.5 Lokalny przebieg CodeQL 2.27.6 na czystym klonie gałęzi daje dokładnie jedno znalezisko (`safe-compare.ts`), a jego odcisk zgadza się z `.github/codeql/allowlist.json` — 6549fea

### Phase 3: Dokumentacja i decyzje

#### Automated

- [x] 3.1 Bramka korzenia przechodzi: `npm run typecheck && npm run lint && npm test` — 5752098
- [x] 3.2 `README.md` zawiera nagłówek `### 5.4. Skany bezpieczeństwa`, a `docs/TO-BE-DISCUSSED.md` nagłówek `## T31.` oraz wiersze T31 w obu tabelach (sprawdzenie `grep`) — 5752098
- [x] 3.3 Każda ścieżka pliku wymieniona w nowej sekcji README istnieje w repo — 5752098

### Phase 4: Dowód bramki i ruleset

#### Manual

- [ ] 4.1 Próbny PR: check `secret-scan` jest czerwony, a log wskazuje commit, który dodał klucz usunięty w następnym commicie; check `sast` jest czerwony, a podsumowanie wymienia `js/sql-injection`, `js/command-line-injection` i `js/code-injection`; PR zamknięty bez merge'a i gałąź usunięta
- [x] 4.2 PR implementacji: `sast` i `secret-scan` są zielone, a podsumowanie `sast` pokazuje dokładnie jeden wyjątek (`safe-compare.ts`) z powodem
- [ ] 4.3 Po merge'u i potwierdzeniu właściciela: `gh api repos/{owner}/{repo}/rulesets/28815750` pokazuje konteksty `check`, `integration`, `sast` i `secret-scan` z `integration_id` 15368, a następny PR raportuje oba nowe checki jako wymagane
- [ ] 4.4 Po merge'u i potwierdzeniu właściciela: alert `js/insufficient-password-hash` dla `safe-compare.ts` w zakładce Security ma stan odrzucony jako fałszywy alarm, z powodem z `.github/codeql/allowlist.json`
