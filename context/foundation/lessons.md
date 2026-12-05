# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## Po archiwizacji i po przeglądzie implementacji od razu otwieraj PR

- **Context**: koniec `/10x-archive` i koniec `/10x-impl-review` (po triage z poprawkami). Praca idzie na gałęziach i trafia do `main` tylko przez PR.
- **Problem**: commit zostawał lokalnie, a użytkownik musiał osobno prosić o push i PR (`first-model-reply`, 2026-12-05: po triage przeglądu i po archiwizacji).
- **Rule**: Po commicie archiwizacji wypchnij gałąź i od razu otwórz PR do `main`. Po przeglądzie implementacji zacommituj poprawki, wypchnij je i otwórz PR, a gdy PR zmiany już jest otwarty, dopisz je do niego. Nie pytaj o zgodę. Nigdy nie commituj na `main`: gdy gałąź zmiany jest już zmergowana, archiwizuj na nowej gałęzi z `origin/main`, np. `chore/archive-<change-id>`.
- **Applies to**: archive, review
