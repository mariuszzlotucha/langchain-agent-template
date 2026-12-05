# Praca ze skillami 10x

Każda zmiana w repozytorium przechodzi przez skille `10x-*` z `~/.claude/skills`. Ślad pracy leży w `context/`:

- `context/changes/<change-id>/`: zmiana w toku (`change.md`, `research.md`, `plan.md`, przeglądy);
- `context/archive/<change-id>/`: zmiana skończona, tylko do odczytu;
- `context/foundation/`: dokumenty żyjące dłużej niż jedna zmiana.

Specyfikacją projektu pozostaje `docs/plan-implementacji/`. Plan zmiany w `context/changes/<id>/plan.md` rozpisuje jedno zadanie z tego pliku na fazy.

## Jedna zmiana, krok po kroku

Zmianę otwieramy skillami łączonymi `/10x-new-plan` albo `/10x-new-research`, a nie osobno `/10x-new` i `/10x-plan`. `/10x-new-research` wybieramy, gdy zadanie wymaga najpierw zbadania kodu albo ma niejasności, a `/10x-new-plan`, gdy zadanie z `docs/plan-implementacji/` jest rozpisane wystarczająco. Osobne `/10x-plan <id>` i `/10x-research <id>` służą tylko do zmiany, która już istnieje.

| Krok | Polecenie | Co powstaje |
|---|---|---|
| 1. Start i plan | `/10x-new-plan <change-id> <intencja>` | `change.md` i `plan.md` w jednym przebiegu |
| 1a. albo start i badanie | `/10x-new-research <change-id> <pytanie>`, potem `/10x-plan <id>` | `change.md`, `research.md`, potem `plan.md` |
| 2. Przegląd planu | `/10x-plan-review <id>` | uwagi do planu przed kodem |
| 3. Implementacja | `/10x-implement <id>` (bez nadzoru: `/10x-goal-implement <id>`) | kod faza po fazie, odhaczone wiersze w `plan.md` |
| 4. Przegląd kodu | `/10x-impl-review <id>` | scorecard; lista kontrolna repozytorium w `CODE_REVIEW.md` |
| 5. Bramka | `npm run typecheck && npm run lint && npm test` (od Postgresa także `npm run test:integration`), potem sprawdzenie ręczne: start aplikacji i `curl` | zob. „Testy automatyczne” niżej |
| 6. Commit i PR | Conventional Commits, PR do `main` | |
| 7. Archiwum | `/10x-archive <id>` | folder przeniesiony do `context/archive/` |

Identyfikator zmiany dla zadania z planu: `zadanie-<etap>-<numer>-<slug>`, np. `zadanie-0-2-env-config`.

## Testy automatyczne

Od 2026-12-05 testy są częścią każdej zmiany (decyzja zastępuje „bez testów” z 2026-12-03). Pracujemy dalej według `docs/PLAN-ALTERNATYWNY.md` i mapy `context/foundation/roadmap.md`.

- Plan zmiany (`plan.md`) ma w każdej fazie kroki z testami. Kroki „napisz test” i „najpierw FAIL” z `docs/plan-implementacji/` obowiązują.
- Faza kończy się zieloną bramką `npm run typecheck && npm run lint && npm test`. Od wycinka z Postgresem dochodzi `npm run test:integration` (Docker).
- Testy jednostkowe działają bez sieci i kluczy: `fakeModel()` z `@langchain/core/testing`, `testEnv()` z `tests/support/test-env.ts`.
- Sprawdzenie ręczne (start aplikacji i `curl`) zostaje jako dodatek, z wynikiem w `plan.md`.
- Wycinki zrobione bez testów (F-01, F-02) dostają testy w wycinku `S-00` (`foundation-tests`) na szczycie mapy.
- Przed pierwszą implementacją z testami: `/10x-test-plan`, potem `/10x-configure-hook`.

## Skille pomocnicze

- `/10x-configure-hook`: bramki z `context/foundation/test-plan.md` jako hooki Claude Code, sprawdzone na celowo zepsutym pliku. Uruchamiamy po `/10x-test-plan`;
- `/10x-ray <skill>`: podgląd, jak działa skill, w trakcie jego przebiegu;
- `/10x-status`: gdzie jesteś i co dalej;
- `/10x-tdd`: test przed kodem przy zadaniach z krokiem „najpierw FAIL”;
- `/10x-health-check`, `/10x-repo-map`: stan repozytorium i mapa kodu;
- `/10x-agents-md` i `/10x-rule-review AGENTS.md`: zadanie 11.22 (`AGENTS.md`);
- `/10x-lesson`: wniosek z przeglądu, który ma wpływać na kolejne zmiany.
