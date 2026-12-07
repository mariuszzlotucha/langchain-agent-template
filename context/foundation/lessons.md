# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## Po archiwizacji i po przeglądzie implementacji od razu otwieraj PR

- **Context**: koniec `/10x-archive` i koniec `/10x-impl-review` (po triage z poprawkami). Praca idzie na gałęziach i trafia do `main` tylko przez PR.
- **Problem**: commit zostawał lokalnie, a użytkownik musiał osobno prosić o push i PR (`first-model-reply`, 2026-12-05: po triage przeglądu i po archiwizacji).
- **Rule**: Po commicie archiwizacji wypchnij gałąź i od razu otwórz PR do `main`. Po przeglądzie implementacji zacommituj poprawki, wypchnij je i otwórz PR, a gdy PR zmiany już jest otwarty, dopisz je do niego. Nie pytaj o zgodę. Nigdy nie commituj na `main`: gdy gałąź zmiany jest już zmergowana, archiwizuj na nowej gałęzi z `origin/main`, np. `chore/archive-<change-id>`.
- **Applies to**: archive, review

## Sprawdzenia ręczne z planu robi Claude w ramach implementacji

- **Context**: wiersze `#### Manual` w `## Progress` planu (np. 1.4 i 2.2 w `approval-ttl` i `expired-approval-reply`).
- **Problem**: Claude oddawał sprawdzenia ręczne użytkownikowi jako listę kontrolną („Do zrobienia przez ciebie”), choć sam umie je wykonać: zbudować i uruchomić aplikację, wysłać żądania `curl`, użyć prawdziwego modelu, przestawić zegar procesu, porównać dokumenty z kodem. Przy `approval-ttl` i `expired-approval-reply` robił je dopiero po archiwizacji, w osobnym PR, więc wynik przychodził po merge'u kodu.
- **Rule**: Wiersze Manual są częścią implementacji. Wykonuj je sam na gałęzi zmiany, zaraz po fazach automatycznych (po przebiegu `/goal`), przed `/10x-impl-review` i przed otwarciem PR, krok po kroku według Manual Testing Steps planu. Wyniki z poleceniami i odpowiedziami zapisz w `context/changes/<change-id>/reviews/manual-checks.md` (wzór: `context/archive/2026-12-06-expired-approval-reply/reviews/manual-checks.md`), odhacz wiersze w `## Progress` z odnośnikiem do tego pliku i zacommituj na tej samej gałęzi, w tym samym PR co kod. Nie odkładaj ich na po archiwizacji i nie otwieraj dla nich osobnego PR. Użytkownika pytaj tylko o to, czego nie możesz zrobić sam (brak klucza API, brak Dockera, decyzja produktowa) albo gdy wynik jest niezgodny z planem: wtedy wróć do kodu przed PR. `/10x-goal-implement` nadal nie odhacza wierszy Manual w trakcie przebiegu: robisz je po nim.
- **Applies to**: implement, review, archive

## Plan i jego dokumenty idą w osobnym PR, przed implementacją

- **Context**: koniec `/10x-plan` (albo `/10x-new-plan`) i `/10x-plan-review` z triage. Każdy PR przechodzi płatny przegląd AI (`ai-review`, zadanie 11.28).
- **Problem**: plan, brief i raport przeglądu planu jechały w jednym PR z kodem. Recenzent czytał setki linii dokumentów planistycznych przy każdym przeglądzie kodu, a uwagi do planu przychodziły dopiero po implementacji (`metrics-and-usage`, 2026-12-07).
- **Rule**: Artefakty planowania (`change.md`, `plan.md`, `plan-brief.md`, `reviews/plan-review.md` oraz zmiany w `roadmap.md`, `lessons.md` i `CLAUDE.md` z etapu planowania) commituj na gałęzi `plan/<change-id>` i otwieraj z nich osobny PR do `main`, po przeglądzie planu. Implementacja idzie na gałęzi `<change-id>` od `main` po merge'u PR planu, w osobnym PR. Kod nie trafia do PR planu, a plan nie trafia do PR kodu. Wyjątek: wiersze `## Progress` odhaczane w trakcie implementacji i `reviews/manual-checks.md` idą z kodem.
- **Applies to**: plan, plan-review, implement

## Po napisaniu planu zawsze podawaj polecenie przeglądu planu

- **Context**: komunikat końcowy `/10x-plan` i `/10x-new-plan`.
- **Problem**: po planie Claude podawał od razu prompt `/goal` do implementacji, z pominięciem przeglądu planu (`metrics-and-usage`, 2026-12-07).
- **Rule**: Po zapisaniu planu i briefu pokaż jako następny krok `/10x-plan-review <change-id>`. Prompt `/goal` do implementacji podawaj dopiero po przeglądzie planu i po merge'u PR planu.
- **Applies to**: plan
