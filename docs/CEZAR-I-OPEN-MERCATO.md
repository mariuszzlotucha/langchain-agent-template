# Praca z Cezarem i skillami Open Mercato

Data: 2026-11-27.

Ten dokument opisuje, jak realizować zadania z `docs/PLAN-IMPLEMENTACJI.md` przy pomocy Cezara i skilli Open Mercato. Ma dwa scenariusze: praca liniowa (jedno zadanie naraz) i praca równoległa (kilka zadań naraz). Scenariusz wybierasz osobno dla każdej partii zadań.

Źródła opisu: skill `om-help` (`references/flow-map.md`), szablon `SDLC.md` ze skilla `om-setup-agent-pipeline` oraz README i kod `@open-mercato/cezar` 0.20.0. Wersje narzędzi są w `docs/ZRODLA.md`, sekcja 8.

---

## 1. Podział ról

- **Skille Open Mercato (`om-*`)** mówią, co agent robi na danym etapie pracy: pomysł, zgłoszenie, implementacja, PR, przegląd, merge. Wywołujesz je w Claude Code jako `/om-…`.
- **Cezar** decyduje, gdzie i jak praca biegnie:
  - każde zadanie dostaje osobny git worktree w `.ai/cezar/worktrees/`, a nadmiarowe zadania czekają w kolejce;
  - kokpit (`http://localhost:4321`) pokazuje na żywo tekst agenta, wywołania narzędzi, tokeny i koszt;
  - workflow w YAML (`.ai/cezar/workflows/`) łączy kroki agenta ze sprawdzeniami w powłoce, a nieudane sprawdzenie wraca do agenta razem z błędem;
  - tryb **Autonomous** sprawia, że bieg nie zatrzymuje się na pytania;
  - warianty ×2 lub ×3 uruchamiają to samo zadanie kilka razy, żeby porównać diffy i wybrać najlepszy;
  - zadanie może zlecić zadania potomne, każde w osobnym worktree, najwyżej 4 naraz;
  - nic nie merguje się samo.

Skille `om-*` leżą w `~/.claude/skills`. Claude uruchomiony przez Cezara w worktree widzi je tak samo jak w terminalu. Cezar dokłada do worktree także skille z `.ai/skills` i `.ai/cezar/skills`.

## 2. Przygotowanie, jednorazowo

Dziś repozytorium nie ma `.ai/`, `AGENTS.md` ani `SDLC.md`.

1. **`/om-setup-agent-pipeline`.** Sprawdza repozytorium, zadaje kilka pytań i zapisuje:
   - `.ai/agentic.config.json`, z którego czytają wszystkie skille `om-*`;
   - opis trackera (tu GitHub przez `gh`);
   - `SDLC.md`, `CODE_REVIEW.md`, `BACKWARD_COMPATIBILITY.md` i szkic `AGENTS.md`.

   Dwie rzeczy do ustawienia przy tym kroku:
   - zadanie 11.22 w planie też tworzy `AGENTS.md`. Jego treść dopisz do pliku z setupu, zamiast tworzyć plik drugi raz;
   - skille szukają specyfikacji w `.ai/specs`. Specyfikacją jest u nas `docs/PLAN-IMPLEMENTACJI.md`, więc ustaw `paths.specs` na `docs` albo podawaj ścieżkę do planu w każdym poleceniu.
2. **`cezar init`.** Tworzy `.ai/cezar/` z przykładowym workflow.
3. **`.gitignore`.** Dopisz `.ai/cezar/worktrees/`, bo to robocze kopie repozytorium.
4. **Workflow dla zadań z planu**, plik `.ai/cezar/workflows/plan-task.yaml`:

```yaml
name: plan-task
steps:
  - id: implement
    prompt: "{{task}}. Trzymaj się docs/PLAN-IMPLEMENTACJI.md i AGENTS.md."
  - id: verify
    command: "npm test && npm run lint"
    onFail: { retry: implement, max: 2 }
```

## 3. Skille na każdym etapie

| Etap | Skill | Co robi |
|---|---|---|
| Nie wiem, co dalej | `/om-help` | Tylko czyta: gałąź, PR-y, `SDLC.md`. Kończy linią `Next: <skill> <argumenty>`. |
| Gotowość zadania | `/om-pre-implement-spec` | Raport go, conditional albo no-go z listą braków. Tylko czyta. |
| Implementacja z PR | `/om-auto-create-pr "<zadanie>"` | Plan wykonania, osobny worktree, walidacja, PR z etykietami. Długi plan sam przekazuje do wersji z pętlą. |
| Implementacja bez publikacji | `/om-implement-feature` | Sprawdzona gałąź bez commita, bez push i bez PR. |
| Przegląd lokalny | `/om-code-review` | Raport z werdyktem, bez zmian w trackerze. |
| Przegląd PR | `/om-auto-review-pr <nr>` | Przegląd jednego PR na GitHubie. |
| Widok architektoniczny zmiany | skill `change-impact`, CLI `cezar impact` | Raport HTML: komponenty przed i po, przepływy, zmiana API, decyzje do podjęcia. |
| Poprawki po przeglądzie | `/om-auto-continue-pr <nr>` | Wznawia PR agenta i wprowadza prośby o zmiany. |
| PR w nieznanym stanie | `/om-pr-autopilot <nr>` | Najpierw diagnoza, potem prowadzenie PR. Nie merguje. |
| Gałąź robiona ręcznie | `/om-check-and-commit` | Walidacja, drobne poprawki, commit i push. |
| Co można zmergować | `/om-merge-buddy` | Przegląd kolejki PR, tylko odczyt. |
| Merge | `/om-approve-merge-pr <nr>` | Sprawdza wszystkie bramki, zatwierdza i robi squash-merge. |
| Po merge | `/om-close-fixed-issues`, `/om-followup-issue-from-pr` | Zamyka załatwione zgłoszenia, resztki z przeglądu zamienia na nowe. |

Inne punkty wejścia:

| Sytuacja | Skill |
|---|---|
| Pomysł, jeszcze bez zgłoszenia | `/om-brainstorm`, potem `/om-spec-writing` albo `/om-prepare-issue` |
| Wklejony błąd albo stack trace, bez zgłoszenia | `/om-troubleshooter` |
| Zgłoszenie na GitHubie do naprawy | `/om-auto-fix-issue <nr>` (gotowy PR) albo `/om-fix-issue <nr>` (gałąź bez commita) |
| Pytanie, gdzie co jest i jaka jest zasada | `/om-help "<pytanie>"` |

Skille `om-fix`, `om-open-pr`, `om-harness` i wersje `-loop` wywołują inne skille. Nie uruchamiaj ich samodzielnie.

## 4. Scenariusz 1: praca liniowa

Jedno zadanie naraz: kolejne zaczyna się dopiero po merge poprzedniego.

**Kiedy:**
- etapy 0–10 planu, bo każde zadanie buduje na poprzednim, np. 5.3 potrzebuje 5.1 i 5.2;
- zadania etapu 11, które zmieniają te same zadania albo te same pliki;
- gdy chcesz czytać każdy diff przed kolejnym krokiem.

**Pętla dla jednego zadania:**
1. `/om-pre-implement-spec` dla zadania z planu, np. „Zadanie 5.1 z docs/PLAN-IMPLEMENTACJI.md”. Przy no-go najpierw uzupełnij plan.
2. Implementacja, jedna z dwóch dróg:
   - w Claude Code: `/om-auto-create-pr "Zadanie 5.1 z docs/PLAN-IMPLEMENTACJI.md"`, a gdy chcesz przejrzeć zmianę przed commitem: `/om-implement-feature`;
   - w Cezarze: jedno zadanie w kokpicie z workflow `plan-task` albo `cezar run "Zadanie 5.1 z docs/PLAN-IMPLEMENTACJI.md"`.
3. Przegląd: `/om-code-review` albo `/om-auto-review-pr <nr>`. Przy zmianie w architekturze dodatkowo `change-impact`.
4. Poprawki: `/om-auto-continue-pr <nr>`.
5. Merge: `/om-approve-merge-pr <nr>`.
6. Zaznacz zadanie w planie jako zrobione i przejdź do następnego.

Tryb Autonomous i warianty w tym scenariuszu są opcjonalne. Wariant ×2 ma sens przy zadaniu, którego plan zostawia dużo swobody.

## 5. Scenariusz 2: praca równoległa

Kilka niezależnych zadań naraz, każde w osobnym worktree i z osobnym PR.

**Kiedy zadania są niezależne:**
- Tabela „Zadania etapu 11” w planie ma kolumnę „Zmienia zadania”. Dwa zadania z tym samym numerem w tej kolumnie zmieniają ten sam kod, więc idą liniowo. Przykład: 11.18 i 11.19 oba zmieniają 8.2 i 8.3.
- Sprawdź też sekcje **Files**. Pliki zmieniane przez wiele zadań to `src/config/env.ts`, `.env.example`, `src/composition.ts`, `src/middleware/stack.ts`, migracje (`src/memory/migrations.ts`) i `README.md`. Dwa zadania, które dopisują zmienną środowiskową albo migrację, dadzą konflikt przy merge.
- Zadanie, które w opisie mówi, że idzie po innym (np. 11.24 po 11.8 i 11.22), czeka na merge tamtego.

**Przykład partii bez wspólnych zadań w kolumnie „Zmienia zadania”:** 11.4 (4.1, 4.2, 7.1), 11.14 (0.1), 11.20 (10.9) i 11.25 (2.1, 2.2, 5.1, 10.2). Przed startem sprawdź jeszcze ich sekcje Files, bo np. 11.4 i 11.20 mogą obie dotykać `README.md`.

**Pętla dla partii:**
1. Wybierz partię według reguł powyżej, najwyżej 4 zadania. Więcej zadań Cezar i tak trzyma w kolejce, a każdy kolejny PR zwiększa ryzyko konfliktu.
2. `/om-pre-implement-spec` dla każdego zadania z partii. Zadanie z no-go wypada z partii.
3. Start w Cezarze, jedna z dwóch dróg:
   - osobne zadania w kokpicie, każde z workflow `plan-task`;
   - jedno zadanie nadrzędne, które zleca zadania potomne. Cezar raportuje ich wyniki do zadania nadrzędnego. Gdy zadanie nadrzędne ma budżet, zadania potomne go dzielą.
4. Tryb Autonomous: włącz, gdy plan zadania jest kompletny. Wtedy bieg kończy się bez pytań.
5. Zbierz wyniki: `/om-merge-buddy` pokazuje, które PR-y można zmergować, a które są zablokowane.
6. Przegląd każdego PR: `/om-auto-review-pr <nr>`.
7. Merge po kolei: `/om-approve-merge-pr <nr>`. Po każdym merge następny PR z partii trzeba zaktualizować względem `main`. Konflikt albo czerwone CI naprawia `/om-pr-autopilot <nr>`.
8. Po partii: `/om-close-fixed-issues` i zaznaczenie zadań w planie.

## 6. Jak wybrać scenariusz

| Pytanie | Tak → | Nie → |
|---|---|---|
| Czy zadanie zależy od innego, jeszcze niezmergowanego? | liniowo | dalej |
| Czy dwa zadania mają wspólny numer w kolumnie „Zmienia zadania” albo wspólne pliki z sekcji Files? | liniowo | dalej |
| Czy plan zadania jest kompletny (go w `om-pre-implement-spec`)? | równolegle | najpierw popraw plan, potem liniowo |

W jednej sesji możesz mieszać scenariusze: partia niezależnych zadań równolegle, a zadania zależne od niej liniowo po jej merge.

## 7. Na co uważać

- **Publikacja bez pytania.** Skille `om-auto-*` i tryb Autonomous robią push i otwierają PR-y na GitHubie bez dodatkowego potwierdzenia. Nic nie merguje się samo. Gdy chcesz tylko zobaczyć plan, użyj `--dry-run` albo wariantu bez publikacji (`om-implement-feature`, `om-fix-issue`).
- **Konflikty w scenariuszu 2** pojawiają się przy merge, nie przy implementacji. Mergeuj po jednym PR i aktualizuj następny względem `main`.
- **Przegląd nowych źródeł** działa niezależnie od tego dokumentu. Zasada jest w `CLAUDE.md`: wnioski trafiają do planu, `TO-BE-DISCUSSED.md` albo `REJECTED.md`, a źródło do `ZRODLA.md`.
