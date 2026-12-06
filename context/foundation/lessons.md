# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## Po archiwizacji i po przeglądzie implementacji od razu otwieraj PR

- **Context**: koniec `/10x-archive` i koniec `/10x-impl-review` (po triage z poprawkami). Praca idzie na gałęziach i trafia do `main` tylko przez PR.
- **Problem**: commit zostawał lokalnie, a użytkownik musiał osobno prosić o push i PR (`first-model-reply`, 2026-12-05: po triage przeglądu i po archiwizacji).
- **Rule**: Po commicie archiwizacji wypchnij gałąź i od razu otwórz PR do `main`. Po przeglądzie implementacji zacommituj poprawki, wypchnij je i otwórz PR, a gdy PR zmiany już jest otwarty, dopisz je do niego. Nie pytaj o zgodę. Nigdy nie commituj na `main`: gdy gałąź zmiany jest już zmergowana, archiwizuj na nowej gałęzi z `origin/main`, np. `chore/archive-<change-id>`.
- **Applies to**: archive, review

## Sprawdzenia ręczne z planu robi Claude, nie użytkownik

- **Context**: wiersze `#### Manual` w `## Progress` planu (np. 1.4 i 2.2 w `approval-ttl` i `expired-approval-reply`), po implementacji, przeglądzie albo archiwizacji.
- **Problem**: Claude oddawał sprawdzenia ręczne użytkownikowi jako listę kontrolną („Do zrobienia przez ciebie”), choć sam umie je wykonać: zbudować i uruchomić aplikację, wysłać żądania `curl`, użyć prawdziwego modelu, przestawić zegar procesu, porównać dokumenty z kodem. Użytkownik chce, żeby Claude robił je za niego.
- **Rule**: Wiersze Manual wykonuj sam, krok po kroku według planu (sekcja Manual Testing Steps). Wyniki z poleceniami i odpowiedziami zapisz w `reviews/manual-checks.md` zmiany (wzór: `context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md`), odhacz wiersze w `## Progress` z odnośnikiem do tego pliku i zacommituj przez PR. Użytkownika pytaj tylko o to, czego nie możesz zrobić sam (brak klucza API, brak Dockera, decyzja produktowa) albo gdy wynik jest niezgodny z planem. `/10x-goal-implement` nadal nie odhacza wierszy Manual w trakcie przebiegu: robisz je po nim, zamiast wypisywać jako listę dla człowieka.
- **Applies to**: implement, review, archive
