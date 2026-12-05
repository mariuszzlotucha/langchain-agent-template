# Agent-recenzent PR i wymagany check `ai-review` — Plan Brief

> Full plan: `context/changes/zadanie-11-28-ai-review/plan.md`

## What & Why

Każdy PR do `main` ma przechodzić wymagany check `ai-review`. Wystawia go recenzent na modelu z OpenRoutera, który ocenia diff i daje werdykt `pass` albo `fail`. To realizacja T25 (opcja 3, decyzja właściciela z 2026-12-05). Recenzent jest narzędziem CI repozytorium, a nie częścią agenta budowanego na szablonie. Dlatego przenosimy go ze `streak-board` prawie wprost, na AI SDK 7, zamiast przepisywać na LangChain.

## Starting Point

Repozytorium ma CI (`ci.yml`) i doradczy przegląd Claude'a na etykietę (`claude-review.yml`), który nie blokuje merge'a. Zadanie 11.28 zakładało recenzenta na `createAgent` w `scripts/code-review/`. Wzór w `streak-board` ma około 1500 linii kodu, testy, kroki workflow i evale promptfoo.

## Desired End State

PR do `main` dostaje sticky komentarz recenzji po angielsku, etykietę `ai-cr:passed` albo `ai-cr:failed` i wynik checku `ai-review`. Recenzent i prompt są brane z commita bazowego. Recenzent żyje w `tools/code-reviewer/` z własnymi zależnościami. Szablon agenta (`src/`, główne `package.json`) się nie zmienia.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Rozdział od agenta | Recenzent nie używa `src/models/`, `MODEL` ani `loadEnv` | To narzędzie CI, a nie część szablonu; wspólny jest tylko dostawca OpenRouter. |
| Stos | AI SDK 7 (`ai@7.0.142`, `@openrouter/ai-sdk-provider@3.1.0`), port ze `streak-board` | Kod, testy, evale i obejścia pod GLM-5.1 są już sprawdzone. |
| Miejsce | Osobny pakiet `tools/code-reviewer/` z własnym lockfile | Zależności recenzenta nie trafiają do szablonu ani do `npm ci` w korzeniu. |
| Język recenzji | Angielski, jak we wzorze | Prompt i przypadki evali przechodzą prawie wprost. |
| Testy workflow | Helper z atrapą `gh` i test kroków, jak w `streak-board` | Fałszywy pass albo wstrzyknięty `@` wychodzi w teście, a nie na prawdziwym PR. |
| Model | `z-ai/glm-5.1` przez `REVIEWER_MODEL` | Domyślny model wzoru, dostrojony na evalach. |
| Evale | promptfoo, ręcznie, nie w CI | Są płatne. Przypadki z SHA `streak-board` zastąpione przypadkami z tego repozytorium. |

## Scope

**In scope:**
- pakiet `tools/code-reviewer/` (kod, CLI, testy) i skrypty `review` i `review:check` w korzeniu,
- `review.yml`, akcja `ai-reviewer`, kroki pakietu w `ci.yml`, wpisy w `dependabot.yml`,
- evale promptfoo z przypadkami dla tego stosu,
- dokumentacja: zadanie 11.28, T25, `ZRODLA.md`, `CODE_REVIEW.md`, `README.md`, `CLAUDE.md`, `.env.example`.

**Out of scope:**
- zmiany w `src/` i fabryce modeli,
- `createAgent` i LangChain w recenzencie,
- dema ze `streak-board`,
- evale w CI,
- ruleset i sekrety w GitHubie (ustawia właściciel).

## Architecture / Approach

`review.yml` checkoutuje commit bazowy, a głowę PR pobiera tylko jako obiekty git. Liczy diff bez dokumentacji i lockfile, a akcja `ai-reviewer` robi `npm ci` w `tools/code-reviewer/` i uruchamia CLI. Recenzent działa w dwóch fazach: najpierw zbiera dowody narzędziami `readFile` i `searchCode` na obiektach git `base` i `head`, potem odpowiada JSON-em `ReviewResult` bez narzędzi. Werdykt to surowszy z werdyktów modelu i reguły `verdictFromScores`. Kod wyjścia CLI wyznacza `outcome`, a workflow na jego podstawie publikuje komentarz, etykietę i wynik checku.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Pakiet recenzenta | `tools/code-reviewer/` z CLI i testami, `npm run review` | Typy `ai@7` pod TypeScript 7 (wzór był na 6.0.3); Biome na kodzie z ESLint |
| 2. CI | wymagany check `ai-review`, testy kroków workflow, kroki pakietu w `ci.yml` | Bramka korzenia nie widzi pakietu; pierwszy przebieg na własnym PR nie jest dowodem |
| 3. Evale promptfoo | ręczne evale z przypadkami dla tego stosu, test zgodności pathspec | Za mało prawdziwych PR w historii na przypadki `pass` |
| 4. Dokumentacja | 11.28, T25, `ZRODLA`, `CODE_REVIEW`, `README`, `CLAUDE.md`, `.env.example` | Rozjazd opisu zadania z tym, co zbudowano |

**Prerequisites:** lokalny klon `streak-board` (`/home/mariusz/code/streak-board`, commit `730372f`), klucz OpenRouter do kroków ręcznych, sekret `OPENROUTER_API_KEY` w GitHubie przed fazą 2.
**Estimated effort:** około 2–3 sesji w 4 fazach, większość pracy to port i adaptacja.

## Open Risks & Assumptions

- Jeśli `ai@7.0.142` nie przechodzi `tsc` pod TypeScript 7.0.2, pakiet przypina `typescript@6.0.3`, a ustalenie trafia do `docs/plan-implementacji/ustalenia.md`.
- PR z forka i z dependabota nie mają sekretów, więc kończą się `error` albo `skipped`.
- Koszt i fałszywe `fail` są otwarte. T25 każe wtedy zdjąć wymóg `ai-review` i zostawić doradczy przegląd.

## Success Criteria (Summary)

- PR z kodem do `main` dostaje komentarz, etykietę i wynik `ai-review` zgodne z werdyktem. PR z samą dokumentacją przechodzi jako `skipped`.
- `npm run review:check` i bramka korzenia są zielone w CI.
- `npm run evals:review` daje wyniki zgodne z `expect` na wszystkich przypadkach.
